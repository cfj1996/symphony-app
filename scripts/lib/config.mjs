import path from 'node:path'

export const DEFAULT_ACTIVE_STATES = ['Todo', 'In Progress']
export const DEFAULT_TERMINAL_STATES = ['Done', 'Closed', 'Cancelled', 'Canceled']

export function resolveFrom(root, targetPath) {
  if (!targetPath) {
    return path.resolve(root)
  }

  return path.isAbsolute(targetPath) ? path.normalize(targetPath) : path.resolve(root, targetPath)
}

export function resolveBoardRuntime(boards = [], { env = process.env } = {}) {
  return boards.map((board) => ({
    ...board,
    enabled: board.enabled !== false,
    configured: board.env ? Boolean(env[board.env]) : true,
  }))
}

export function resolveWorkspaceConfig(workspace = {}, appRoot) {
  return {
    ...workspace,
    root: resolveFrom(appRoot, workspace.root ?? 'runs/workspaces'),
  }
}

export function resolveWorkflows(workflows = []) {
  return workflows.map((workflow) => ({
    ...workflow,
    activeStates: workflow.activeStates ?? DEFAULT_ACTIVE_STATES,
    terminalStates: workflow.terminalStates ?? DEFAULT_TERMINAL_STATES,
    stages: workflow.stages ?? [],
  }))
}

export function resolveAgents(agents = []) {
  return agents.map((agent) => ({
    ...agent,
    enabled: agent.enabled !== false,
  }))
}
