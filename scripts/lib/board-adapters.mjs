import { createTask } from './task-model.mjs'

export function createBoardAdapter(config = {}, deps = {}) {
  if (config.kind === 'linear') return createLinearAdapter(config, deps)
  if (config.kind === 'tapd') return createDisabledAdapter('tapd', config.name ?? 'Tapd')
  if (config.kind === 'zentao') return createDisabledAdapter('zentao', config.name ?? 'ZenTao')

  return createDisabledAdapter(config.kind ?? 'unknown', config.name ?? 'Unknown')
}

export function createDisabledAdapter(kind, name) {
  return {
    kind,
    name,
    async listCandidateTasks() {
      return []
    },
    async postTaskComment() {
      return { skipped: true, reason: `${kind} adapter is disabled in the MVP` }
    },
  }
}

export function createLinearAdapter(config = {}, deps = {}) {
  const fetchImpl = Object.hasOwn(deps, 'fetchImpl') ? deps.fetchImpl : globalThis.fetch
  const source = config.id ?? config.kind ?? 'linear'

  return {
    kind: 'linear',
    name: config.name ?? 'Linear',
    source,
    async listCandidateTasks() {
      if (!fetchImpl) throw new Error('Linear adapter requires fetch')
      return []
    },
    async postTaskComment() {
      return { skipped: true, reason: 'linear comments are not implemented yet' }
    },
  }
}

export function normalizeLinearIssue(issue, { source = 'linear' } = {}) {
  const labels = issue.labels?.nodes?.map((label) => label.name).filter(Boolean) ?? []
  const projectHints = [issue.project?.name, ...labels].filter(Boolean)

  return createTask({
    id: issue.id,
    source,
    identifier: issue.identifier,
    title: issue.title,
    description: issue.description ?? '',
    status: issue.state?.name ?? '',
    labels,
    assignee: issue.assignee?.name ?? '',
    url: issue.url ?? '',
    projectHints,
    raw: issue,
  })
}
