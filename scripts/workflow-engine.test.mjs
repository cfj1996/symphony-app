import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAgentRegistry } from './lib/agent-adapters.mjs'
import { runWorkflow } from './lib/workflow-engine.mjs'

describe('workflow-engine', () => {
  it('runs ordered stages and follows a review failure gate back to develop', async () => {
    const calls = []
    const stageResults = []
    const agents = createAgentRegistry({
      developResults: [{ gate: 'pass' }, { gate: 'pass' }],
      reviewResults: [{ gate: 'fail' }, { gate: 'pass' }],
      onCall: (stageId) => calls.push(stageId),
    })

    const result = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [
          { id: 'plan', agent: 'gemini-planner', gate: { onPass: 'develop' } },
          { id: 'develop', agent: 'codex-local', gate: { onPass: 'review' } },
          { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete', onFailure: 'develop' } },
        ],
      },
      agents,
      context: { task: { identifier: 'ENG-42' } },
      onStageResult: async (stage, stageResult) => stageResults.push({ stageId: stage.id, gate: stageResult.gate }),
      maxStageRuns: 6,
    })

    assert.deepEqual(calls, ['plan', 'develop', 'review', 'develop', 'review'])
    assert.deepEqual(stageResults, [
      { stageId: 'plan', gate: 'pass' },
      { stageId: 'develop', gate: 'pass' },
      { stageId: 'review', gate: 'fail' },
      { stageId: 'develop', gate: 'pass' },
      { stageId: 'review', gate: 'pass' },
    ])
    assert.equal(result.status, 'complete')
  })

  it('simulated planner returns a passing gate and plan output', async () => {
    const agents = createAgentRegistry()

    const result = await agents['gemini-planner'].run({ stage: { id: 'plan' }, context: {} })

    assert.equal(result.gate, 'pass')
    assert.equal(result.status, 'passed')
    assert.match(result.output.plan, /Simulated plan/)
  })

  it('pauses on needsHuman when no explicit route is configured', async () => {
    const agents = createAgentRegistry({ reviewResults: [{ gate: 'needsHuman' }] })

    const result = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [
          { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete' } },
        ],
      },
      agents,
    })

    assert.deepEqual(result, { status: 'paused', stageId: 'review' })
  })

  it('completes immediately when a stage returns a complete gate', async () => {
    const calls = []

    const result = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [
          { id: 'develop', agent: 'codex-local', gate: { onPass: 'review' } },
          { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete' } },
        ],
      },
      agents: createAgentRegistry({
        developResults: [{ gate: 'complete' }],
        onCall: (stageId) => calls.push(stageId),
      }),
    })

    assert.deepEqual(calls, ['develop'])
    assert.deepEqual(result, { status: 'complete' })
  })

  it('pauses immediately when a stage returns a pause gate', async () => {
    const calls = []

    const result = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [
          { id: 'develop', agent: 'codex-local', gate: { onPass: 'review' } },
          { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete' } },
        ],
      },
      agents: createAgentRegistry({
        developResults: [{ gate: 'pause' }],
        onCall: (stageId) => calls.push(stageId),
      }),
    })

    assert.deepEqual(calls, ['develop'])
    assert.deepEqual(result, { status: 'paused', stageId: 'develop' })
  })

  it('returns blocked for unknown agents and unknown next stages', async () => {
    const unknownAgent = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [{ id: 'plan', agent: 'missing-agent', gate: { onPass: 'complete' } }],
      },
      agents: createAgentRegistry(),
    })

    const unknownNextStage = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [{ id: 'plan', agent: 'gemini-planner', gate: { onPass: 'missing-stage' } }],
      },
      agents: createAgentRegistry(),
    })

    assert.equal(unknownAgent.status, 'blocked')
    assert.match(unknownAgent.reason, /Unknown agent missing-agent/)
    assert.equal(unknownNextStage.status, 'blocked')
    assert.match(unknownNextStage.reason, /Unknown next stage missing-stage/)
  })

  it('returns blocked for blocked gate results and maxStageRuns loops', async () => {
    const blocked = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [{ id: 'develop', agent: 'codex-local', gate: { onPass: 'complete' } }],
      },
      agents: createAgentRegistry({ developResults: [{ gate: 'blocked', reason: 'workspace dirty' }] }),
    })

    const loop = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [{ id: 'develop', agent: 'codex-local', gate: { onPass: 'develop' } }],
      },
      agents: createAgentRegistry({ developResults: [{ gate: 'pass' }, { gate: 'pass' }, { gate: 'pass' }] }),
      maxStageRuns: 2,
    })

    assert.deepEqual(blocked, { status: 'blocked', stageId: 'develop', reason: 'workspace dirty' })
    assert.equal(loop.status, 'blocked')
    assert.match(loop.reason, /maxStageRuns/)
  })
})
