import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { loadRunLocks, pollOnce } from './lib/poller.mjs'

describe('poller', () => {
  it('starts one run for an unlocked candidate task and reports start', async () => {
    const comments = []
    const started = []
    const locks = new Set()

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [
            {
              id: 'issue-1',
              source: 'linear',
              identifier: 'ENG-42',
              title: 'Fix checkout',
              labels: ['checkout'],
              projectHints: ['shop'],
            },
          ]
        },
        async postTaskComment(id, body) {
          comments.push({ id, body })
        },
      },
      locks,
      startRun: async (task) => {
        started.push(task.identifier)
        return { runId: 'linear-ENG-42' }
      },
    })

    assert.deepEqual(started, ['ENG-42'])
    assert.equal(locks.has('linear:ENG-42'), true)
    assert.deepEqual(comments, [{ id: 'issue-1', body: 'Symphony-app run linear-ENG-42 started.' }])
    assert.deepEqual(result, { scanned: 1, started: 1 })
  })

  it('skips locked candidate tasks', async () => {
    const locks = new Set(['linear:ENG-42'])
    const started = []

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [{ id: 'issue-1', source: 'linear', identifier: 'ENG-42', title: 'Fix checkout' }]
        },
      },
      locks,
      startRun: async (task) => {
        started.push(task.identifier)
        return { runId: 'linear-ENG-42' }
      },
    })

    assert.deepEqual(started, [])
    assert.deepEqual(result, { scanned: 1, started: 0 })
  })

  it('does not require postTaskComment on the board adapter', async () => {
    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [{ id: 'issue-2', source: 'linear', identifier: 'ENG-43', title: 'Fix cart' }]
        },
      },
      startRun: async () => ({ runId: 'linear-ENG-43' }),
    })

    assert.deepEqual(result, { scanned: 1, started: 1 })
  })

  it('releases the task lock, comments failure, and continues when startRun fails', async () => {
    const locks = new Set()
    const comments = []
    const started = []

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [
            { id: 'issue-3', source: 'linear', identifier: 'ENG-44', title: 'Fix payment' },
            { id: 'issue-4', source: 'linear', identifier: 'ENG-45', title: 'Fix cart' },
          ]
        },
        async postTaskComment(id, body) {
          comments.push({ id, body })
        },
      },
      locks,
      startRun: async (task) => {
        if (task.identifier === 'ENG-44') {
          throw new Error('runner failed')
        }
        started.push(task.identifier)
        return { runId: 'linear-ENG-45' }
      },
    })

    assert.deepEqual(started, ['ENG-45'])
    assert.equal(locks.has('linear:ENG-44'), false)
    assert.equal(locks.has('linear:ENG-45'), true)
    assert.deepEqual(comments, [
      { id: 'issue-3', body: 'Symphony-app run failed before completion: runner failed' },
      { id: 'issue-4', body: 'Symphony-app run linear-ENG-45 started.' },
    ])
    assert.deepEqual(result, { scanned: 2, started: 1, failed: 1 })
  })

  it('posts completed run status and pending knowledge path when available', async () => {
    const comments = []

    await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [{ id: 'issue-7', source: 'linear', identifier: 'ENG-47', title: 'Fix review' }]
        },
        async postTaskComment(id, body) {
          comments.push({ id, body })
        },
      },
      startRun: async () => ({
        run: { runId: 'linear-ENG-47' },
        workflowResult: { status: 'complete' },
        knowledgeCandidate: { path: 'knowledge/pending/linear-ENG-47.md' },
      }),
    })

    assert.deepEqual(comments, [
      {
        id: 'issue-7',
        body: [
          'Symphony-app run linear-ENG-47 finished with status complete.',
          'Pending knowledge candidate: knowledge/pending/linear-ENG-47.md',
        ].join('\n'),
      },
    ])
  })

  it('continues subsequent tasks when posting a task comment fails', async () => {
    const started = []

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [
            { id: 'issue-5', source: 'linear', identifier: 'ENG-45', title: 'Fix first' },
            { id: 'issue-6', source: 'linear', identifier: 'ENG-46', title: 'Fix second' },
          ]
        },
        async postTaskComment(taskId) {
          if (taskId === 'issue-5') {
            throw new Error('comment failed')
          }
        },
      },
      startRun: async (task) => {
        started.push(task.identifier)
        return { runId: `linear-${task.identifier}` }
      },
    })

    assert.deepEqual(started, ['ENG-45', 'ENG-46'])
    assert.equal(result.scanned, 2)
    assert.equal(result.started, 2)
    assert.equal(result.commentsFailed, 1)
  })

  it('continues subsequent tasks when posting a failure comment also fails', async () => {
    const started = []

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [
            { id: 'issue-8', source: 'linear', identifier: 'ENG-48', title: 'Fix first' },
            { id: 'issue-9', source: 'linear', identifier: 'ENG-49', title: 'Fix second' },
          ]
        },
        async postTaskComment() {
          throw new Error('comment failed')
        },
      },
      startRun: async (task) => {
        if (task.identifier === 'ENG-48') {
          throw new Error('runner failed')
        }
        started.push(task.identifier)
        return { runId: `linear-${task.identifier}` }
      },
    })

    assert.deepEqual(started, ['ENG-49'])
    assert.deepEqual(result, { scanned: 2, started: 1, failed: 1, commentsFailed: 2 })
  })

  it('uses the task id for the lock key when identifier is missing', async () => {
    const locks = new Set()

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [{ id: 'issue-4', source: 'linear', title: 'Fix search' }]
        },
      },
      locks,
      startRun: async () => ({ runId: 'linear-issue-4' }),
    })

    assert.equal(locks.has('linear:issue-4'), true)
    assert.deepEqual(result, { scanned: 1, started: 1 })
  })

  it('throws a clear error when task identifier and id are missing', async () => {
    const locks = new Set()

    await assert.rejects(
      pollOnce({
        boardAdapter: {
          async listCandidateTasks() {
            return [{ source: 'linear', title: 'Fix missing id' }]
          },
        },
        locks,
        startRun: async () => ({ runId: 'linear-missing' }),
      }),
      /Task is missing identifier\/id/,
    )

    assert.equal(locks.size, 0)
  })

  it('loads durable locks from existing run metadata', () => {
    const runsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-runs-'))
    const runRoot = path.join(runsRoot, 'linear-ENG-42')
    fs.mkdirSync(runRoot, { recursive: true })
    fs.writeFileSync(
      path.join(runRoot, 'run.json'),
      JSON.stringify({
        status: 'running',
        task: { source: 'linear', identifier: 'ENG-42' },
      }),
    )

    assert.deepEqual([...loadRunLocks({ runsRoot })], ['linear:ENG-42'])
  })

  it('does not load durable locks for failed runs', () => {
    const runsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-runs-'))
    const runRoot = path.join(runsRoot, 'linear-ENG-42')
    fs.mkdirSync(runRoot, { recursive: true })
    fs.writeFileSync(
      path.join(runRoot, 'run.json'),
      JSON.stringify({
        status: 'failed',
        task: { source: 'linear', identifier: 'ENG-42' },
      }),
    )

    assert.deepEqual([...loadRunLocks({ runsRoot })], [])
  })
})
