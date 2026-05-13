export async function pollOnce({ boardAdapter, locks = new Set(), startRun }) {
  const tasks = await boardAdapter.listCandidateTasks()
  let started = 0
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
      throw error
    }

    started += 1

    if (boardAdapter.postTaskComment) {
      try {
        await boardAdapter.postTaskComment(task.id, `Started symphony-app run ${run.runId}`)
      } catch {
        commentsFailed += 1
      }
    }
  }

  return {
    scanned: tasks.length,
    started,
    ...(commentsFailed > 0 ? { commentsFailed } : {}),
  }
}
