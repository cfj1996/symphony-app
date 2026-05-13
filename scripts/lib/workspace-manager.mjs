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
  const root = path.resolve(workspaceRoot)
  const workspacePath = path.resolve(root, safeSource, safeIdentifier, safeProject)

  assertInsideRoot(root, workspacePath)

  if (fileSystem.existsSync(workspacePath) && !fileSystem.statSync(workspacePath).isDirectory()) {
    fileSystem.rmSync(workspacePath, { recursive: true, force: true })
  }

  fileSystem.mkdirSync(workspacePath, { recursive: true })

  if (project.bootstrap) {
    const result = await runCommand(project.bootstrap, { cwd: workspacePath })
    if (result.status !== 0) {
      const output = result.stderr || result.stdout || `exit status ${result.status}`
      throw new Error(`Bootstrap failed for ${project.name}: ${output}`)
    }
  }

  return { path: workspacePath, projectName: project.name }
}

export function sanitizeSegment(value) {
  return String(value || 'workspace').replace(/[^a-zA-Z0-9._-]/g, '_')
}

function assertInsideRoot(root, targetPath) {
  const relative = path.relative(root, targetPath)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Workspace path escapes root: ${targetPath}`)
  }
}
