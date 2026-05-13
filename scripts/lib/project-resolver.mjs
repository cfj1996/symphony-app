export function resolveProjectsForTask(task, projects = []) {
  return projects.filter((project) => matchesProject(task, project))
}

export function matchesProject(task = {}, project = {}) {
  if (project.enabled === false) {
    return false
  }

  const mappings = project.boardMappings ?? {}
  const labelRules = mappings.labels ?? []
  const hintRules = mappings.projectHints ?? []
  const taskLabels = new Set(task.labels ?? [])
  const taskHints = new Set(task.projectHints ?? [])

  return (
    labelRules.some((label) => taskLabels.has(label)) ||
    hintRules.some((hint) => taskHints.has(hint)) ||
    taskHints.has(project.name)
  )
}
