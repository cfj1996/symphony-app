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
})
