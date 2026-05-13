import fs from 'node:fs'
import path from 'node:path'

const SKIPPED_DIRECTORIES = new Set([
  '.git',
  'node_modules',
  'dist',
  'dist-ssr',
  '.next',
  'coverage',
  '_build',
  'deps',
])

const TEXT_EXTENSIONS = new Set([
  '.md',
  '.txt',
  '.json',
  '.yaml',
  '.yml',
  '.toml',
  '.js',
  '.mjs',
  '.ts',
  '.tsx',
  '.jsx',
  '.css',
  '.html',
  '.ex',
  '.exs',
])

const TEXT_FILE_NAMES = new Set(['README', 'README.md', 'AGENTS.md', 'WORKFLOW.md'])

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
      collectPath(sections, 'project', resolveProjectKnowledgePath(project, knowledgePath), fileSystem)
    }
  }

  return {
    sections,
    prompt: sections.map(formatSection).join('\n\n'),
  }
}

function collectPath(sections, kind, targetPath, fileSystem) {
  if (!targetPath) {
    return
  }

  let stats
  try {
    if (fileSystem.existsSync && !fileSystem.existsSync(targetPath)) {
      return
    }
    stats = fileSystem.lstatSync ? fileSystem.lstatSync(targetPath) : fileSystem.statSync(targetPath)
  } catch {
    return
  }

  if (stats.isSymbolicLink?.()) {
    return
  }

  if (stats.isDirectory()) {
    if (SKIPPED_DIRECTORIES.has(path.basename(targetPath))) {
      return
    }

    let entries
    try {
      entries = fileSystem.readdirSync(targetPath).sort((a, b) => a.localeCompare(b))
    } catch {
      return
    }

    for (const entry of entries) {
      collectPath(sections, kind, path.join(targetPath, entry), fileSystem)
    }
    return
  }

  if (stats.isFile()) {
    if (!isTextKnowledgeFile(targetPath)) {
      return
    }

    try {
      sections.push({
        kind,
        path: targetPath,
        content: fileSystem.readFileSync(targetPath, 'utf8'),
      })
    } catch {
      return
    }
  }
}

function resolveProjectKnowledgePath(project, knowledgePath) {
  if (!project.path || path.isAbsolute(knowledgePath)) {
    return knowledgePath
  }

  return path.resolve(project.path, knowledgePath)
}

function isTextKnowledgeFile(targetPath) {
  const name = path.basename(targetPath)
  return TEXT_FILE_NAMES.has(name) || TEXT_EXTENSIONS.has(path.extname(name).toLowerCase())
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
