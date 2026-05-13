import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import {
  buildLaunchCommand,
  collectAppStatus,
  collectSymphonyInventory,
  collectSymphonyStatus,
  formatPollOnceNotice,
  formatStatusPanel,
  parseArgs,
  resolveConfigPaths,
  runPollOnceCommand,
  runTerminalCommand,
} from './symphony-terminal.mjs'

const workspaceRoot = path.resolve('/workspace')
const appRoot = path.join(workspaceRoot, 'symphony-app')
const symphonyRoot = path.join(workspaceRoot, 'symphony')
const alphaRoot = path.join(workspaceRoot, 'alpha')
const meilanRoot = path.join(workspaceRoot, 'meilan')
const adminRoot = path.join(workspaceRoot, 'admin')

const existingFiles = new Set([
  path.join(symphonyRoot, 'README.md'),
  path.join(symphonyRoot, 'elixir', 'WORKFLOW.md'),
  path.join(symphonyRoot, 'elixir', 'mix.exs'),
  path.join(symphonyRoot, 'elixir', 'bin', 'symphony'),
])

const fileSystem = {
  existsSync(path) {
    return existingFiles.has(path)
  },
}

describe('collectSymphonyStatus', () => {
  it('detects a build-ready Symphony Elixir workspace', () => {
    const status = collectSymphonyStatus(symphonyRoot, { fileSystem })

    assert.deepEqual(status.checks, [
      { label: 'Repository', ok: true, path: path.join(symphonyRoot, 'README.md') },
      { label: 'Workflow', ok: true, path: path.join(symphonyRoot, 'elixir', 'WORKFLOW.md') },
      { label: 'Elixir project', ok: true, path: path.join(symphonyRoot, 'elixir', 'mix.exs') },
      { label: 'CLI binary', ok: true, path: path.join(symphonyRoot, 'elixir', 'bin', 'symphony') },
    ])
    assert.equal(status.readyToRun, true)
  })

  it('marks the app as not ready when the CLI binary is missing', () => {
    const missingBinaryFs = {
      existsSync(targetPath) {
        return targetPath !== path.join(symphonyRoot, 'elixir', 'bin', 'symphony') && existingFiles.has(targetPath)
      },
    }

    const status = collectSymphonyStatus(symphonyRoot, { fileSystem: missingBinaryFs })

    assert.equal(status.readyToRun, false)
    assert.match(status.nextSteps[0], /npm run symphony:build/)
  })
})

describe('buildLaunchCommand', () => {
  it('returns the guarded Symphony dashboard launch command', () => {
    assert.equal(
      buildLaunchCommand(symphonyRoot, 4000),
      `cd ${path.join(symphonyRoot, 'elixir')} && ./bin/symphony --i-understand-that-this-will-be-running-without-the-usual-guardrails --port 4000 ./WORKFLOW.md`,
    )
  })
})

describe('parseArgs', () => {
  it('detects the poll-once command surface without requiring live adapters', () => {
    assert.equal(parseArgs(['--poll-once']).pollOnceEnabled, true)
    assert.equal(formatPollOnceNotice(), 'Poll-once will pull candidate board tasks and start matching agent workflows.')
  })
})

describe('runTerminalCommand', () => {
  it('runs the poll-once command path with loaded config', async () => {
    const output = []

    await runTerminalCommand(
      {
        pollOnceEnabled: true,
        config: path.join(appRoot, 'symphony-app.config.json'),
        root: symphonyRoot,
        port: 4000,
      },
      {
        loadConfig() {
          return { boards: [], workflows: [] }
        },
        collectStatus() {
          throw new Error('status should not be collected for --poll-once')
        },
        async pollOnceCommand({ config }) {
          assert.deepEqual(config, { boards: [], workflows: [] })
          return { scanned: 2, started: 1 }
        },
        print(message) {
          output.push(message)
        },
      },
    )

    assert.deepEqual(output, ['Poll-once complete\n  scanned: 2\n  started: 1'])
  })
})

describe('runPollOnceCommand', () => {
  it('pulls a Linear task and starts a full run', async () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-poll-'))
    const projectRoot = path.join(tempRoot, 'alpha')
    fs.mkdirSync(projectRoot, { recursive: true })
    fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Alpha\n')
    fs.mkdirSync(path.join(tempRoot, 'knowledge'), { recursive: true })
    fs.writeFileSync(path.join(tempRoot, 'knowledge', 'company.md'), '# Company\n')
    const fetchBodies = []
    const commands = []

    const result = await runPollOnceCommand({
      appRoot: tempRoot,
      config: {
        boards: [{ id: 'linear', kind: 'linear', env: 'LINEAR_API_KEY' }],
        workspace: { root: 'runs/workspaces' },
        workflows: [
          {
            id: 'default-board-flow',
            board: 'linear',
            activeStates: ['Todo'],
            stages: [
              { id: 'plan', agent: 'gemini-planner', gate: { onPass: 'develop' } },
              { id: 'develop', agent: 'codex-local', gate: { onPass: 'review' } },
              { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete' } },
            ],
          },
        ],
        agents: [
          { id: 'gemini-planner', kind: 'simulated-planner' },
          { id: 'codex-local', kind: 'codex-cli', command: 'codex', args: ['exec', '-'] },
          { id: 'claude-reviewer', kind: 'simulated-reviewer' },
        ],
        globalKnowledge: ['knowledge/company.md'],
        projects: [
          {
            name: 'alpha',
            path: projectRoot,
            boardMappings: { labels: ['alpha'] },
            knowledge: ['README.md'],
          },
        ],
      },
      env: { LINEAR_API_KEY: 'token' },
      fetchImpl: async (_url, init) => {
        const body = JSON.parse(init.body)
        fetchBodies.push(body)
        if (body.query.includes('commentCreate')) {
          return {
            ok: true,
            async json() {
              return { data: { commentCreate: { success: true, comment: { id: 'comment-id' } } } }
            },
          }
        }

        return {
          ok: true,
          async json() {
            return {
              data: {
                issues: {
                  nodes: [
                    {
                      id: 'issue-id',
                      identifier: 'ENG-42',
                      title: 'Implement alpha',
                      description: 'Use board task',
                      state: { name: 'Todo' },
                      labels: { nodes: [{ name: 'alpha' }] },
                    },
                  ],
                },
              },
            }
          },
        }
      },
      runCommand: async (command, options) => {
        commands.push({ command, ...options })
        return { status: 0, stdout: 'ok', stderr: '' }
      },
    })

    assert.deepEqual(result, { scanned: 1, started: 1 })
    assert.deepEqual(fetchBodies[0].variables.filter, { state: { name: { in: ['Todo'] } } })
    assert.equal(fetchBodies[1].variables.input.issueId, 'issue-id')
    assert.match(fetchBodies[1].variables.input.body, /Symphony-app run linear-ENG-42 finished with status complete/)
    assert.match(fetchBodies[1].variables.input.body, /Pending knowledge candidate:/)
    assert.equal(commands[0].command, 'codex')
    assert.equal(fs.existsSync(path.join(tempRoot, 'runs', 'linear-ENG-42', 'run.json')), true)
    assert.equal(fs.existsSync(path.join(tempRoot, 'knowledge', 'pending', 'linear-ENG-42.md')), true)
  })
})

describe('formatStatusPanel', () => {
  it('renders terminal-facing status and commands', () => {
    const panel = formatStatusPanel(collectSymphonyStatus(symphonyRoot, { fileSystem }), {
      port: 4000,
    })

    assert.match(panel, /Symphony Terminal App/)
    assert.match(panel, /Dashboard: http:\/\/127\.0\.0\.1:4000/)
    assert.match(panel, /CLI binary\s+OK/)
    assert.match(panel, /npm run symphony:run/)
  })
})

describe('resolveConfigPaths', () => {
  it('resolves relative knowledge paths from the app root', () => {
    const config = {
      globalKnowledge: ['knowledge/company.md'],
      projects: [
        {
          name: 'alpha',
          path: alphaRoot,
          knowledge: ['docs/spec.md'],
        },
      ],
    }

    assert.deepEqual(resolveConfigPaths(config, appRoot), {
      globalKnowledge: [path.join(appRoot, 'knowledge', 'company.md')],
      projects: [
        {
          name: 'alpha',
          path: alphaRoot,
          knowledge: [path.join(alphaRoot, 'docs', 'spec.md')],
        },
      ],
    })
  })
})

describe('collectAppStatus', () => {
  it('reports platforms, related projects, and knowledge readiness', () => {
    const appFiles = new Set([
      path.join(symphonyRoot, 'README.md'),
      path.join(symphonyRoot, 'elixir', 'WORKFLOW.md'),
      path.join(symphonyRoot, 'elixir', 'mix.exs'),
      path.join(appRoot, 'knowledge', 'company.md'),
      path.join(appRoot, 'knowledge', 'engineering.md'),
      meilanRoot,
      path.join(meilanRoot, 'README.md'),
      path.join(meilanRoot, 'AGENTS.md'),
      adminRoot,
      path.join(adminRoot, 'README.md'),
    ])
    const appFileSystem = {
      existsSync(targetPath) {
        return appFiles.has(targetPath)
      },
    }

    const status = collectAppStatus({
      appRoot,
      config: {
        platforms: [
          { name: 'Linear', kind: 'linear', env: 'LINEAR_API_KEY', enabled: true },
          { name: 'GitHub', kind: 'github', env: 'GITHUB_TOKEN', enabled: false },
        ],
        globalKnowledge: ['knowledge/company.md', 'knowledge/engineering.md'],
        projects: [
          {
            name: 'meilan-oriental-page',
            path: meilanRoot,
            enabled: true,
            taskTypes: ['requirement', 'bug'],
            knowledge: ['README.md', 'AGENTS.md'],
          },
          {
            name: 'admin-modules',
            path: adminRoot,
            enabled: true,
            taskTypes: ['bug'],
            knowledge: ['README.md', 'docs/contracts.md'],
          },
        ],
      },
      env: { LINEAR_API_KEY: 'token' },
      fileSystem: appFileSystem,
      symphonyRoot,
    })

    assert.equal(status.platforms[0].configured, true)
    assert.equal(status.platforms[1].configured, false)
    assert.equal(status.projects[0].available, true)
    assert.equal(status.projects[1].knowledge[1].ok, false)
    assert.equal(status.globalKnowledge.every((item) => item.ok), true)
  })

  it('resolves boards, workspace, workflows, and agents for board-driven runtime status', () => {
    const status = collectAppStatus({
      appRoot,
      config: {
        boards: [
          { id: 'linear', name: 'Linear', kind: 'linear', env: 'LINEAR_API_KEY' },
          { id: 'tapd', name: 'Tapd', kind: 'tapd', enabled: false, env: 'TAPD_ACCESS_TOKEN' },
        ],
        workspace: {
          root: 'runs/workspaces',
          retention: 'keep',
          bootstrapTimeoutMs: 600000,
        },
        workflows: [
          {
            id: 'default-board-flow',
            name: 'default-board-flow',
            board: 'linear',
            activeStates: ['Ready'],
            terminalStates: ['Shipped'],
            stages: [
              {
                id: 'plan',
                name: 'Plan',
                agent: 'gemini-planner',
                type: 'plan',
                gate: { onPass: 'develop', onFailure: 'pause', onNeedsHuman: 'pause' },
              },
              {
                id: 'develop',
                name: 'Develop',
                agent: 'codex-local',
                type: 'execute',
                inputFrom: ['plan'],
                gate: { onPass: 'review', onFailure: 'develop', onNeedsHuman: 'pause' },
              },
            ],
          },
          {
            id: 'empty-flow',
            name: 'empty-flow',
            board: 'tapd',
          },
        ],
        agents: [
          { id: 'gemini-planner', kind: 'simulated-planner' },
          { id: 'codex-local', kind: 'codex-cli', command: 'codex', timeoutMs: 3600000 },
          { id: 'claude-reviewer', kind: 'simulated-reviewer', enabled: false },
        ],
        platforms: [],
        globalKnowledge: [],
        projects: [],
      },
      env: { LINEAR_API_KEY: 'token' },
      fileSystem,
      symphonyRoot,
    })

    assert.deepEqual(status.boards, [
      {
        id: 'linear',
        name: 'Linear',
        kind: 'linear',
        env: 'LINEAR_API_KEY',
        enabled: true,
        configured: true,
      },
      {
        id: 'tapd',
        name: 'Tapd',
        kind: 'tapd',
        enabled: false,
        env: 'TAPD_ACCESS_TOKEN',
        configured: false,
      },
    ])
    assert.deepEqual(status.workspace, {
      root: path.join(appRoot, 'runs', 'workspaces'),
      retention: 'keep',
      bootstrapTimeoutMs: 600000,
    })
    assert.deepEqual(status.workflows, [
      {
        id: 'default-board-flow',
        name: 'default-board-flow',
        board: 'linear',
        activeStates: ['Ready'],
        terminalStates: ['Shipped'],
        stages: [
          {
            id: 'plan',
            name: 'Plan',
            agent: 'gemini-planner',
            type: 'plan',
            gate: { onPass: 'develop', onFailure: 'pause', onNeedsHuman: 'pause' },
          },
          {
            id: 'develop',
            name: 'Develop',
            agent: 'codex-local',
            type: 'execute',
            inputFrom: ['plan'],
            gate: { onPass: 'review', onFailure: 'develop', onNeedsHuman: 'pause' },
          },
        ],
      },
      {
        id: 'empty-flow',
        name: 'empty-flow',
        board: 'tapd',
        activeStates: ['Todo', 'In Progress'],
        terminalStates: ['Done', 'Closed', 'Cancelled', 'Canceled'],
        stages: [],
      },
    ])
    assert.deepEqual(status.agents, [
      { id: 'gemini-planner', kind: 'simulated-planner', enabled: true },
      { id: 'codex-local', kind: 'codex-cli', command: 'codex', timeoutMs: 3600000, enabled: true },
      { id: 'claude-reviewer', kind: 'simulated-reviewer', enabled: false },
    ])
  })

  it('keeps fallback labels for legacy workflow and agent config shapes', () => {
    const status = collectAppStatus({
      appRoot,
      config: {
        boards: [{ name: 'Legacy Board', kind: 'manual' }],
        workspace: { root: 'runs/workspaces', cleanup: 'keep' },
        workflows: [{ name: 'legacy-flow', board: 'manual', stages: [{ name: 'legacy-stage', agent: 'legacy-agent' }] }],
        agents: [{ name: 'legacy-agent', role: 'implementer' }],
        platforms: [],
        globalKnowledge: [],
        projects: [],
      },
      fileSystem,
      symphonyRoot,
      inventory: {
        totalFiles: 0,
        sourceModules: 0,
        testFiles: 0,
        webModules: 0,
        entryPoints: [],
      },
    })

    const panel = formatStatusPanel(status, { port: 4000 })

    assert.match(panel, /Legacy Board\s+READY/)
    assert.match(panel, /legacy-flow/)
    assert.match(panel, /legacy-stage -> legacy-agent/)
    assert.match(panel, /legacy-agent\s+READY\s+implementer/)
    assert.match(panel, /cleanup:keep/)
  })

  it('renders the company control-console shape in the terminal panel', () => {
    const status = collectAppStatus({
      appRoot,
      config: {
        platforms: [{ name: 'Manual Intake', kind: 'manual', enabled: true }],
        globalKnowledge: ['knowledge/company.md'],
        projects: [
          {
            name: 'meilan-oriental-page',
            path: meilanRoot,
            enabled: true,
            taskTypes: ['requirement', 'bug'],
            knowledge: ['README.md'],
          },
        ],
      },
      fileSystem,
      symphonyRoot,
    })

    const panel = formatStatusPanel(status, { port: 4000 })

    assert.match(panel, /Platforms/)
    assert.match(panel, /Manual Intake/)
    assert.match(panel, /Projects/)
    assert.match(panel, /meilan-oriental-page/)
    assert.match(panel, /Global Knowledge/)
    assert.match(panel, /Task Flow/)
  })

  it('renders boards, workspace, workflows, and agents in the app status panel', () => {
    const status = collectAppStatus({
      appRoot,
      config: {
        boards: [{ id: 'linear', name: 'Linear', kind: 'linear', env: 'LINEAR_API_KEY' }],
        workspace: { root: 'runs/workspaces', retention: 'keep', bootstrapTimeoutMs: 600000 },
        workflows: [
          {
            id: 'default-board-flow',
            name: 'default-board-flow',
            board: 'linear',
            stages: [
              {
                id: 'plan',
                name: 'Plan',
                agent: 'gemini-planner',
                type: 'plan',
                gate: { onPass: 'develop', onFailure: 'pause', onNeedsHuman: 'pause' },
              },
              {
                id: 'develop',
                name: 'Develop',
                agent: 'codex-local',
                type: 'execute',
                inputFrom: ['plan'],
                gate: { onPass: 'review', onFailure: 'develop', onNeedsHuman: 'pause' },
              },
              {
                id: 'review',
                name: 'Review',
                agent: 'claude-reviewer',
                type: 'review',
                inputFrom: ['develop'],
                gate: { onPass: 'complete', onFailure: 'develop', onNeedsHuman: 'pause' },
              },
            ],
          },
        ],
        agents: [{ id: 'codex-local', kind: 'codex-cli', command: 'codex', timeoutMs: 3600000 }],
        platforms: [],
        globalKnowledge: [],
        projects: [],
      },
      env: { LINEAR_API_KEY: 'token' },
      fileSystem,
      symphonyRoot,
      inventory: {
        totalFiles: 0,
        sourceModules: 0,
        testFiles: 0,
        webModules: 0,
        entryPoints: [],
      },
    })

    const panel = formatStatusPanel(status, { port: 4000 })

    assert.match(panel, /Boards/)
    assert.match(panel, /Linear\s+READY/)
    assert.match(panel, /Workspace/)
    assert.match(panel, new RegExp(escapeRegExp(path.join(appRoot, 'runs', 'workspaces'))))
    assert.match(panel, /retention:keep/)
    assert.match(panel, /bootstrap:600000ms/)
    assert.match(panel, /Workflows/)
    assert.match(panel, /default-board-flow/)
    assert.match(panel, /plan: Plan -> gemini-planner \(plan; gate:pass->develop fail->pause human->pause\)/)
    assert.match(panel, /develop: Develop -> codex-local \(execute; input:plan; gate:pass->review fail->develop human->pause\)/)
    assert.match(panel, /review: Review -> claude-reviewer \(review; input:develop; gate:pass->complete fail->develop human->pause\)/)
    assert.match(panel, /Agents/)
    assert.match(panel, /codex-local\s+READY\s+codex-cli command:codex timeout:3600000ms/)
  })
})

describe('collectSymphonyInventory', () => {
  it('counts source modules, web modules, tests, and secondary-development entry points', () => {
    const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-inventory-'))

    writeFixture(tempRoot, 'README.md')
    writeFixture(tempRoot, 'SPEC.md')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir/orchestrator.ex')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir/agent_runner.ex')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir/prompt_builder.ex')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir/linear/adapter.ex')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir_web/router.ex')
    writeFixture(tempRoot, 'elixir/lib/symphony_elixir_web/live/dashboard_live.ex')
    writeFixture(tempRoot, 'elixir/test/symphony_elixir/orchestrator_status_test.exs')
    writeFixture(tempRoot, 'elixir/test/symphony_elixir/status_dashboard_snapshot_test.exs')

    const inventory = collectSymphonyInventory(tempRoot)

    assert.equal(inventory.totalFiles, 10)
    assert.equal(inventory.sourceModules, 6)
    assert.equal(inventory.testFiles, 2)
    assert.equal(inventory.webModules, 2)
    assert.deepEqual(inventory.entryPoints.map((entry) => entry.label), [
      'Task orchestration',
      'Agent execution',
      'Prompt/context building',
      'Linear tracker adapter',
      'Dashboard route layer',
      'Live dashboard UI',
    ])
  })

  it('renders the reference project inventory in the terminal panel', () => {
    const status = collectAppStatus({
      appRoot,
      config: {
        platforms: [{ name: 'Manual Intake', kind: 'manual', enabled: true }],
        globalKnowledge: [],
        projects: [],
      },
      fileSystem,
      symphonyRoot,
      inventory: {
        totalFiles: 47,
        sourceModules: 37,
        testFiles: 33,
        webModules: 9,
        entryPoints: [
          {
            label: 'Task orchestration',
            path: path.join(symphonyRoot, 'elixir', 'lib', 'symphony_elixir', 'orchestrator.ex'),
            ok: true,
          },
        ],
      },
    })

    const panel = formatStatusPanel(status, { port: 4000 })

    assert.match(panel, /Reference Project Inventory/)
    assert.match(panel, /source modules: 37/)
    assert.match(panel, /test files: 33/)
    assert.match(panel, /Task orchestration/)
  })
})

function writeFixture(root, relativePath) {
  const targetPath = path.join(root, relativePath)
  fs.mkdirSync(path.dirname(targetPath), { recursive: true })
  fs.writeFileSync(targetPath, '')
}

function escapeRegExp(value) {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
