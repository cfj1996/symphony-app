import fs from 'node:fs'
import path from 'node:path'

export async function createProjectWorkspace({
  workspaceRoot,
  task,
  project,
  runCommand,
  fileSystem = fs,
}) {
  const safeSource = sanitizeSegment(task.source)
  const safeIdentifier = sanitizeSegment(task.identifier ?? task.id)
  const safeProject = sanitizeSegment(project.name)
  const rootPath = path.resolve(workspaceRoot)
  fileSystem.mkdirSync(rootPath, { recursive: true })
  const root = fileSystem.realpathSync(rootPath)
  const workspacePath = path.resolve(root, safeSource, safeIdentifier, safeProject)

  assertInsideRoot(root, workspacePath)
  validateExistingAncestors(root, workspacePath, fileSystem)

  if (fileSystem.existsSync(workspacePath)) {
    const workspaceStats = fileSystem.lstatSync(workspacePath)
    if (workspaceStats.isSymbolicLink?.()) {
      throw new Error(`Workspace path is a symlink and may escape root: ${workspacePath}`)
    }

    const parentRealPath = fileSystem.realpathSync(path.dirname(workspacePath))
    assertInsideRoot(root, parentRealPath)

    if (!workspaceStats.isDirectory()) {
      fileSystem.rmSync(workspacePath, { recursive: true, force: true })
    }
  }

  fileSystem.mkdirSync(workspacePath, { recursive: true })
  const canonicalWorkspacePath = fileSystem.realpathSync(workspacePath)
  assertInsideRoot(root, canonicalWorkspacePath)

  if (project.bootstrap) {
    const result = await runCommand(project.bootstrap, { cwd: canonicalWorkspacePath })
    if (result.status !== 0) {
      const output = result.stderr || result.stdout || `exit status ${result.status}`
      throw new Error(`Bootstrap failed for ${project.name}: ${output}`)
    }
  }

  return { path: canonicalWorkspacePath, projectName: project.name }
}

export function sanitizeSegment(value) {
  return String(value || 'workspace').replace(/[^a-zA-Z0-9._-]/g, '_')
}

function assertInsideRoot(root, targetPath) {
  const relative = path.relative(root, targetPath)
  if (relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Workspace path escapes root: ${targetPath}`)
  }
}

function validateExistingAncestors(root, targetPath, fileSystem) {
  const relativePath = path.relative(root, targetPath)
  const segments = relativePath.split(path.sep).filter(Boolean)
  let currentPath = root

  for (const segment of segments.slice(0, -1)) {
    currentPath = path.join(currentPath, segment)

    if (!fileSystem.existsSync(currentPath)) {
      continue
    }

    const stats = fileSystem.lstatSync(currentPath)
    if (stats.isSymbolicLink?.()) {
      throw new Error(`Workspace ancestor is a symlink and may escape root: ${currentPath}`)
    }

    if (!stats.isDirectory()) {
      throw new Error(`Workspace ancestor is not a directory: ${currentPath}`)
    }

    assertInsideRoot(root, fileSystem.realpathSync(currentPath))
  }
}
