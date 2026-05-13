import fs from 'node:fs'
import path from 'node:path'

export function loadRunKnowledge({ globalKnowledge = [], task = {}, projects = [], fileSystem = fs }) {
  const sections = []

  for (const knowledgePath of globalKnowledge) {
    collectPath(sections, 'global', knowledgePath, fileSystem)
  }

  sections.push({
    kind: 'task',
    path: `board:${task.identifier ?? task.id ?? 'unknown'}`,
    content: formatTaskKnowledge(task),
  })

  for (const project of projects) {
    for (const knowledgePath of project.knowledge ?? []) {
      collectPath(sections, 'project', knowledgePath, fileSystem)
    }
  }

  return {
    sections,
    prompt: sections.map(formatSection).join('\n\n'),
  }
}

function collectPath(sections, kind, targetPath, fileSystem) {
  if (!targetPath || !fileSystem.existsSync(targetPath)) {
    return
  }

  const stats = fileSystem.statSync(targetPath)

  if (stats.isDirectory()) {
    const entries = fileSystem.readdirSync(targetPath).sort((a, b) => a.localeCompare(b))
    for (const entry of entries) {
      collectPath(sections, kind, path.join(targetPath, entry), fileSystem)
    }
    return
  }

  if (stats.isFile()) {
    sections.push({
      kind,
      path: targetPath,
      content: fileSystem.readFileSync(targetPath, 'utf8'),
    })
  }
}

function formatTaskKnowledge(task) {
  return [
    `Task ${task.identifier ?? task.id ?? 'unknown'}`,
    `Title: ${task.title ?? ''}`,
    '',
    task.description ?? '',
  ].join('\n')
}

function formatSection(section) {
  return `## ${section.kind}: ${section.path}\n\n${section.content}`
}
