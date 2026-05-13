import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { runCodexStage } from './lib/codex-executor.mjs'

describe('codex-executor', () => {
  it('runs Codex in the workspace and writes prompt and logs', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-workspace-'))
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))
    const calls = []

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec', '--json'], timeoutMs: 120000 },
      workspace,
      prompt: 'Implement checkout fix',
      artifactsRoot,
      runCommand: async (command, options) => {
        calls.push({ command, cwd: options.cwd, input: options.input, timeoutMs: options.timeoutMs })
        return { status: 0, stdout: 'done', stderr: 'notes' }
      },
      gitSummary: async (gitWorkspace) => {
        assert.equal(gitWorkspace, workspace)
        return { status: ' M src/app.ts', changedFiles: ['src/app.ts'], diffSummary: 'src/app.ts | 2 +-' }
      },
    })

    assert.deepEqual(calls, [
      {
        command: 'codex exec --json',
        cwd: workspace,
        input: 'Implement checkout fix',
        timeoutMs: 120000,
      },
    ])
    assert.equal(result.status, 'passed')
    assert.equal(result.gate, 'pass')
    assert.equal(result.output.exitCode, 0)
    assert.equal(result.output.changedFiles[0], 'src/app.ts')
    assert.equal(result.output.status, ' M src/app.ts')
    assert.equal(result.output.diffSummary, 'src/app.ts | 2 +-')
    assert.equal(result.output.stdoutPath, path.join(artifactsRoot, 'codex-stdout.log'))
    assert.equal(result.output.stderrPath, path.join(artifactsRoot, 'codex-stderr.log'))
    assert.match(fs.readFileSync(path.join(artifactsRoot, 'codex-prompt.md'), 'utf8'), /checkout fix/)
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'codex-stdout.log'), 'utf8'), 'done')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'codex-stderr.log'), 'utf8'), 'notes')
  })

  it('fails the gate when Codex exits nonzero', async () => {
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec'] },
      workspace: '/workspace/shop',
      prompt: 'Fix failing tests',
      artifactsRoot,
      runCommand: async () => ({ status: 12, stdout: '', stderr: 'boom' }),
      gitSummary: async () => ({ status: '?? debug.log', changedFiles: ['debug.log'], diffSummary: 'debug.log | 1 +' }),
    })

    assert.equal(result.status, 'failed')
    assert.equal(result.gate, 'fail')
    assert.equal(result.output.exitCode, 12)
    assert.equal(result.output.changedFiles[0], 'debug.log')
    assert.equal(fs.readFileSync(result.output.stderrPath, 'utf8'), 'boom')
  })

  it('uses default timeout and empty git summary when not provided', async () => {
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))
    const calls = []

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec'] },
      workspace: '/workspace/shop',
      prompt: 'Summarize changes',
      artifactsRoot,
      runCommand: async (command, options) => {
        calls.push({ command, timeoutMs: options.timeoutMs })
        return { status: 0 }
      },
    })

    assert.deepEqual(calls, [{ command: 'codex exec', timeoutMs: 3600000 }])
    assert.deepEqual(result.output.changedFiles, [])
    assert.equal(result.output.status, '')
    assert.equal(result.output.diffSummary, '')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'codex-stdout.log'), 'utf8'), '')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'codex-stderr.log'), 'utf8'), '')
  })
})
