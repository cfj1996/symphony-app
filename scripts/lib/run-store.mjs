import { Buffer } from 'node:buffer'
import fs from 'node:fs'
import path from 'node:path'

export function createRun({ runsRoot, task, projectNames = [], workflowId, now = () => new Date(), fileSystem = fs }) {
  const timestamp = now().toISOString()
  const runId = `${sanitizeSegment(task.source)}-${sanitizeSegment(task.identifier ?? task.id)}`
  const runRoot = path.join(runsRoot, runId)
  const stagesRoot = path.join(runRoot, 'stages')
  const artifactsRoot = path.join(runRoot, 'artifacts')
  const metadataPath = path.join(runRoot, 'run.json')

  fileSystem.mkdirSync(stagesRoot, { recursive: true })
  fileSystem.mkdirSync(artifactsRoot, { recursive: true })

  if (fileSystem.existsSync(metadataPath)) {
    const metadata = JSON.parse(fileSystem.readFileSync(metadataPath, 'utf8'))
    return { runId, runRoot, stagesRoot, artifactsRoot, metadata, fileSystem }
  }

  const metadata = {
    runId,
    task,
    projectNames,
    workflowId,
    status: 'created',
    createdAt: timestamp,
    updatedAt: timestamp,
  }

  fileSystem.writeFileSync(metadataPath, `${JSON.stringify(metadata, null, 2)}\n`)
  if (!fileSystem.existsSync(path.join(runRoot, 'journal.md'))) {
    fileSystem.writeFileSync(path.join(runRoot, 'journal.md'), `# Run ${runId}\n\n`)
  }

  return { runId, runRoot, stagesRoot, artifactsRoot, metadata, fileSystem }
}

export function writeStageResult(run, stageId, result) {
  run.fileSystem.writeFileSync(stageResultPath(run, stageId), `${JSON.stringify({ stageId, ...result }, null, 2)}\n`)
}

export function appendJournal(run, message, now = () => new Date()) {
  run.fileSystem.appendFileSync(runJournalPath(run), `- ${now().toISOString()} ${message}\n`)
}

export function updateRunMetadata(run, patch, now = () => new Date()) {
  run.metadata = {
    ...run.metadata,
    ...patch,
    updatedAt: now().toISOString(),
  }
  run.fileSystem.writeFileSync(path.join(run.runRoot, 'run.json'), `${JSON.stringify(run.metadata, null, 2)}\n`)
  return run.metadata
}

export function runJournalPath(run) {
  return path.join(run.runRoot, 'journal.md')
}

export function stageResultPath(run, stageId) {
  const encodedStageId = Buffer.from(String(stageId), 'utf8').toString('base64url')
  return path.join(run.stagesRoot, `${encodedStageId}.json`)
}

export function sanitizeSegment(value) {
  return String(value || 'run').replace(/[^a-zA-Z0-9._-]/g, '_')
}
