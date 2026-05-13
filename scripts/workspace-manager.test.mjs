import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { createProjectWorkspace, sanitizeSegment } from './lib/workspace-manager.mjs'

describe('workspace-manager', () => {
  it('creates sanitized workspaces inside the configured root', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))

    const workspace = await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG/42' },
      project: { name: 'admin app' },
      runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
    })

    assert.equal(workspace.path, path.join(root, 'linear', 'ENG_42', 'admin_app'))
    assert.equal(workspace.projectName, 'admin app')
    assert.equal(fs.statSync(workspace.path).isDirectory(), true)
  })

  it('sanitizes unsafe path segments', () => {
    assert.equal(sanitizeSegment('../ABC 123'), '.._ABC_123')
  })

  it('runs project bootstrap with the canonical workspace cwd', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const commands = []

    const workspace = await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app', bootstrap: 'echo boot' },
      runCommand: async (command, options) => {
        commands.push({ command, cwd: options.cwd })
        return { status: 0, stdout: 'booted', stderr: '' }
      },
    })

    const canonicalPath = fs.realpathSync(workspace.path)
    assert.equal(workspace.path, canonicalPath)
    assert.deepEqual(commands, [{ command: 'echo boot', cwd: canonicalPath }])
  })

  it('copies project source into the isolated workspace before bootstrap', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-project-'))
    fs.writeFileSync(path.join(projectRoot, 'README.md'), 'source docs')
    fs.mkdirSync(path.join(projectRoot, 'src'))
    fs.writeFileSync(path.join(projectRoot, 'src', 'index.js'), 'console.log("hello")')
    fs.mkdirSync(path.join(projectRoot, 'node_modules'))
    fs.writeFileSync(path.join(projectRoot, 'node_modules', 'ignored.js'), 'heavy')

    const workspace = await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app', path: projectRoot },
      runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
    })

    assert.equal(fs.readFileSync(path.join(workspace.path, 'README.md'), 'utf8'), 'source docs')
    assert.equal(fs.readFileSync(path.join(workspace.path, 'src', 'index.js'), 'utf8'), 'console.log("hello")')
    assert.equal(fs.existsSync(path.join(workspace.path, 'node_modules', 'ignored.js')), false)
  })

  it('clears stale workspace contents before copying project source', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const projectRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-project-'))
    fs.writeFileSync(path.join(projectRoot, 'README.md'), 'current')

    const workspace = await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app', path: projectRoot },
      runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
    })
    fs.writeFileSync(path.join(workspace.path, 'stale.txt'), 'old')

    await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app', path: projectRoot },
      runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
    })

    assert.equal(fs.existsSync(path.join(workspace.path, 'stale.txt')), false)
    assert.equal(fs.readFileSync(path.join(workspace.path, 'README.md'), 'utf8'), 'current')
  })

  it('replaces a non-directory workspace path with a directory', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const workspacePath = path.join(root, 'linear', 'ENG-42', 'admin_app')
    fs.mkdirSync(path.dirname(workspacePath), { recursive: true })
    fs.writeFileSync(workspacePath, 'stale file')

    await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app' },
      runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
    })

    assert.equal(fs.statSync(workspacePath).isDirectory(), true)
  })

  it('rejects workspace paths that escape the configured root', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))

    await assert.rejects(
      createProjectWorkspace({
        workspaceRoot: root,
        task: { source: '..', identifier: 'ENG-42' },
        project: { name: 'admin app' },
        runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
      }),
      /escapes root/,
    )
  })

  it('throws bootstrap output when bootstrap fails', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))

    await assert.rejects(
      createProjectWorkspace({
        workspaceRoot: root,
        task: { source: 'linear', identifier: 'ENG-42' },
        project: { name: 'admin app', bootstrap: 'npm install' },
        runCommand: async () => ({ status: 1, stdout: 'install failed', stderr: 'missing package' }),
      }),
      /Bootstrap failed for admin app: missing package/,
    )
  })

  it('canonicalizes a symlinked workspace root before returning and bootstrapping', async (t) => {
    const realRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-real-root-'))
    const rootLink = `${realRoot}-link`
    if (!createDirectorySymlinkOrSkip(t, realRoot, rootLink)) return
    const commands = []

    const workspace = await createProjectWorkspace({
      workspaceRoot: rootLink,
      task: { source: 'linear', identifier: 'ENG-42' },
      project: { name: 'admin app', bootstrap: 'echo boot' },
      runCommand: async (command, options) => {
        commands.push({ command, cwd: options.cwd })
        return { status: 0, stdout: 'booted', stderr: '' }
      },
    })

    assert.equal(workspace.path, path.join(fs.realpathSync(realRoot), 'linear', 'ENG-42', 'admin_app'))
    assert.deepEqual(commands, [{ command: 'echo boot', cwd: workspace.path }])
  })

  it('rejects a symlinked ancestor that escapes the canonical root', async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-outside-'))
    const ancestorLink = path.join(root, 'linear')
    if (!createDirectorySymlinkOrSkip(t, outside, ancestorLink)) return

    await assert.rejects(
      createProjectWorkspace({
        workspaceRoot: root,
        task: { source: 'linear', identifier: 'ENG-42' },
        project: { name: 'admin app' },
        runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
      }),
      /symlink|escapes root/,
    )
  })

  it('rejects a final workspace path that is a symlink', async (t) => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-outside-'))
    const workspacePath = path.join(root, 'linear', 'ENG-42', 'admin_app')
    fs.mkdirSync(path.dirname(workspacePath), { recursive: true })
    if (!createDirectorySymlinkOrSkip(t, outside, workspacePath)) return

    await assert.rejects(
      createProjectWorkspace({
        workspaceRoot: root,
        task: { source: 'linear', identifier: 'ENG-42' },
        project: { name: 'admin app' },
        runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
      }),
      /symlink|escapes root/,
    )
  })
})

function createDirectorySymlinkOrSkip(t, target, linkPath) {
  try {
    fs.symlinkSync(target, linkPath, process.platform === 'win32' ? 'junction' : 'dir')
    return true
  } catch (error) {
    t.skip(`directory symlink unavailable: ${error.message}`)
    return false
  }
}
