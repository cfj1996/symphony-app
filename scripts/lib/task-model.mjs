export function createTask({
  id,
  source,
  identifier,
  title,
  description = '',
  status = '',
  labels = [],
  assignee = '',
  url = '',
  projectHints = [],
  raw = {},
}) {
  return {
    id,
    source,
    identifier,
    title,
    description,
    status,
    labels,
    assignee,
    url,
    projectHints,
    raw,
  }
}
