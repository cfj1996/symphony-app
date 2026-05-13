import fs from 'node:fs'
import path from 'node:path'

const DEFAULT_COPY_EXCLUDES = new Set(['.git', 'node_modules', 'dist', 'dist-ssr', '.next', 'coverage', '_build', 'deps'])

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

  const shouldClearExistingWorkspace = Boolean(project.path)
  if (fileSystem.existsSync(workspacePath)) {
    const workspaceStats = fileSystem.lstatSync(workspacePath)
    if (workspaceStats.isSymbolicLink?.()) {
      throw new Error(`Workspace path is a symlink and may escape root: ${workspacePath}`)
    }

    const parentRealPath = fileSystem.realpathSync(path.dirname(workspacePath))
    assertInsideRoot(root, parentRealPath)

    if (!workspaceStats.isDirectory()) {
      fileSystem.rmSync(workspacePath, { recursive: true, force: true })
    } else if (shouldClearExistingWorkspace) {
      fileSystem.rmSync(workspacePath, { recursive: true, force: true })
    }
  }

  fileSystem.mkdirSync(workspacePath, { recursive: true })
  const canonicalWorkspacePath = fileSystem.realpathSync(workspacePath)
  assertInsideRoot(root, canonicalWorkspacePath)

  if (project.path) {
    copyProjectSource({
      sourceRoot: project.path,
      destinationRoot: canonicalWorkspacePath,
      excludes: new Set([...(project.copyExcludes ?? []), ...DEFAULT_COPY_EXCLUDES]),
      fileSystem,
    })
  }

  if (project.bootstrap) {
    const result = await runCommand(project.bootstrap, { cwd: canonicalWorkspacePath })
    if (result.status !== 0) {
      const output = result.stderr || result.stdout || `exit status ${result.status}`
      throw new Error(`Bootstrap failed for ${project.name}: ${output}`)
    }
  }

  return { path: canonicalWorkspacePath, projectName: project.name }
}

function copyProjectSource({ sourceRoot, destinationRoot, excludes, fileSystem }) {
  if (!fileSystem.existsSync(sourceRoot)) {
    throw new Error(`Project source path does not exist: ${sourceRoot}`)
  }

  const source = fileSystem.realpathSync(path.resolve(sourceRoot))
  const destination = fileSystem.realpathSync(destinationRoot)
  copyDirectoryContents(source, destination, { sourceRoot: source, excludes, fileSystem })
}

function copyDirectoryContents(sourceDirectory, destinationDirectory, options) {
  const { sourceRoot, excludes, fileSystem } = options
  const entries = fileSystem.readdirSync(sourceDirectory)

  for (const entry of entries) {
    if (excludes.has(entry)) {
      continue
    }

    const sourcePath = path.join(sourceDirectory, entry)
    const relativePath = path.relative(sourceRoot, sourcePath)
    const destinationPath = path.join(destinationDirectory, relativePath)
    const stats = fileSystem.lstatSync(sourcePath)

    if (stats.isSymbolicLink?.()) {
      continue
    }

    if (stats.isDirectory()) {
      fileSystem.mkdirSync(destinationPath, { recursive: true })
      copyDirectoryContents(sourcePath, destinationDirectory, options)
    } else if (stats.isFile()) {
      fileSystem.mkdirSync(path.dirname(destinationPath), { recursive: true })
      fileSystem.copyFileSync(sourcePath, destinationPath)
    }
  }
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
