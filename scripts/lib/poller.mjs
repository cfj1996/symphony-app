import fs from 'node:fs'
import path from 'node:path'

export async function pollOnce({ boardAdapter, locks = new Set(), startRun }) {
  const tasks = await boardAdapter.listCandidateTasks()
  let started = 0
  let failed = 0
  let commentsFailed = 0

  for (const task of tasks) {
    const identifier = task.identifier ?? task.id
    if (!identifier) {
      throw new Error('Task is missing identifier/id')
    }

    const key = `${task.source}:${identifier}`
    if (locks.has(key)) continue

    locks.add(key)
    let run

    try {
      run = await startRun(task)
    } catch (error) {
      locks.delete(key)
      failed += 1
      commentsFailed += await postTaskComment(
        boardAdapter,
        task.id,
        `Symphony-app run failed before completion: ${error instanceof Error ? error.message : String(error)}`,
      )
      continue
    }

    started += 1

    commentsFailed += await postTaskComment(boardAdapter, task.id, formatRunComment(run))
  }

  return {
    scanned: tasks.length,
    started,
    ...(failed > 0 ? { failed } : {}),
    ...(commentsFailed > 0 ? { commentsFailed } : {}),
  }
}

async function postTaskComment(boardAdapter, taskId, body) {
  if (!boardAdapter.postTaskComment) {
    return 0
  }

  try {
    await boardAdapter.postTaskComment(taskId, body)
    return 0
  } catch {
    return 1
  }
}

function formatRunComment(result = {}) {
  const runId = result.runId ?? result.run?.runId
  const workflowStatus = result.workflowResult?.status
  if (workflowStatus) {
    return [
      `Symphony-app run ${runId} finished with status ${workflowStatus}.`,
      result.knowledgeCandidate?.path ? `Pending knowledge candidate: ${result.knowledgeCandidate.path}` : undefined,
    ]
      .filter(Boolean)
      .join('\n')
  }

  return `Symphony-app run ${runId} started.`
}

export function loadRunLocks({ runsRoot, fileSystem = fs } = {}) {
  const locks = new Set()
  if (!runsRoot || !fileSystem.existsSync(runsRoot)) {
    return locks
  }

  for (const entry of fileSystem.readdirSync(runsRoot)) {
    const metadataPath = path.join(runsRoot, entry, 'run.json')
    if (!fileSystem.existsSync(metadataPath)) {
      continue
    }

    try {
      const metadata = JSON.parse(fileSystem.readFileSync(metadataPath, 'utf8'))
      const task = metadata.task ?? {}
      const identifier = task.identifier ?? task.id
      if (task.source && identifier && metadata.status !== 'failed') {
        locks.add(`${task.source}:${identifier}`)
      }
    } catch {
      continue
    }
  }

  return locks
}
