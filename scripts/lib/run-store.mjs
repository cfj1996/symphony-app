import fs from 'node:fs'
import path from 'node:path'

export function createRun({ runsRoot, task, projectNames = [], workflowId, now = () => new Date(), fileSystem = fs }) {
  const timestamp = now().toISOString()
  const runId = `${sanitizeSegment(task.source)}-${sanitizeSegment(task.identifier ?? task.id)}`
  const runRoot = path.join(runsRoot, runId)
  const stagesRoot = path.join(runRoot, 'stages')
  const artifactsRoot = path.join(runRoot, 'artifacts')

  fileSystem.mkdirSync(stagesRoot, { recursive: true })
  fileSystem.mkdirSync(artifactsRoot, { recursive: true })

  const metadata = {
    runId,
    task,
    projectNames,
    workflowId,
    status: 'created',
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  fileSystem.writeFileSync(path.join(runRoot, 'run.json'), `${JSON.stringify(metadata, null, 2)}\n`)
  fileSystem.writeFileSync(path.join(runRoot, 'journal.md'), `# Run ${runId}\n\n`)

  return { runId, runRoot, stagesRoot, artifactsRoot, metadata, fileSystem }
}

export function writeStageResult(run, stageId, result) {
  const targetPath = path.join(run.stagesRoot, `${sanitizeSegment(stageId)}.json`)
  run.fileSystem.writeFileSync(targetPath, `${JSON.stringify({ stageId, ...result }, null, 2)}\n`)
}

export function appendJournal(run, message, now = () => new Date()) {
  run.fileSystem.appendFileSync(runJournalPath(run), `- ${now().toISOString()} ${message}\n`)
}

export function runJournalPath(run) {
  return path.join(run.runRoot, 'journal.md')
}

export function sanitizeSegment(value) {
  return String(value || 'run').replace(/[^a-zA-Z0-9._-]/g, '_')
}
