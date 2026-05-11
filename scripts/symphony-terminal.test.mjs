import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import {
  buildLaunchCommand,
  collectAppStatus,
  collectSymphonyStatus,
  formatStatusPanel,
  resolveConfigPaths,
} from './symphony-terminal.mjs'

const existingFiles = new Set([
  '/workspace/symphony/README.md',
  '/workspace/symphony/elixir/WORKFLOW.md',
  '/workspace/symphony/elixir/mix.exs',
  '/workspace/symphony/elixir/bin/symphony',
])

const fileSystem = {
  existsSync(path) {
    return existingFiles.has(path)
  },
}

describe('collectSymphonyStatus', () => {
  it('detects a build-ready Symphony Elixir workspace', () => {
    const status = collectSymphonyStatus('/workspace/symphony', { fileSystem })

    assert.deepEqual(status.checks, [
      { label: 'Repository', ok: true, path: '/workspace/symphony/README.md' },
      { label: 'Workflow', ok: true, path: '/workspace/symphony/elixir/WORKFLOW.md' },
      { label: 'Elixir project', ok: true, path: '/workspace/symphony/elixir/mix.exs' },
      { label: 'CLI binary', ok: true, path: '/workspace/symphony/elixir/bin/symphony' },
    ])
    assert.equal(status.readyToRun, true)
  })

  it('marks the app as not ready when the CLI binary is missing', () => {
    const missingBinaryFs = {
      existsSync(path) {
        return path !== '/workspace/symphony/elixir/bin/symphony' && existingFiles.has(path)
      },
    }

    const status = collectSymphonyStatus('/workspace/symphony', { fileSystem: missingBinaryFs })

    assert.equal(status.readyToRun, false)
    assert.match(status.nextSteps[0], /npm run symphony:build/)
  })
})

describe('buildLaunchCommand', () => {
  it('returns the guarded Symphony dashboard launch command', () => {
    assert.equal(
      buildLaunchCommand('/workspace/symphony', 4000),
      'cd /workspace/symphony/elixir && ./bin/symphony --i-understand-that-this-will-be-running-without-the-usual-guardrails --port 4000 ./WORKFLOW.md',
    )
  })
})

describe('formatStatusPanel', () => {
  it('renders terminal-facing status and commands', () => {
    const panel = formatStatusPanel(collectSymphonyStatus('/workspace/symphony', { fileSystem }), {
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
          path: '/workspace/alpha',
          knowledge: ['docs/spec.md'],
        },
      ],
    }

    assert.deepEqual(resolveConfigPaths(config, '/workspace/symphony-app'), {
      globalKnowledge: ['/workspace/symphony-app/knowledge/company.md'],
      projects: [
        {
          name: 'alpha',
          path: '/workspace/alpha',
          knowledge: ['/workspace/alpha/docs/spec.md'],
        },
      ],
    })
  })
})

describe('collectAppStatus', () => {
  it('reports platforms, related projects, and knowledge readiness', () => {
    const appFiles = new Set([
      '/workspace/symphony/README.md',
      '/workspace/symphony/elixir/WORKFLOW.md',
      '/workspace/symphony/elixir/mix.exs',
      '/workspace/symphony-app/knowledge/company.md',
      '/workspace/symphony-app/knowledge/engineering.md',
      '/workspace/meilan',
      '/workspace/meilan/README.md',
      '/workspace/meilan/AGENTS.md',
      '/workspace/admin',
      '/workspace/admin/README.md',
    ])
    const appFileSystem = {
      existsSync(targetPath) {
        return appFiles.has(targetPath)
      },
    }

    const status = collectAppStatus({
      appRoot: '/workspace/symphony-app',
      config: {
        platforms: [
          { name: 'Linear', kind: 'linear', env: 'LINEAR_API_KEY', enabled: true },
          { name: 'GitHub', kind: 'github', env: 'GITHUB_TOKEN', enabled: false },
        ],
        globalKnowledge: ['knowledge/company.md', 'knowledge/engineering.md'],
        projects: [
          {
            name: 'meilan-oriental-page',
            path: '/workspace/meilan',
            enabled: true,
            taskTypes: ['requirement', 'bug'],
            knowledge: ['README.md', 'AGENTS.md'],
          },
          {
            name: 'admin-modules',
            path: '/workspace/admin',
            enabled: true,
            taskTypes: ['bug'],
            knowledge: ['README.md', 'docs/contracts.md'],
          },
        ],
      },
      env: { LINEAR_API_KEY: 'token' },
      fileSystem: appFileSystem,
      symphonyRoot: '/workspace/symphony',
    })

    assert.equal(status.platforms[0].configured, true)
    assert.equal(status.platforms[1].configured, false)
    assert.equal(status.projects[0].available, true)
    assert.equal(status.projects[1].knowledge[1].ok, false)
    assert.equal(status.globalKnowledge.every((item) => item.ok), true)
  })

  it('renders the company control-console shape in the terminal panel', () => {
    const status = collectAppStatus({
      appRoot: '/workspace/symphony-app',
      config: {
        platforms: [{ name: 'Manual Intake', kind: 'manual', enabled: true }],
        globalKnowledge: ['knowledge/company.md'],
        projects: [
          {
            name: 'meilan-oriental-page',
            path: '/workspace/meilan',
            enabled: true,
            taskTypes: ['requirement', 'bug'],
            knowledge: ['README.md'],
          },
        ],
      },
      fileSystem,
      symphonyRoot: '/workspace/symphony',
    })

    const panel = formatStatusPanel(status, { port: 4000 })

    assert.match(panel, /Platforms/)
    assert.match(panel, /Manual Intake/)
    assert.match(panel, /Projects/)
    assert.match(panel, /meilan-oriental-page/)
    assert.match(panel, /Global Knowledge/)
    assert.match(panel, /Task Flow/)
  })
})
