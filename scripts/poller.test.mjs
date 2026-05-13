import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pollOnce } from './lib/poller.mjs'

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
    assert.deepEqual(comments, [{ id: 'issue-1', body: 'Started symphony-app run linear-ENG-42' }])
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

  it('releases the task lock when startRun fails', async () => {
    const locks = new Set()

    await assert.rejects(
      pollOnce({
        boardAdapter: {
          async listCandidateTasks() {
            return [{ id: 'issue-3', source: 'linear', identifier: 'ENG-44', title: 'Fix payment' }]
          },
        },
        locks,
        startRun: async () => {
          throw new Error('runner failed')
        },
      }),
      /runner failed/,
    )

    assert.equal(locks.has('linear:ENG-44'), false)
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
})
