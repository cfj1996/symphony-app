import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBoardAdapter, normalizeLinearIssue } from './lib/board-adapters.mjs'
import { createTask } from './lib/task-model.mjs'

describe('task model', () => {
  it('creates the internal task shape', () => {
    const raw = { sourcePayload: true }

    assert.deepEqual(
      createTask({
        id: 'issue-id',
        source: 'linear',
        identifier: 'ENG-42',
        title: 'Fix checkout',
        description: 'Checkout fails for coupons',
        status: 'Todo',
        labels: ['checkout', 'bug'],
        assignee: 'Cfj',
        url: 'https://linear.app/acme/issue/ENG-42',
        projectHints: ['Payments', 'checkout', 'bug'],
        raw,
      }),
      {
        id: 'issue-id',
        source: 'linear',
        identifier: 'ENG-42',
        title: 'Fix checkout',
        description: 'Checkout fails for coupons',
        status: 'Todo',
        labels: ['checkout', 'bug'],
        assignee: 'Cfj',
        url: 'https://linear.app/acme/issue/ENG-42',
        projectHints: ['Payments', 'checkout', 'bug'],
        raw,
      },
    )
  })
})

describe('board adapters', () => {
  it('normalizes Linear issue payloads into internal tasks', () => {
    const issue = {
      id: 'issue-id',
      identifier: 'ENG-42',
      title: 'Fix checkout',
      description: 'Checkout fails for coupons',
      url: 'https://linear.app/acme/issue/ENG-42',
      state: { name: 'Todo' },
      labels: { nodes: [{ name: 'checkout' }, { name: 'bug' }] },
      assignee: { name: 'Cfj' },
      project: { name: 'Payments' },
    }

    assert.deepEqual(normalizeLinearIssue(issue), {
      id: 'issue-id',
      source: 'linear',
      identifier: 'ENG-42',
      title: 'Fix checkout',
      description: 'Checkout fails for coupons',
      status: 'Todo',
      labels: ['checkout', 'bug'],
      assignee: 'Cfj',
      url: 'https://linear.app/acme/issue/ENG-42',
      projectHints: ['Payments', 'checkout', 'bug'],
      raw: issue,
    })
  })

  it('normalizes Linear issues with a configured board source', () => {
    const issue = {
      id: 'issue-id',
      identifier: 'ENG-42',
      title: 'Fix checkout',
      state: { name: 'Todo' },
    }

    assert.equal(normalizeLinearIssue(issue, { source: 'linear-eng' }).source, 'linear-eng')
  })

  it('returns disabled adapters for Tapd and ZenTao in the MVP', async () => {
    const tapd = createBoardAdapter({ kind: 'tapd', name: 'Tapd', enabled: false })
    const zentao = createBoardAdapter({ kind: 'zentao', name: 'ZenTao', enabled: false })

    assert.equal(tapd.kind, 'tapd')
    assert.equal(tapd.name, 'Tapd')
    assert.deepEqual(await tapd.listCandidateTasks(), [])
    assert.deepEqual(await tapd.postTaskComment('TAPD-1', 'hello'), {
      skipped: true,
      reason: 'tapd adapter is disabled in the MVP',
    })

    assert.equal(zentao.kind, 'zentao')
    assert.equal(zentao.name, 'ZenTao')
    assert.deepEqual(await zentao.listCandidateTasks(), [])
    assert.deepEqual(await zentao.postTaskComment('ZEN-1', 'hello'), {
      skipped: true,
      reason: 'zentao adapter is disabled in the MVP',
    })
  })

  it('returns a disabled adapter for unknown board kinds', async () => {
    const adapter = createBoardAdapter({ kind: 'jira', name: 'Jira' })

    assert.equal(adapter.kind, 'jira')
    assert.equal(adapter.name, 'Jira')
    assert.deepEqual(await adapter.listCandidateTasks(), [])
    assert.deepEqual(await adapter.postTaskComment('JIRA-1', 'hello'), {
      skipped: true,
      reason: 'jira adapter is disabled in the MVP',
    })
  })

  it('requires a Linear API key before listing candidates or posting comments', async () => {
    const adapter = createBoardAdapter(
      { id: 'linear-eng', kind: 'linear', name: 'Linear Engineering' },
      { env: {}, fetchImpl: undefined },
    )

    assert.equal(adapter.kind, 'linear')
    assert.equal(adapter.name, 'Linear Engineering')
    assert.equal(adapter.source, 'linear-eng')
    await assert.rejects(() => adapter.listCandidateTasks(), /Linear adapter requires LINEAR_API_KEY/)
    await assert.rejects(() => adapter.postTaskComment('issue-id', 'hello'), /Linear adapter requires LINEAR_API_KEY/)
  })

  it('fetches Linear candidate issues with active state filtering', async () => {
    const requests = []
    const adapter = createBoardAdapter(
      { id: 'linear-eng', kind: 'linear', name: 'Linear Engineering', env: 'LINEAR_API_KEY', activeStates: ['Todo'] },
      {
        env: { LINEAR_API_KEY: 'token' },
        fetchImpl: async (url, init) => {
          requests.push({ url, init, body: JSON.parse(init.body) })
          return {
            ok: true,
            async json() {
              return {
                data: {
                  issues: {
                    nodes: [
                      {
                        id: 'issue-id',
                        identifier: 'ENG-42',
                        title: 'Fix checkout',
                        description: 'Checkout fails',
                        url: 'https://linear.app/acme/issue/ENG-42',
                        state: { name: 'Todo' },
                        labels: { nodes: [{ name: 'symphony' }] },
                        project: { name: 'Symphony' },
                      },
                    ],
                  },
                },
              }
            },
          }
        },
      },
    )

    const tasks = await adapter.listCandidateTasks()

    assert.equal(requests[0].url, 'https://api.linear.app/graphql')
    assert.equal(requests[0].init.method, 'POST')
    assert.equal(requests[0].init.headers.Authorization, 'Bearer token')
    assert.deepEqual(requests[0].body.variables.filter, { state: { name: { in: ['Todo'] } } })
    assert.deepEqual(tasks.map((task) => task.identifier), ['ENG-42'])
    assert.equal(tasks[0].source, 'linear-eng')
  })

  it('posts Linear task comments through commentCreate', async () => {
    const requests = []
    const adapter = createBoardAdapter(
      { id: 'linear-eng', kind: 'linear', env: 'LINEAR_API_KEY' },
      {
        env: { LINEAR_API_KEY: 'token' },
        fetchImpl: async (url, init) => {
          requests.push({ url, init, body: JSON.parse(init.body) })
          return {
            ok: true,
            async json() {
              return { data: { commentCreate: { success: true, comment: { id: 'comment-id', url: 'https://linear/comment' } } } }
            },
          }
        },
      },
    )

    const result = await adapter.postTaskComment('issue-id', 'Started run')

    assert.deepEqual(requests[0].body.variables.input, { issueId: 'issue-id', body: 'Started run' })
    assert.deepEqual(result, { success: true, commentId: 'comment-id', url: 'https://linear/comment' })
  })

  it('surfaces Linear GraphQL errors', async () => {
    const adapter = createBoardAdapter(
      { id: 'linear-eng', kind: 'linear', env: 'LINEAR_API_KEY' },
      {
        env: { LINEAR_API_KEY: 'token' },
        fetchImpl: async () => ({
          ok: true,
          async json() {
            return { errors: [{ message: 'bad filter' }] }
          },
        }),
      },
    )

    await assert.rejects(() => adapter.listCandidateTasks(), /Linear GraphQL error: bad filter/)
  })
})
