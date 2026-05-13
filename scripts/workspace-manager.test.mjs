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

  it('runs project bootstrap with the workspace cwd', async () => {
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

    assert.deepEqual(commands, [{ command: 'echo boot', cwd: workspace.path }])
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
})
