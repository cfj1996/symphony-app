import path from 'node:path'
import fs from 'node:fs'
import { createRuntimeAgentRegistry } from './agent-adapters.mjs'
import { resolveFrom, resolveWorkspaceConfig, resolveWorkflows } from './config.mjs'
import { writeKnowledgeCandidate } from './knowledge-candidates.mjs'
import { loadRunKnowledge } from './knowledge-loader.mjs'
import { resolveProjectsForTask } from './project-resolver.mjs'
import { appendJournal, createRun, updateRunMetadata, writeStageResult } from './run-store.mjs'
import { runWorkflow } from './workflow-engine.mjs'
import { createProjectWorkspace } from './workspace-manager.mjs'

export async function startBoardRun({
  appRoot,
  config,
  task,
  workflow,
  runCommand,
  fileSystem = fs,
  now = () => new Date(),
}) {
  const workflows = resolveWorkflows(config.workflows ?? [])
  const selectedWorkflow = workflow ?? workflows.find((candidate) => candidate.board === task.source) ?? workflows[0]
  if (!selectedWorkflow) {
    throw new Error('No workflow configured for board task')
  }

  const projects = resolveProjectsForTask(task, config.projects ?? [])
  if (projects.length === 0) {
    throw new Error(`No project mapping matched task ${task.identifier ?? task.id}`)
  }

  const runsRoot = resolveFrom(appRoot, config.runs?.root ?? 'runs')
  const workspace = resolveWorkspaceConfig(config.workspace, appRoot)
  const run = createRun({
    runsRoot,
    task,
    projectNames: projects.map((project) => project.name),
    workflowId: selectedWorkflow.id ?? selectedWorkflow.name,
    now,
    fileSystem,
  })

  updateRunMetadata(run, { status: 'running' }, now)
  appendJournal(run, `Started task ${task.identifier ?? task.id}`, now)

  try {
    const knowledge = loadRunKnowledge({
      globalKnowledge: config.globalKnowledge ?? [],
      task,
      projects,
      fileSystem,
    })

    const workspaces = []
    for (const project of projects) {
      workspaces.push(
        await createProjectWorkspace({
          workspaceRoot: workspace.root,
          task,
          project,
          runCommand,
          fileSystem,
        }),
      )
    }

    const context = {
      task,
      projects,
      workspaces,
      knowledge,
      stageOutputs: {},
    }
    const agents = createRuntimeAgentRegistry({
      agentsConfig: config.agents ?? [],
      run,
      runCommand,
      fileSystem,
    })
    const workflowResult = await runWorkflow({
      workflow: selectedWorkflow,
      agents,
      context,
      onStageResult: async (stage, stageResult) => {
        context.stageOutputs[stage.id] = stageResult
        writeStageResult(run, stage.id, stageResult)
        appendJournal(run, `Stage ${stage.id} returned ${stageResult.gate ?? stageResult.status}`, now)
      },
    })

    updateRunMetadata(run, { status: workflowResult.status, workflowResult }, now)

    const knowledgeCandidate = writeKnowledgeCandidate({
      pendingRoot: resolveFrom(appRoot, config.knowledgeCandidates?.pendingRoot ?? path.join('knowledge', 'pending')),
      run,
      facts: [
        `Workflow ${selectedWorkflow.id ?? selectedWorkflow.name} finished with status ${workflowResult.status}.`,
        `Resolved projects: ${projects.map((project) => project.name).join(', ')}.`,
      ],
      validation: Object.keys(context.stageOutputs).map((stageId) => `Stage ${stageId} wrote a result file.`),
      fileSystem,
    })

    appendJournal(run, `Wrote pending knowledge candidate ${knowledgeCandidate.path}`, now)

    return {
      task,
      run,
      projects,
      workspaces,
      knowledge,
      workflowResult,
      knowledgeCandidate,
    }
  } catch (error) {
    updateRunMetadata(
      run,
      {
        status: 'failed',
        error: error instanceof Error ? error.message : String(error),
      },
      now,
    )
    appendJournal(run, `Run failed: ${error instanceof Error ? error.message : String(error)}`, now)
    throw error
  }
}
