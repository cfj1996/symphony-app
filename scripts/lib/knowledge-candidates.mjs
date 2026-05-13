import fs from 'node:fs'
import path from 'node:path'

export function writeKnowledgeCandidate({ pendingRoot, run, facts = [], validation = [], fileSystem = fs }) {
  const runId = run?.runId ?? 'run'
  const task = run?.metadata?.task ?? {}
  const projectNames = run?.metadata?.projectNames ?? []
  const taskIdentifier = task.identifier ?? task.id ?? runId
  const targetPath = path.join(pendingRoot, `${runId}.md`)
  const content = [
    `# Knowledge Candidate: ${taskIdentifier}`,
    '',
    'Human approval required before writing this into project or global knowledge.',
    '',
    `Task: ${task.title ?? ''}`,
    `Projects: ${projectNames.join(', ')}`,
    '',
    '## Confirmed Facts',
    ...facts.map((fact) => `- ${fact}`),
    '',
    '## Validation Evidence',
    ...validation.map((item) => `- ${item}`),
    '',
  ].join('\n')

  fileSystem.mkdirSync(pendingRoot, { recursive: true })
  fileSystem.writeFileSync(targetPath, content)

  return { path: targetPath, content }
}
