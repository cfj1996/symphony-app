#!/usr/bin/env node

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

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
} = {}) {
  const resolvedConfig = resolveConfigPaths(config, appRoot)
  const symphony = collectSymphonyStatus(symphonyRoot, { fileSystem })

  return {
    appRoot: path.resolve(appRoot),
    symphony,
    platforms: (resolvedConfig.platforms ?? []).map((platform) => ({
      ...platform,
      enabled: platform.enabled !== false,
      configured: platform.env ? Boolean(env[platform.env]) : true,
    })),
    globalKnowledge: resolvedConfig.globalKnowledge.map((knowledgePath) => checkPath('Knowledge', knowledgePath, fileSystem)),
    projects: resolvedConfig.projects.map((project) => ({
      ...project,
      enabled: project.enabled !== false,
      available: fileSystem.existsSync(project.path),
      knowledge: project.knowledge.map((knowledgePath) => checkPath('Knowledge', knowledgePath, fileSystem)),
    })),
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
    'Projects',
    ...formatProjects(status.projects),
    '',
    'Global Knowledge',
    ...formatKnowledge(status.globalKnowledge),
    '',
    'Symphony Runtime',
    ...status.symphony.checks.map((check) => `  ${check.label.padEnd(14)} ${check.ok ? 'OK' : 'MISSING'}  ${check.path}`),
    '',
    'Task Flow',
    '  1. Pull or enter a task from the configured platform.',
    '  2. Select one or more related projects.',
    '  3. Load company knowledge plus selected project knowledge.',
    '  4. Create isolated workspaces and run the Symphony agent workflow.',
    '  5. Report implementation evidence back to the collaboration platform.',
    '',
    'Commands',
    '  npm run symphony        Show this terminal control console',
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

function parseArgs(argv) {
  const portIndex = argv.indexOf('--port')
  const rootIndex = argv.indexOf('--root')
  const configIndex = argv.indexOf('--config')

  return {
    port: portIndex >= 0 && argv[portIndex + 1] ? Number(argv[portIndex + 1]) : DEFAULT_PORT,
    root: rootIndex >= 0 && argv[rootIndex + 1] ? argv[rootIndex + 1] : path.resolve('..', 'symphony'),
    config:
      configIndex >= 0 && argv[configIndex + 1]
        ? path.resolve(argv[configIndex + 1])
        : path.resolve(DEFAULT_CONFIG_FILE),
  }
}

function main() {
  const args = parseArgs(process.argv.slice(2))
  const appRoot = path.dirname(args.config)
  const config = loadAppConfig(args.config)
  const status = collectAppStatus({
    appRoot,
    config,
    symphonyRoot: args.root,
  })

  console.log(formatStatusPanel(status, { port: args.port }))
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

function resolveFrom(root, targetPath) {
  if (!targetPath) {
    return root
  }

  return path.isAbsolute(targetPath) ? path.normalize(targetPath) : path.resolve(root, targetPath)
}

const currentFile = fileURLToPath(import.meta.url)

if (process.argv[1] && path.resolve(process.argv[1]) === currentFile) {
  main()
}
