import { runCodexStage } from './codex-executor.mjs'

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

export function createRuntimeAgentRegistry({
  agentsConfig = [],
  run,
  runCommand,
  fileSystem,
} = {}) {
  return Object.fromEntries(
    agentsConfig
      .filter((agent) => agent.enabled !== false)
      .map((agent) => [agent.id ?? agent.name, createRuntimeAgent(agent, { run, runCommand, fileSystem })]),
  )
}

function createRuntimeAgent(agent, { run, runCommand, fileSystem }) {
  if (agent.kind === 'codex-cli') {
    return {
      async run({ stage, context }) {
        const workspace = context.workspaces?.[0]?.path
        if (!workspace) {
          return {
            status: 'blocked',
            gate: 'blocked',
            reason: 'No workspace available for Codex execution',
          }
        }

        return runCodexStage({
          agent,
          workspace,
          prompt: buildStagePrompt({ stage, context }),
          artifactsRoot: run.artifactsRoot,
          stageId: stage.id,
          attempt: nextStageAttempt(context, stage.id),
          runCommand,
          fileSystem,
        })
      },
    }
  }

  if (agent.kind === 'simulated-reviewer') {
    return {
      async run({ stage, context }) {
        return {
          status: 'passed',
          gate: 'pass',
          output: {
            review: `Simulated review passed for ${context.task?.identifier ?? context.task?.id ?? 'task'}`,
            stage: stage.id,
          },
        }
      },
    }
  }

  return {
    async run({ stage, context }) {
      return {
        status: 'passed',
        gate: 'pass',
        output: {
          plan: `Simulated plan ready for ${context.task?.identifier ?? context.task?.id ?? 'task'}`,
          stage: stage.id,
        },
      }
    },
  }
}

function nextStageAttempt(context, stageId) {
  context.stageAttempts ??= {}
  context.stageAttempts[stageId] = (context.stageAttempts[stageId] ?? 0) + 1
  return context.stageAttempts[stageId]
}

function buildStagePrompt({ stage, context }) {
  const previousOutputs = Object.entries(context.stageOutputs ?? {})
    .map(([stageId, result]) => `## Previous Stage: ${stageId}\n\n${JSON.stringify(result.output ?? result, null, 2)}`)
    .join('\n\n')

  return [
    `# ${stage.name ?? stage.id}`,
    '',
    `Task: ${context.task?.identifier ?? context.task?.id ?? 'unknown'} - ${context.task?.title ?? ''}`,
    '',
    context.task?.description ?? '',
    '',
    '## Knowledge',
    '',
    context.knowledge?.prompt ?? '',
    previousOutputs ? `\n\n${previousOutputs}` : '',
  ].join('\n')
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
