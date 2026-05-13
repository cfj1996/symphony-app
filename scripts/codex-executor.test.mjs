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
        calls.push({
          command,
          args: options.args,
          cwd: options.cwd,
          input: options.input,
          timeoutMs: options.timeoutMs,
        })
        return { status: 0, stdout: 'done', stderr: 'notes' }
      },
      gitSummary: async (gitWorkspace) => {
        assert.equal(gitWorkspace, workspace)
        return { status: ' M src/app.ts', changedFiles: ['src/app.ts'], diffSummary: 'src/app.ts | 2 +-' }
      },
    })

    assert.deepEqual(calls, [
      {
        command: 'codex',
        args: ['exec', '--json'],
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
    assert.equal(result.output.displayCommand, 'codex exec --json')
    assert.equal(path.dirname(result.output.stdoutPath), path.join(artifactsRoot, 'Y29kZXg-1'))
    assert.equal(result.output.stdoutPath, path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stdout.log'))
    assert.equal(result.output.stderrPath, path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stderr.log'))
    assert.match(fs.readFileSync(path.join(artifactsRoot, 'Y29kZXg-1', 'codex-prompt.md'), 'utf8'), /checkout fix/)
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stdout.log'), 'utf8'), 'done')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stderr.log'), 'utf8'), 'notes')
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

    assert.deepEqual(calls, [{ command: 'codex', timeoutMs: 3600000 }])
    assert.deepEqual(result.output.changedFiles, [])
    assert.equal(result.output.status, '')
    assert.equal(result.output.diffSummary, '')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stdout.log'), 'utf8'), '')
    assert.equal(fs.readFileSync(path.join(artifactsRoot, 'Y29kZXg-1', 'codex-stderr.log'), 'utf8'), '')
  })

  it('writes each stage attempt to a deterministic artifact subdirectory', async () => {
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))

    const first = await runCodexStage({
      agent: { command: 'codex', args: ['exec'] },
      workspace: '/workspace/shop',
      prompt: 'First pass',
      artifactsRoot,
      stageId: 'develop/fix checkout',
      attempt: 1,
      runCommand: async () => ({ status: 0, stdout: 'first' }),
    })

    const second = await runCodexStage({
      agent: { command: 'codex', args: ['exec'] },
      workspace: '/workspace/shop',
      prompt: 'Retry pass',
      artifactsRoot,
      stageId: 'develop/fix checkout',
      attempt: 2,
      runCommand: async () => ({ status: 0, stdout: 'second' }),
    })

    assert.notEqual(path.dirname(first.output.stdoutPath), path.dirname(second.output.stdoutPath))
    assert.equal(path.basename(path.dirname(first.output.stdoutPath)), 'ZGV2ZWxvcC9maXggY2hlY2tvdXQ-1')
    assert.equal(path.basename(path.dirname(second.output.stdoutPath)), 'ZGV2ZWxvcC9maXggY2hlY2tvdXQ-2')
    assert.equal(fs.readFileSync(first.output.stdoutPath, 'utf8'), 'first')
    assert.equal(fs.readFileSync(second.output.stdoutPath, 'utf8'), 'second')
  })

  it('returns command result when git summary fails', async () => {
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec'] },
      workspace: '/workspace/shop',
      prompt: 'Keep command result',
      artifactsRoot,
      runCommand: async () => ({ status: 0, stdout: 'done' }),
      gitSummary: async () => {
        throw new Error('git unavailable')
      },
    })

    assert.equal(result.status, 'passed')
    assert.equal(result.gate, 'pass')
    assert.deepEqual(result.output.changedFiles, [])
    assert.equal(result.output.status, '')
    assert.equal(result.output.diffSummary, '')
    assert.equal(result.output.gitSummaryError, 'git unavailable')
  })

  it('fails timed out commands and includes timeout metadata', async () => {
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec'], timeoutMs: 5 },
      workspace: '/workspace/shop',
      prompt: 'Slow command',
      artifactsRoot,
      runCommand: async () => ({
        timedOut: true,
        signal: 'SIGTERM',
        error: new Error('command timed out'),
        stdout: 'partial',
        stderr: 'timeout',
      }),
    })

    assert.equal(result.status, 'failed')
    assert.equal(result.gate, 'fail')
    assert.equal(result.output.exitCode, undefined)
    assert.equal(result.output.timedOut, true)
    assert.equal(result.output.signal, 'SIGTERM')
    assert.equal(result.output.errorMessage, 'command timed out')
    assert.equal(fs.readFileSync(result.output.stdoutPath, 'utf8'), 'partial')
  })
})
