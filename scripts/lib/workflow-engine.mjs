export async function runWorkflow({
  workflow,
  agents,
  context = {},
  onStageResult = async () => {},
  maxStageRuns = 20,
}) {
  const stages = workflow.stages ?? []
  const stagesById = new Map(stages.map((stage, index) => [stage.id, { stage, index }]))
  let current = stages[0]
  let stageRuns = 0

  while (current) {
    stageRuns += 1
    if (stageRuns > maxStageRuns) {
      return { status: 'blocked', reason: `maxStageRuns exceeded after ${maxStageRuns} stage runs` }
    }

    const agent = agents[current.agent]
    if (!agent) {
      return { status: 'blocked', stageId: current.id, reason: `Unknown agent ${current.agent}` }
    }

    const result = await agent.run({ stage: current, context })
    await onStageResult(current, result)

    const transition = resolveTransition(current, result)
    if (transition === 'complete') return { status: 'complete' }
    if (transition === 'pause') return { status: 'paused', stageId: current.id }
    if (transition.status === 'blocked') return transition

    const nextStageId = transition.nextStageId ?? nextOrderedStageId(stages, stagesById.get(current.id)?.index)
    if (nextStageId === 'complete') return { status: 'complete' }
    if (nextStageId === 'pause') return { status: 'paused', stageId: current.id }
    if (!nextStageId) return { status: 'complete' }

    const next = stagesById.get(nextStageId)
    if (!next) {
      return { status: 'blocked', stageId: current.id, reason: `Unknown next stage ${nextStageId}` }
    }

    current = next.stage
  }

  return { status: 'complete' }
}

export function resolveTransition(stage, result) {
  if (result.gate === 'fail') return normalizeGateTarget(stage.gate?.onFailure ?? 'pause')
  if (result.gate === 'needsHuman') return normalizeGateTarget(stage.gate?.onNeedsHuman ?? 'pause')
  if (result.gate === 'blocked') {
    return {
      status: 'blocked',
      stageId: stage.id,
      reason: result.reason ?? result.output?.reason ?? `Stage ${stage.id} returned blocked`,
    }
  }
  if (result.gate === 'complete') return 'complete'
  if (result.gate === 'pause') return 'pause'

  return normalizeGateTarget(stage.gate?.onPass)
}

function normalizeGateTarget(target) {
  if (target === 'complete' || target === 'pause') return target
  return { nextStageId: target }
}

function nextOrderedStageId(stages, currentIndex) {
  if (currentIndex === undefined) return undefined
  return stages[currentIndex + 1]?.id
}
