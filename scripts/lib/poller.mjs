export async function pollOnce({ boardAdapter, locks = new Set(), startRun }) {
  const tasks = await boardAdapter.listCandidateTasks()
  let started = 0

  for (const task of tasks) {
    const key = `${task.source}:${task.identifier}`
    if (locks.has(key)) continue

    locks.add(key)
    const run = await startRun(task)
    started += 1

    if (boardAdapter.postTaskComment) {
      await boardAdapter.postTaskComment(task.id, `Started symphony-app run ${run.runId}`)
    }
  }

  return { scanned: tasks.length, started }
}
