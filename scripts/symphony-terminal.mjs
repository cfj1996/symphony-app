#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import {
  resolveAgents,
  resolveBoardRuntime,
  resolveFrom,
  resolveWorkspaceConfig,
  resolveWorkflows,
} from './lib/config.mjs'
import { createBoardAdapter } from './lib/board-adapters.mjs'
import { loadRunLocks, pollOnce } from './lib/poller.mjs'
import { runProcess } from './lib/process-runner.mjs'
import { startBoardRun } from './lib/run-orchestrator.mjs'

const DEFAULT_PORT = 4000
const DEFAULT_CONFIG_FILE = 'symphony-app.config.json'

export function loadAppConfig(configPath, { fileSystem = fs } = {}) {
  const rawConfig = fileSystem.readFileSync(configPath, 'utf8')
  return JSON.parse(rawConfig)
}

export function resolveConfigPaths(config, appRoot) {
  const root = path.resolve(appRoot)

  return {
    ...config,
    globalKnowledge: (config.globalKnowledge ?? []).map((knowledgePath) => resolveFrom(root, knowledgePath)),
    projects: (config.projects ?? []).map((project) => {
      const projectPath = resolveFrom(root, project.path)

      return {
        ...project,
        path: projectPath,
        knowledge: (project.knowledge ?? []).map((knowledgePath) => resolveFrom(projectPath, knowledgePath)),
      }
    }),
  }
}

export function collectAppStatus({
  appRoot,
  config,
  env = process.env,
  fileSystem = fs,
  symphonyRoot = path.resolve(appRoot, '..', 'symphony'),
  inventory,
} = {}) {
  const resolvedConfig = resolveConfigPaths(config, appRoot)
  const symphony = collectSymphonyStatus(symphonyRoot, { fileSystem })

  return {
    appRoot: path.resolve(appRoot),
    symphony,
    inventory: inventory ?? collectSymphonyInventory(symphonyRoot, { fileSystem }),
    platforms: (resolvedConfig.platforms ?? []).map((platform) => ({
      ...platform,
      enabled: platform.enabled !== false,
      configured: platform.env ? Boolean(env[platform.env]) : true,
    })),
    boards: resolveBoardRuntime(resolvedConfig.boards ?? [], { env }),
    workspace: resolveWorkspaceConfig(resolvedConfig.workspace, appRoot),
    workflows: resolveWorkflows(resolvedConfig.workflows ?? []),
    agents: resolveAgents(resolvedConfig.agents ?? []),
    globalKnowledge: resolvedConfig.globalKnowledge.map((knowledgePath) => checkPath('Knowledge', knowledgePath, fileSystem)),
    projects: resolvedConfig.projects.map((project) => ({
      ...project,
      enabled: project.enabled !== false,
      available: fileSystem.existsSync(project.path),
      knowledge: project.knowledge.map((knowledgePath) => checkPath('Knowledge', knowledgePath, fileSystem)),
    })),
  }
}

export function collectSymphonyInventory(symfonyRoot, { fileSystem = fs } = {}) {
  const root = path.resolve(symfonyRoot)
  const files = listFiles(root, fileSystem)
  const sourceFiles = files.filter((file) => file.startsWith(path.join(root, 'elixir', 'lib')) && file.endsWith('.ex'))
  const testFiles = files.filter((file) => file.startsWith(path.join(root, 'elixir', 'test')) && file.endsWith('.exs'))
  const webFiles = sourceFiles.filter((file) => file.includes(`${path.sep}symphony_elixir_web${path.sep}`))

  return {
    totalFiles: files.length,
    sourceModules: sourceFiles.length,
    testFiles: testFiles.length,
    webModules: webFiles.length,
    entryPoints: [
      inventoryEntry('Task orchestration', root, 'elixir/lib/symphony_elixir/orchestrator.ex', fileSystem),
      inventoryEntry('Agent execution', root, 'elixir/lib/symphony_elixir/agent_runner.ex', fileSystem),
      inventoryEntry('Prompt/context building', root, 'elixir/lib/symphony_elixir/prompt_builder.ex', fileSystem),
      inventoryEntry('Linear tracker adapter', root, 'elixir/lib/symphony_elixir/linear/adapter.ex', fileSystem),
      inventoryEntry('Dashboard route layer', root, 'elixir/lib/symphony_elixir_web/router.ex', fileSystem),
      inventoryEntry('Live dashboard UI', root, 'elixir/lib/symphony_elixir_web/live/dashboard_live.ex', fileSystem),
    ],
  }
}

export function collectSymphonyStatus(symfonyRoot, { fileSystem = fs } = {}) {
  const root = path.resolve(symfonyRoot)
  const checks = [
    checkPath('Repository', path.join(root, 'README.md'), fileSystem),
    checkPath('Workflow', path.join(root, 'elixir', 'WORKFLOW.md'), fileSystem),
    checkPath('Elixir project', path.join(root, 'elixir', 'mix.exs'), fileSystem),
    checkPath('CLI binary', path.join(root, 'elixir', 'bin', 'symphony'), fileSystem),
  ]
  const readyToRun = checks.every((check) => check.ok)

  return {
    root,
    checks,
    readyToRun,
    nextSteps: readyToRun
      ? ['Run npm run symphony:run to start the local Symphony dashboard.']
      : [
          'Run npm run symphony:build to install Elixir dependencies and build the CLI binary.',
          'Then run npm run symphony:run to start the local Symphony dashboard.',
        ],
  }
}

export function buildLaunchCommand(symfonyRoot, port = DEFAULT_PORT) {
  const elixirDir = path.join(path.resolve(symfonyRoot), 'elixir')

  return [
    `cd ${elixirDir}`,
    '&& ./bin/symphony',
    '--i-understand-that-this-will-be-running-without-the-usual-guardrails',
    `--port ${port}`,
    './WORKFLOW.md',
  ].join(' ')
}

export function formatStatusPanel(status, { port = DEFAULT_PORT } = {}) {
  if (status.symphony) {
    return formatAppStatusPanel(status, { port })
  }

  const lines = [
    'Symphony Terminal App',
    '',
    `Project:   ${status.root}`,
    `Dashboard: http://127.0.0.1:${port}`,
    '',
    'Status',
    ...status.checks.map((check) => `  ${check.label.padEnd(14)} ${check.ok ? 'OK' : 'MISSING'}  ${check.path}`),
    '',
    status.readyToRun ? 'Ready' : 'Setup needed',
    '',
    'Commands',
    '  npm run symphony        Show this terminal panel',
    '  npm run symphony:build  Install/build the Symphony Elixir CLI',
    '  npm run symphony:run    Start Symphony with the local dashboard',
    '',
    'Launch command',
    `  ${buildLaunchCommand(status.root, port)}`,
    '',
    'Next',
    ...status.nextSteps.map((step) => `  - ${step}`),
  ]

  return boxed(lines)
}

function formatAppStatusPanel(status, { port = DEFAULT_PORT } = {}) {
  const lines = [
    'Symphony App',
    '',
    `App:       ${status.appRoot}`,
    `Runtime:   ${status.symphony.root}`,
    `Dashboard: http://127.0.0.1:${port}`,
    '',
    'Platforms',
    ...formatPlatforms(status.platforms),
    '',
    'Boards',
    ...formatBoards(status.boards),
    '',
    'Workspace',
    ...formatWorkspace(status.workspace),
    '',
    'Workflows',
    ...formatWorkflows(status.workflows),
    '',
    'Agents',
    ...formatAgents(status.agents),
    '',
    'Projects',
    ...formatProjects(status.projects),
    '',
    'Global Knowledge',
    ...formatKnowledge(status.globalKnowledge),
    '',
    'Reference Project Inventory',
    ...formatInventory(status.inventory),
    '',
    'Symphony Runtime',
    ...status.symphony.checks.map((check) => `  ${check.label.padEnd(14)} ${check.ok ? 'OK' : 'MISSING'}  ${check.path}`),
    '',
    'Task Flow',
    '  1. Pull a task from the configured board.',
    '  2. Select one or more related projects.',
    '  3. Load company knowledge plus selected project knowledge.',
    '  4. Create isolated workspaces and run the Symphony agent workflow.',
    '  5. Report implementation evidence back to the collaboration platform.',
    '',
    'Commands',
    '  npm run symphony        Show this terminal control console',
    '  npm run symphony -- --poll-once  Pull board tasks and start matching workflows',
    '  npm run symphony:build  Install/build the Symphony Elixir CLI',
    '  npm run symphony:run    Start Symphony with the local dashboard',
    '',
    status.symphony.readyToRun ? 'Ready' : 'Setup needed',
    ...status.symphony.nextSteps.map((step) => `  - ${step}`),
  ]

  return boxed(lines)
}

function checkPath(label, targetPath, fileSystem) {
  return {
    label,
    ok: fileSystem.existsSync(targetPath),
    path: targetPath,
  }
}

function boxed(lines) {
  const width = Math.max(...lines.map((line) => line.length), 1)
  const border = `+${'-'.repeat(width + 2)}+`
  const body = lines.map((line) => `| ${line.padEnd(width)} |`)

  return [border, ...body, border].join('\n')
}

export function parseArgs(argv) {
  const portIndex = argv.indexOf('--port')
  const rootIndex = argv.indexOf('--root')
  const configIndex = argv.indexOf('--config')
  const pollOnceEnabled = argv.includes('--poll-once')

  return {
    port: portIndex >= 0 && argv[portIndex + 1] ? Number(argv[portIndex + 1]) : DEFAULT_PORT,
    root: rootIndex >= 0 && argv[rootIndex + 1] ? argv[rootIndex + 1] : path.resolve('..', 'symphony'),
    config:
      configIndex >= 0 && argv[configIndex + 1]
        ? path.resolve(argv[configIndex + 1])
        : path.resolve(DEFAULT_CONFIG_FILE),
    pollOnceEnabled,
  }
}

export function formatPollOnceNotice() {
  return 'Poll-once will pull candidate board tasks and start matching agent workflows.'
}

export async function runTerminalCommand(
  args,
  {
    loadConfig = loadAppConfig,
    collectStatus = collectAppStatus,
    formatPanel = formatStatusPanel,
    pollOnceCommand = runPollOnceCommand,
    env = process.env,
    fetchImpl = globalThis.fetch,
    runCommand = runProcess,
    fileSystem = fs,
    print = console.log,
  } = {},
) {
  const appRoot = path.dirname(args.config)
  const config = loadConfig(args.config, { fileSystem })

  if (args.pollOnceEnabled) {
    const result = await pollOnceCommand({
      appRoot,
      config,
      env,
      fetchImpl,
      runCommand,
      fileSystem,
    })
    print(formatPollOnceResult(result))
    return result
  }

  const status = collectStatus({
    appRoot,
    config,
    symphonyRoot: args.root,
    env,
    fileSystem,
  })

  print(formatPanel(status, { port: args.port }))
}

export async function runPollOnceCommand({
  appRoot,
  config,
  env = process.env,
  fetchImpl = globalThis.fetch,
  runCommand = runProcess,
  fileSystem = fs,
} = {}) {
  const resolvedConfig = resolveConfigPaths(config, appRoot)
  const workflows = resolveWorkflows(resolvedConfig.workflows ?? [])
  const workflow = workflows[0]
  if (!workflow) {
    throw new Error('No workflow configured for --poll-once')
  }

  const board = (resolvedConfig.boards ?? []).find((candidate) => candidate.id === workflow.board) ?? resolvedConfig.boards?.[0]
  if (!board) {
    throw new Error(`No board configured for workflow ${workflow.id ?? workflow.name}`)
  }

  const boardAdapter = createBoardAdapter(
    { ...board, activeStates: workflow.activeStates },
    { env, fetchImpl },
  )
  const runsRoot = resolveFrom(appRoot, resolvedConfig.runs?.root ?? 'runs')

  return pollOnce({
    boardAdapter,
    locks: loadRunLocks({ runsRoot, fileSystem }),
    startRun: async (task) => {
      const result = await startBoardRun({
        appRoot,
        config: resolvedConfig,
        task,
        workflow,
        runCommand,
        fileSystem,
      })
      return result
    },
  })
}

export function formatPollOnceResult(result) {
  return [
    'Poll-once complete',
    `  scanned: ${result.scanned}`,
    `  started: ${result.started}`,
    ...(result.commentsFailed ? [`  comments failed: ${result.commentsFailed}`] : []),
  ].join('\n')
}

async function main() {
  await runTerminalCommand(parseArgs(process.argv.slice(2)))
}

function formatPlatforms(platforms) {
  if (platforms.length === 0) {
    return ['  No platforms configured']
  }

  return platforms.map((platform) => {
    const state = platform.enabled ? (platform.configured ? 'READY' : 'NEEDS ENV') : 'DISABLED'
    const envLabel = platform.env ? ` env:${platform.env}` : ''
    return `  ${platform.name.padEnd(18)} ${state.padEnd(9)} ${platform.kind}${envLabel}`
  })
}

function formatBoards(boards) {
  if (boards.length === 0) {
    return ['  No boards configured']
  }

  return boards.map((board) => {
    const state = board.enabled ? (board.configured ? 'READY' : 'NEEDS ENV') : 'DISABLED'
    const envLabel = board.env ? ` env:${board.env}` : ''
    const label = board.name ?? board.id
    const idLabel = board.id ? ` id:${board.id}` : ''
    return `  ${label.padEnd(18)} ${state.padEnd(9)} ${board.kind}${idLabel}${envLabel}`
  })
}

function formatWorkspace(workspace) {
  if (!workspace) {
    return ['  No workspace configured']
  }

  const details = [
    workspace.retention ? `retention:${workspace.retention}` : undefined,
    workspace.bootstrapTimeoutMs ? `bootstrap:${workspace.bootstrapTimeoutMs}ms` : undefined,
    workspace.cleanup ? `cleanup:${workspace.cleanup}` : undefined,
  ].filter(Boolean)

  return [`  root: ${workspace.root}${details.length > 0 ? ` ${details.join(' ')}` : ''}`]
}

function formatWorkflows(workflows) {
  if (workflows.length === 0) {
    return ['  No workflows configured']
  }

  return workflows.flatMap((workflow) => {
    const stageLines =
      workflow.stages.length > 0
        ? ['    stages:', ...workflow.stages.map((stage) => `      ${formatWorkflowStage(stage)}`)]
        : ['    stages: none']

    return [
      `  ${(workflow.id ?? workflow.name).padEnd(24)} board:${workflow.board ?? 'any'}`,
      ...(workflow.name && workflow.name !== workflow.id ? [`    name: ${workflow.name}`] : []),
      `    active: ${workflow.activeStates.join(', ')}`,
      `    terminal: ${workflow.terminalStates.join(', ')}`,
      ...stageLines,
    ]
  })
}

function formatWorkflowStage(stage) {
  if (typeof stage === 'string') {
    return stage
  }

  const label = stage.id ?? stage.name
  const nameLabel = stage.name && stage.name !== label ? `: ${stage.name}` : ''
  const agentLabel = stage.agent ? ` -> ${stage.agent}` : ''
  const details = [
    stage.type,
    stage.inputFrom ? `input:${formatStageInput(stage.inputFrom)}` : undefined,
    stage.gate ? `gate:${formatStageGate(stage.gate)}` : undefined,
  ].filter(Boolean)

  return `${label}${nameLabel}${agentLabel}${details.length > 0 ? ` (${details.join('; ')})` : ''}`
}

function formatStageInput(inputFrom) {
  return Array.isArray(inputFrom) ? inputFrom.join(',') : inputFrom
}

function formatStageGate(gate) {
  if (typeof gate === 'string') {
    return gate
  }

  return [
    gate.onPass ? `pass->${gate.onPass}` : undefined,
    gate.onFailure ? `fail->${gate.onFailure}` : undefined,
    gate.onNeedsHuman ? `human->${gate.onNeedsHuman}` : undefined,
  ]
    .filter(Boolean)
    .join(' ')
}

function formatAgents(agents) {
  if (agents.length === 0) {
    return ['  No agents configured']
  }

  return agents.map((agent) => {
    const state = agent.enabled ? 'READY' : 'DISABLED'
    const label = agent.id ?? agent.name
    const kind = agent.kind ?? agent.role ?? 'agent'
    const command = agent.command ? ` command:${agent.command}` : ''
    const timeout = agent.timeoutMs ? ` timeout:${agent.timeoutMs}ms` : ''
    return `  ${label.padEnd(18)} ${state.padEnd(8)} ${kind}${command}${timeout}`
  })
}

function formatProjects(projects) {
  if (projects.length === 0) {
    return ['  No projects configured']
  }

  return projects.flatMap((project) => {
    const state = project.enabled ? (project.available ? 'READY' : 'MISSING') : 'DISABLED'
    const taskTypes = (project.taskTypes ?? []).join(', ') || 'all'

    return [
      `  ${project.name.padEnd(24)} ${state.padEnd(8)} ${project.path}`,
      `    tasks: ${taskTypes}`,
      ...project.knowledge.map((knowledge) => `    knowledge: ${knowledge.ok ? 'OK' : 'MISSING'} ${knowledge.path}`),
    ]
  })
}

function formatKnowledge(knowledgeItems) {
  if (knowledgeItems.length === 0) {
    return ['  No global knowledge configured']
  }

  return knowledgeItems.map((knowledge) => `  ${knowledge.ok ? 'OK' : 'MISSING'} ${knowledge.path}`)
}

function formatInventory(inventory) {
  if (!inventory) {
    return ['  Inventory unavailable']
  }

  return [
    `  files: ${inventory.totalFiles}; source modules: ${inventory.sourceModules}; test files: ${inventory.testFiles}; web modules: ${inventory.webModules}`,
    ...inventory.entryPoints.map((entry) => `  ${entry.label.padEnd(24)} ${entry.ok ? 'OK' : 'MISSING'}  ${entry.path}`),
  ]
}

function inventoryEntry(label, root, relativePath, fileSystem) {
  const targetPath = path.join(root, ...relativePath.split('/'))

  return {
    label,
    path: targetPath,
    ok: fileSystem.existsSync(targetPath),
  }
}

function listFiles(root, fileSystem) {
  if (typeof fileSystem.readdirSync !== 'function' || typeof fileSystem.statSync !== 'function') {
    return []
  }

  const files = []
  const ignoredDirectories = new Set(['.git', '_build', 'deps'])

  function visit(directory) {
    let entries

    try {
      entries = fileSystem.readdirSync(directory)
    } catch {
      return
    }

    for (const entry of entries) {
      const entryPath = path.join(directory, entry)
      let stats

      try {
        stats = fileSystem.statSync(entryPath)
      } catch {
        continue
      }

      if (stats.isDirectory()) {
        if (!ignoredDirectories.has(entry)) {
          visit(entryPath)
        }
      } else if (stats.isFile()) {
        files.push(entryPath)
      }
    }
  }

  visit(root)
  return files
}

const currentFile = fileURLToPath(import.meta.url)

if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
