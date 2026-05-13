import fs from 'node:fs'
import path from 'node:path'

export function writeKnowledgeCandidate({ pendingRoot, run, facts = [], validation = [], fileSystem = fs }) {
  const runId = run?.runId ?? 'run'
  const task = run?.metadata?.task ?? {}
  const projectNames = run?.metadata?.projectNames ?? []
  const taskIdentifier = normalizeInline(task.identifier ?? task.id ?? runId)
  fileSystem.mkdirSync(pendingRoot, { recursive: true })
  const targetPath = safeCandidatePath(pendingRoot, runId, fileSystem)
  const content = [
    `# Knowledge Candidate: ${taskIdentifier}`,
    '',
    'Human approval required before writing this into project or global knowledge.',
    '',
    `Task: ${normalizeInline(task.title ?? '')}`,
    `Projects: ${projectNames.map(normalizeInline).join(', ')}`,
    '',
    '## Confirmed Facts',
    ...facts.map(formatBullet),
    '',
    '## Validation Evidence',
    ...validation.map(formatBullet),
    '',
  ].join('\n')

  fileSystem.writeFileSync(targetPath, content)

  return { path: targetPath, content }
}

function safeCandidatePath(pendingRoot, runId, fileSystem) {
  const root = canonicalPath(pendingRoot, fileSystem)
  const targetPath = path.resolve(root, `${sanitizeSegment(runId)}.md`)
  const relativePath = path.relative(root, targetPath)

  if (
    relativePath &&
    relativePath !== '..' &&
    !relativePath.startsWith(`..${path.sep}`) &&
    !path.isAbsolute(relativePath)
  ) {
    return targetPath
  }

  throw new Error(`Unsafe knowledge candidate path: ${targetPath}`)
}

function canonicalPath(targetPath, fileSystem) {
  if (fileSystem.realpathSync) {
    return fileSystem.realpathSync(targetPath)
  }

  return path.resolve(targetPath)
}

function sanitizeSegment(value) {
  return String(value || 'run').replace(/[^a-zA-Z0-9._-]/g, '_')
}

function normalizeInline(value) {
  return String(value ?? '').replace(/[\u0000-\u001F\u007F]+/g, ' ').replace(/\s+/g, ' ').trim()
}

function formatBullet(value) {
  const lines = String(value ?? '').split(/\r?\n|\r/)
  const [first = '', ...rest] = lines
  return [`- ${normalizeBulletLine(first)}`, ...rest.map((line) => `  ${normalizeBulletLine(line)}`)].join('\n')
}

function normalizeBulletLine(value) {
  return String(value ?? '').replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]+/g, ' ')
}
