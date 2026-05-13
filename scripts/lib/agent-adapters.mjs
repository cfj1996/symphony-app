export function createAgentRegistry({
  planResults = [],
  developResults = [{ gate: 'pass' }],
  reviewResults = [{ gate: 'pass' }],
  onCall = () => {},
} = {}) {
  const planQueue = [...planResults]
  const developQueue = [...developResults]
  const reviewQueue = [...reviewResults]

  return {
    'gemini-planner': {
      async run({ stage }) {
        onCall(stage.id)
        return mergeResult(
          { status: 'passed', gate: 'pass', output: { plan: 'Simulated plan ready for implementation' } },
          planQueue.shift(),
        )
      },
    },
    'codex-local': {
      async run({ stage }) {
        onCall(stage.id)
        return mergeResult(
          { status: 'passed', gate: 'pass', output: { summary: 'Simulated Codex implementation result' } },
          developQueue.shift(),
        )
      },
    },
    'claude-reviewer': {
      async run({ stage }) {
        onCall(stage.id)
        return mergeResult(
          { status: 'passed', gate: 'pass', output: { review: 'Simulated review passed' } },
          reviewQueue.shift(),
        )
      },
    },
  }
}

function mergeResult(defaultResult, queuedResult = {}) {
  return {
    ...defaultResult,
    ...queuedResult,
    output: {
      ...defaultResult.output,
      ...(queuedResult.output ?? {}),
    },
  }
}
