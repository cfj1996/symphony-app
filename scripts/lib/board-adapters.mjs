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
  const env = deps.env ?? process.env
  const token = config.apiKey ?? (config.env ? env[config.env] : env.LINEAR_API_KEY)
  const endpoint = config.endpoint ?? 'https://api.linear.app/graphql'
  const source = config.id ?? config.kind ?? 'linear'
  const activeStates = config.activeStates ?? []

  return {
    kind: 'linear',
    name: config.name ?? 'Linear',
    source,
    async listCandidateTasks() {
      const data = await linearRequest({
        endpoint,
        token,
        fetchImpl,
        query: LINEAR_ISSUES_QUERY,
        variables: {
          first: config.first ?? 25,
          filter: buildIssueFilter(activeStates),
        },
      })

      return (data.issues?.nodes ?? []).map((issue) => normalizeLinearIssue(issue, { source }))
    },
    async postTaskComment(issueId, body) {
      const data = await linearRequest({
        endpoint,
        token,
        fetchImpl,
        query: LINEAR_COMMENT_CREATE_MUTATION,
        variables: {
          input: { issueId, body },
        },
      })
      const result = data.commentCreate

      if (!result?.success) {
        throw new Error('Linear commentCreate did not report success')
      }

      return {
        success: true,
        commentId: result.comment?.id,
        url: result.comment?.url,
      }
    },
  }
}

async function linearRequest({ endpoint, token, fetchImpl, query, variables }) {
  if (!token) throw new Error('Linear adapter requires LINEAR_API_KEY')
  if (!fetchImpl) throw new Error('Linear adapter requires fetch')

  const response = await fetchImpl(endpoint, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ query, variables }),
  })

  const payload = await response.json()
  if (!response.ok) {
    throw new Error(`Linear request failed with HTTP ${response.status ?? 'unknown'}`)
  }
  if (payload.errors?.length) {
    throw new Error(`Linear GraphQL error: ${payload.errors.map((error) => error.message).join('; ')}`)
  }

  return payload.data ?? {}
}

function buildIssueFilter(activeStates) {
  return activeStates.length > 0 ? { state: { name: { in: activeStates } } } : {}
}

const LINEAR_ISSUES_QUERY = `
  query SymphonyCandidateIssues($first: Int!, $filter: IssueFilter) {
    issues(first: $first, filter: $filter) {
      nodes {
        id
        identifier
        title
        description
        url
        state { name }
        labels { nodes { name } }
        assignee { name }
        project { name }
      }
    }
  }
`

const LINEAR_COMMENT_CREATE_MUTATION = `
  mutation SymphonyCommentCreate($input: CommentCreateInput!) {
    commentCreate(input: $input) {
      success
      comment { id url }
    }
  }
`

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
