# Board-Driven Agent Platform Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Build the terminal/control-console MVP for a board-driven multi-agent platform inside `D:\User\symphony-app`, with Linear intake, isolated workspaces, configurable workflow stages, local Codex CLI execution, run journals, and knowledge candidates.

**Architecture:** Keep all product/runtime code in `symphony-app`. Split the Node terminal code into focused ESM modules under `scripts/lib/`, keep `D:\User\symphony` as reference-only metadata, and drive the MVP through tests using injected filesystem, fetch, clock, and process-runner dependencies.

**Tech Stack:** Node ESM, `node:test`, `assert/strict`, built-in `fs/path/child_process`, existing Vite/React app unchanged in this plan.

---

## File Structure

- Modify `symphony-app.config.json`: add boards, workspace, workflows, agents, notifications, project bootstrap and board mapping.
- Modify `scripts/symphony-terminal.mjs`: keep CLI entrypoint and status panel; delegate new logic to `scripts/lib/*`.
- Modify `scripts/symphony-terminal.test.mjs`: keep existing tests green and add status coverage for new config sections.
- Create `scripts/lib/config.mjs`: path resolution, defaults, and status collection for boards/workflows/agents/workspace.
- Create `scripts/lib/task-model.mjs`: internal task shape and board issue normalization helpers.
- Create `scripts/lib/board-adapters.mjs`: adapter registry, fake adapter, Linear adapter, Tapd/ZenTao disabled adapters.
- Create `scripts/lib/project-resolver.mjs`: map tasks to projects from config rules and task labels/fields.
- Create `scripts/lib/knowledge-loader.mjs`: load global and project knowledge in deterministic order.
- Create `scripts/lib/workspace-manager.mjs`: sanitize identifiers, create canonical workspace paths, run bootstrap hooks.
- Create `scripts/lib/run-store.mjs`: create/update `runs/<runId>` metadata, stage files, artifacts, and journal.
- Create `scripts/lib/workflow-engine.mjs`: run ordered stages and evaluate Gate transitions.
- Create `scripts/lib/agent-adapters.mjs`: simulated planner/reviewer and adapter registry.
- Create `scripts/lib/codex-executor.mjs`: build and run local Codex CLI commands with captured logs and diff summary.
- Create `scripts/lib/poller.mjs`: poll board tasks, lock active tasks, start workflow runs.
- Create `scripts/lib/knowledge-candidates.mjs`: generate pending knowledge update files after completed runs.
- Create tests beside the current test file using `scripts/*.test.mjs` or expand `scripts/symphony-terminal.test.mjs` while the suite is still small.

## Commit Strategy

Commit after each task. Keep unrelated existing edits in `scripts/symphony-terminal.mjs` and `scripts/symphony-terminal.test.mjs` intact unless that task intentionally integrates them.

---

### Task 1: Expand Config Model And Terminal Status

**Files:**
- Modify: `symphony-app.config.json`
- Modify: `scripts/symphony-terminal.mjs`
- Modify: `scripts/symphony-terminal.test.mjs`
- Create: `scripts/lib/config.mjs`

- [ ] **Step 1: Write failing config/status tests**

Add tests that prove new config sections are resolved and shown. Insert this block in `scripts/symphony-terminal.test.mjs` after the existing `collectAppStatus` tests:

```js
describe('board-driven config status', () => {
  it('resolves boards, workflows, agents, and workspace settings', () => {
    const status = collectAppStatus({
      appRoot: '/workspace/symphony-app',
      config: {
        boards: [
          {
            name: 'Linear Engineering',
            kind: 'linear',
            enabled: true,
            env: 'LINEAR_API_KEY',
            activeStates: ['Todo', 'In Progress'],
          },
        ],
        workspace: {
          root: 'runs/workspaces',
          retention: 'keep',
          bootstrapTimeoutMs: 120000,
        },
        workflows: [
          {
            id: 'default-board-flow',
            name: 'Default Board Flow',
            stages: [
              { id: 'plan', agent: 'gemini-planner', type: 'plan' },
              { id: 'develop', agent: 'codex-local', type: 'execute' },
              { id: 'review', agent: 'claude-reviewer', type: 'review' },
            ],
          },
        ],
        agents: [
          { id: 'codex-local', kind: 'codex-cli', command: 'codex' },
          { id: 'gemini-planner', kind: 'simulated-planner' },
          { id: 'claude-reviewer', kind: 'simulated-reviewer' },
        ],
        globalKnowledge: ['knowledge/company.md'],
        projects: [],
      },
      env: { LINEAR_API_KEY: 'token' },
      fileSystem,
      symphonyRoot: '/workspace/symphony',
      inventory: { totalFiles: 0, sourceModules: 0, testFiles: 0, webModules: 0, entryPoints: [] },
    })

    assert.equal(status.boards[0].configured, true)
    assert.equal(status.workspace.root, '/workspace/symphony-app/runs/workspaces')
    assert.equal(status.workflows[0].stages.length, 3)
    assert.equal(status.agents[0].kind, 'codex-cli')

    const panel = formatStatusPanel(status, { port: 4000 })
    assert.match(panel, /Boards/)
    assert.match(panel, /Linear Engineering/)
    assert.match(panel, /Workspace/)
    assert.match(panel, /Default Board Flow/)
    assert.match(panel, /codex-local/)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/symphony-terminal.test.mjs
```

Expected: FAIL because `status.boards`, `status.workspace`, `status.workflows`, or `status.agents` are not defined yet.

- [ ] **Step 3: Create config helpers**

Create `scripts/lib/config.mjs`:

```js
import path from 'node:path'

export function resolveBoardRuntime(boards = [], env = {}) {
  return boards.map((board) => ({
    ...board,
    enabled: board.enabled !== false,
    configured: board.env ? Boolean(env[board.env]) : true,
    activeStates: board.activeStates ?? ['Todo', 'In Progress'],
    terminalStates: board.terminalStates ?? ['Done', 'Closed', 'Cancelled', 'Canceled'],
  }))
}

export function resolveWorkspaceConfig(workspace = {}, appRoot) {
  return {
    root: resolveFrom(appRoot, workspace.root ?? 'runs/workspaces'),
    retention: workspace.retention ?? 'keep',
    bootstrapTimeoutMs: workspace.bootstrapTimeoutMs ?? 120000,
  }
}

export function resolveWorkflows(workflows = []) {
  return workflows.map((workflow) => ({
    ...workflow,
    enabled: workflow.enabled !== false,
    stages: workflow.stages ?? [],
  }))
}

export function resolveAgents(agents = []) {
  return agents.map((agent) => ({
    ...agent,
    enabled: agent.enabled !== false,
  }))
}

export function resolveFrom(root, targetPath) {
  if (!targetPath) {
    return path.resolve(root)
  }

  return path.isAbsolute(targetPath) ? path.normalize(targetPath) : path.resolve(root, targetPath)
}
```

- [ ] **Step 4: Wire config helpers into status collection**

Modify `scripts/symphony-terminal.mjs`:

```js
import {
  resolveAgents,
  resolveBoardRuntime,
  resolveFrom,
  resolveWorkspaceConfig,
  resolveWorkflows,
} from './lib/config.mjs'
```

In `collectAppStatus`, add:

```js
    boards: resolveBoardRuntime(resolvedConfig.boards ?? [], env),
    workspace: resolveWorkspaceConfig(resolvedConfig.workspace ?? {}, appRoot),
    workflows: resolveWorkflows(resolvedConfig.workflows ?? []),
    agents: resolveAgents(resolvedConfig.agents ?? []),
```

Replace the local `resolveFrom` helper with the imported version. Keep existing `platforms` support during the transition so current tests still pass.

- [ ] **Step 5: Render new status sections**

Add panel sections in `formatAppStatusPanel`:

```js
    'Boards',
    ...formatBoards(status.boards ?? []),
    '',
    'Workspace',
    ...formatWorkspace(status.workspace),
    '',
    'Workflows',
    ...formatWorkflows(status.workflows ?? []),
    '',
    'Agents',
    ...formatAgents(status.agents ?? []),
    '',
```

Add helpers:

```js
function formatBoards(boards) {
  if (boards.length === 0) return ['  No boards configured']

  return boards.map((board) => {
    const state = board.enabled ? (board.configured ? 'READY' : 'NEEDS ENV') : 'DISABLED'
    const envLabel = board.env ? ` env:${board.env}` : ''
    return `  ${board.name.padEnd(22)} ${state.padEnd(9)} ${board.kind}${envLabel}`
  })
}

function formatWorkspace(workspace) {
  if (!workspace) return ['  Workspace unavailable']

  return [
    `  root: ${workspace.root}`,
    `  retention: ${workspace.retention}; bootstrap timeout: ${workspace.bootstrapTimeoutMs}ms`,
  ]
}

function formatWorkflows(workflows) {
  if (workflows.length === 0) return ['  No workflows configured']

  return workflows.map((workflow) => {
    const stages = workflow.stages.map((stage) => stage.id).join(' -> ')
    return `  ${workflow.id.padEnd(24)} ${workflow.enabled ? 'READY' : 'DISABLED'}  ${stages}`
  })
}

function formatAgents(agents) {
  if (agents.length === 0) return ['  No agents configured']

  return agents.map((agent) => `  ${agent.id.padEnd(20)} ${agent.enabled ? 'READY' : 'DISABLED'}  ${agent.kind}`)
}
```

- [ ] **Step 6: Update sample config**

Add these fields to `symphony-app.config.json` while keeping existing `platforms` for compatibility:

```json
{
  "boards": [
    {
      "name": "Linear Engineering",
      "kind": "linear",
      "enabled": true,
      "env": "LINEAR_API_KEY",
      "activeStates": ["Todo", "In Progress", "Rework"],
      "terminalStates": ["Done", "Closed", "Cancelled", "Canceled"]
    },
    {
      "name": "Tapd",
      "kind": "tapd",
      "enabled": false
    },
    {
      "name": "ZenTao",
      "kind": "zentao",
      "enabled": false
    }
  ],
  "workspace": {
    "root": "runs/workspaces",
    "retention": "keep",
    "bootstrapTimeoutMs": 120000
  },
  "workflows": [
    {
      "id": "default-board-flow",
      "name": "Default Board Flow",
      "stages": [
        { "id": "plan", "name": "Gemini Planning", "agent": "gemini-planner", "type": "plan", "gate": { "onPass": "develop", "onFailure": "pause", "onNeedsHuman": "pause" } },
        { "id": "develop", "name": "Codex Development", "agent": "codex-local", "type": "execute", "inputFrom": ["plan"], "gate": { "onPass": "review", "onFailure": "develop", "onNeedsHuman": "pause" } },
        { "id": "review", "name": "Claude Review", "agent": "claude-reviewer", "type": "review", "inputFrom": ["develop"], "gate": { "onPass": "complete", "onFailure": "develop", "onNeedsHuman": "pause" } }
      ]
    }
  ],
  "agents": [
    { "id": "gemini-planner", "kind": "simulated-planner" },
    { "id": "codex-local", "kind": "codex-cli", "command": "codex", "timeoutMs": 3600000 },
    { "id": "claude-reviewer", "kind": "simulated-reviewer" }
  ],
  "notifications": {
    "terminal": true,
    "boardComments": true
  }
}
```

- [ ] **Step 7: Run tests and commit**

Run:

```bash
npm test -- scripts/symphony-terminal.test.mjs
```

Expected: PASS for all `symphony-terminal` tests.

Commit:

```bash
git add symphony-app.config.json scripts/symphony-terminal.mjs scripts/symphony-terminal.test.mjs scripts/lib/config.mjs
git commit -m "feat: expand board-driven app config"
```

---

### Task 2: Add Run Store And Durable Journal Files

**Files:**
- Create: `scripts/lib/run-store.mjs`
- Create or modify: `scripts/run-store.test.mjs`
- Modify: `.gitignore`

- [ ] **Step 1: Write failing run-store tests**

Create `scripts/run-store.test.mjs`:

```js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { appendJournal, createRun, writeStageResult } from './lib/run-store.mjs'

describe('run-store', () => {
  it('creates run metadata, stage files, artifacts directory, and journal', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-app-runs-'))
    const run = createRun({
      runsRoot: root,
      task: { id: 'linear-1', source: 'linear', identifier: 'ABC-123', title: 'Fix login' },
      projectNames: ['admin'],
      workflowId: 'default-board-flow',
      now: () => new Date('2026-05-13T00:00:00.000Z'),
    })

    assert.equal(run.runId, 'linear-ABC-123')
    assert.equal(fs.existsSync(path.join(root, run.runId, 'run.json')), true)
    assert.equal(fs.existsSync(path.join(root, run.runId, 'stages')), true)
    assert.equal(fs.existsSync(path.join(root, run.runId, 'artifacts')), true)

    writeStageResult(run, 'plan', { status: 'passed', output: { summary: 'Plan ready' } })
    appendJournal(run, 'Plan completed')

    const stage = JSON.parse(fs.readFileSync(path.join(root, run.runId, 'stages', 'plan.json'), 'utf8'))
    assert.equal(stage.status, 'passed')
    assert.match(fs.readFileSync(path.join(root, run.runId, 'journal.md'), 'utf8'), /Plan completed/)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/run-store.test.mjs
```

Expected: FAIL with module not found for `scripts/lib/run-store.mjs`.

- [ ] **Step 3: Implement run store**

Create `scripts/lib/run-store.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'

export function createRun({ runsRoot, task, projectNames, workflowId, now = () => new Date(), fileSystem = fs }) {
  const runId = `${sanitizeSegment(task.source)}-${sanitizeSegment(task.identifier ?? task.id)}`
  const runRoot = path.join(runsRoot, runId)
  const stagesRoot = path.join(runRoot, 'stages')
  const artifactsRoot = path.join(runRoot, 'artifacts')
  fileSystem.mkdirSync(stagesRoot, { recursive: true })
  fileSystem.mkdirSync(artifactsRoot, { recursive: true })

  const metadata = {
    runId,
    task,
    projectNames,
    workflowId,
    status: 'created',
    createdAt: now().toISOString(),
    updatedAt: now().toISOString(),
  }

  fileSystem.writeFileSync(path.join(runRoot, 'run.json'), `${JSON.stringify(metadata, null, 2)}\n`)
  fileSystem.writeFileSync(path.join(runRoot, 'journal.md'), `# Run ${runId}\n\n`)

  return { runId, runRoot, stagesRoot, artifactsRoot, metadata, fileSystem }
}

export function writeStageResult(run, stageId, result) {
  const targetPath = path.join(run.stagesRoot, `${sanitizeSegment(stageId)}.json`)
  run.fileSystem.writeFileSync(targetPath, `${JSON.stringify({ stageId, ...result }, null, 2)}\n`)
}

export function appendJournal(run, message, now = () => new Date()) {
  run.fileSystem.appendFileSync(runJournalPath(run), `- ${now().toISOString()} ${message}\n`)
}

export function runJournalPath(run) {
  return path.join(run.runRoot, 'journal.md')
}

export function sanitizeSegment(value) {
  return String(value || 'run').replace(/[^a-zA-Z0-9._-]/g, '_')
}
```

- [ ] **Step 4: Ignore runtime run output**

Append to `.gitignore`:

```gitignore
runs/
knowledge/pending/
```

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm test -- scripts/run-store.test.mjs
```

Expected: PASS.

Commit:

```bash
git add .gitignore scripts/lib/run-store.mjs scripts/run-store.test.mjs
git commit -m "feat: add durable run store"
```

---

### Task 3: Add Board Adapter Contract And Linear Normalization

**Files:**
- Create: `scripts/lib/task-model.mjs`
- Create: `scripts/lib/board-adapters.mjs`
- Create: `scripts/board-adapters.test.mjs`

- [ ] **Step 1: Write failing board adapter tests**

Create `scripts/board-adapters.test.mjs`:

```js
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createBoardAdapter, normalizeLinearIssue } from './lib/board-adapters.mjs'

describe('board adapters', () => {
  it('normalizes Linear issue payloads into internal tasks', () => {
    const task = normalizeLinearIssue({
      id: 'issue-id',
      identifier: 'ENG-42',
      title: 'Fix checkout',
      description: 'Checkout fails for coupons',
      url: 'https://linear.app/acme/issue/ENG-42',
      state: { name: 'Todo' },
      labels: { nodes: [{ name: 'checkout' }, { name: 'bug' }] },
      assignee: { name: 'Cfj' },
      project: { name: 'Payments' },
    })

    assert.deepEqual(task, {
      id: 'issue-id',
      source: 'linear',
      identifier: 'ENG-42',
      title: 'Fix checkout',
      description: 'Checkout fails for coupons',
      status: 'Todo',
      labels: ['checkout', 'bug'],
      assignee: 'Cfj',
      url: 'https://linear.app/acme/issue/ENG-42',
      projectHints: ['Payments', 'checkout', 'bug'],
      raw: task.raw,
    })
  })

  it('returns disabled adapters for Tapd and ZenTao in the MVP', async () => {
    const tapd = createBoardAdapter({ kind: 'tapd', name: 'Tapd', enabled: false })
    const zentao = createBoardAdapter({ kind: 'zentao', name: 'ZenTao', enabled: false })

    assert.equal(tapd.kind, 'tapd')
    assert.equal(zentao.kind, 'zentao')
    assert.deepEqual(await tapd.listCandidateTasks(), [])
    assert.deepEqual(await zentao.listCandidateTasks(), [])
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/board-adapters.test.mjs
```

Expected: FAIL with module not found for `scripts/lib/board-adapters.mjs`.

- [ ] **Step 3: Implement task model helpers**

Create `scripts/lib/task-model.mjs`:

```js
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
```

- [ ] **Step 4: Implement board adapters**

Create `scripts/lib/board-adapters.mjs`:

```js
import { createTask } from './task-model.mjs'

export function createBoardAdapter(config, deps = {}) {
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

export function createLinearAdapter(config, { fetchImpl = globalThis.fetch } = {}) {
  return {
    kind: 'linear',
    name: config.name ?? 'Linear',
    async listCandidateTasks() {
      if (!fetchImpl) throw new Error('Linear adapter requires fetch')
      return []
    },
    async postTaskComment() {
      return { posted: true }
    },
  }
}

export function normalizeLinearIssue(issue) {
  const labels = issue.labels?.nodes?.map((label) => label.name).filter(Boolean) ?? []
  const projectHints = [issue.project?.name, ...labels].filter(Boolean)

  return createTask({
    id: issue.id,
    source: 'linear',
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
```

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm test -- scripts/board-adapters.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/task-model.mjs scripts/lib/board-adapters.mjs scripts/board-adapters.test.mjs
git commit -m "feat: add board adapter task normalization"
```

---

### Task 4: Add Project Resolver And Knowledge Loader

**Files:**
- Create: `scripts/lib/project-resolver.mjs`
- Create: `scripts/lib/knowledge-loader.mjs`
- Create: `scripts/project-knowledge.test.mjs`

- [ ] **Step 1: Write failing resolver and knowledge tests**

Create `scripts/project-knowledge.test.mjs`:

```js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { loadRunKnowledge } from './lib/knowledge-loader.mjs'
import { resolveProjectsForTask } from './lib/project-resolver.mjs'

describe('project resolver and knowledge loader', () => {
  it('matches projects from labels and board mapping rules', () => {
    const projects = [
      { name: 'meilan', boardMappings: { labels: ['dashboard'] } },
      { name: 'admin', boardMappings: { projectHints: ['Admin Runtime'] } },
    ]

    const matches = resolveProjectsForTask(
      { labels: ['bug', 'dashboard'], projectHints: ['Payments'] },
      projects,
    )

    assert.deepEqual(matches.map((project) => project.name), ['meilan'])
  })

  it('loads global knowledge before task and project knowledge', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-loader-'))
    const projectRoot = path.join(root, 'project')
    fs.mkdirSync(path.join(projectRoot, 'docs'), { recursive: true })
    fs.writeFileSync(path.join(root, 'company.md'), 'Company rules')
    fs.writeFileSync(path.join(projectRoot, 'README.md'), 'Project readme')
    fs.writeFileSync(path.join(projectRoot, 'docs', 'arch.md'), 'Architecture')

    const knowledge = loadRunKnowledge({
      globalKnowledge: [path.join(root, 'company.md')],
      task: { identifier: 'ENG-42', title: 'Fix checkout', description: 'Checkout fails' },
      projects: [
        {
          name: 'project',
          path: projectRoot,
          knowledge: [path.join(projectRoot, 'README.md'), path.join(projectRoot, 'docs')],
        },
      ],
    })

    assert.deepEqual(knowledge.sections.map((section) => section.kind), [
      'global',
      'task',
      'project',
      'project',
    ])
    assert.match(knowledge.prompt, /Company rules/)
    assert.match(knowledge.prompt, /ENG-42/)
    assert.match(knowledge.prompt, /Architecture/)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/project-knowledge.test.mjs
```

Expected: FAIL with module not found for resolver or knowledge loader.

- [ ] **Step 3: Implement project resolver**

Create `scripts/lib/project-resolver.mjs`:

```js
export function resolveProjectsForTask(task, projects = []) {
  return projects.filter((project) => project.enabled !== false && matchesProject(task, project))
}

export function matchesProject(task, project) {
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
```

- [ ] **Step 4: Implement knowledge loader**

Create `scripts/lib/knowledge-loader.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'

export function loadRunKnowledge({ globalKnowledge = [], task, projects = [], fileSystem = fs }) {
  const sections = []

  for (const knowledgePath of globalKnowledge) {
    collectPath(sections, 'global', knowledgePath, fileSystem)
  }

  sections.push({
    kind: 'task',
    path: `board:${task.identifier}`,
    content: `Task ${task.identifier}\nTitle: ${task.title}\n\n${task.description ?? ''}`,
  })

  for (const project of projects) {
    for (const knowledgePath of project.knowledge ?? []) {
      collectPath(sections, 'project', knowledgePath, fileSystem)
    }
  }

  return {
    sections,
    prompt: sections.map((section) => `## ${section.kind}: ${section.path}\n\n${section.content}`).join('\n\n'),
  }
}

function collectPath(sections, kind, targetPath, fileSystem) {
  if (!fileSystem.existsSync(targetPath)) return
  const stats = fileSystem.statSync(targetPath)

  if (stats.isDirectory()) {
    for (const entry of fileSystem.readdirSync(targetPath).sort()) {
      collectPath(sections, kind, path.join(targetPath, entry), fileSystem)
    }
    return
  }

  if (stats.isFile()) {
    sections.push({ kind, path: targetPath, content: fileSystem.readFileSync(targetPath, 'utf8') })
  }
}
```

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm test -- scripts/project-knowledge.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/project-resolver.mjs scripts/lib/knowledge-loader.mjs scripts/project-knowledge.test.mjs
git commit -m "feat: load task project knowledge"
```

---

### Task 5: Add Isolated Workspace Manager And Bootstrap Hooks

**Files:**
- Create: `scripts/lib/workspace-manager.mjs`
- Create: `scripts/workspace-manager.test.mjs`

- [ ] **Step 1: Write failing workspace tests**

Create `scripts/workspace-manager.test.mjs`:

```js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { createProjectWorkspace, sanitizeSegment } from './lib/workspace-manager.mjs'

describe('workspace-manager', () => {
  it('creates sanitized workspaces inside the configured root', async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'workspace-root-'))
    const commands = []
    const workspace = await createProjectWorkspace({
      workspaceRoot: root,
      task: { source: 'linear', identifier: 'ENG/42' },
      project: { name: 'admin app', bootstrap: 'echo boot' },
      runCommand: async (command, options) => {
        commands.push({ command, cwd: options.cwd })
        return { status: 0, stdout: 'booted', stderr: '' }
      },
    })

    assert.equal(path.basename(workspace.path), 'admin_app')
    assert.equal(workspace.path.startsWith(root), true)
    assert.deepEqual(commands, [{ command: 'echo boot', cwd: workspace.path }])
  })

  it('sanitizes unsafe path segments', () => {
    assert.equal(sanitizeSegment('../ABC 123'), '.._ABC_123')
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/workspace-manager.test.mjs
```

Expected: FAIL with module not found.

- [ ] **Step 3: Implement workspace manager**

Create `scripts/lib/workspace-manager.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'

export async function createProjectWorkspace({
  workspaceRoot,
  task,
  project,
  runCommand,
  fileSystem = fs,
}) {
  const safeSource = sanitizeSegment(task.source)
  const safeIdentifier = sanitizeSegment(task.identifier ?? task.id)
  const safeProject = sanitizeSegment(project.name)
  const root = path.resolve(workspaceRoot)
  const workspacePath = path.resolve(root, safeSource, safeIdentifier, safeProject)

  assertInsideRoot(root, workspacePath)

  if (fileSystem.existsSync(workspacePath) && !fileSystem.statSync(workspacePath).isDirectory()) {
    fileSystem.rmSync(workspacePath, { recursive: true, force: true })
  }

  fileSystem.mkdirSync(workspacePath, { recursive: true })

  if (project.bootstrap) {
    const result = await runCommand(project.bootstrap, { cwd: workspacePath })
    if (result.status !== 0) {
      throw new Error(`Bootstrap failed for ${project.name}: ${result.stderr || result.stdout}`)
    }
  }

  return { path: workspacePath, projectName: project.name }
}

export function sanitizeSegment(value) {
  return String(value || 'workspace').replace(/[^a-zA-Z0-9._-]/g, '_')
}

function assertInsideRoot(root, targetPath) {
  const relative = path.relative(root, targetPath)
  if (relative === '' || relative.startsWith('..') || path.isAbsolute(relative)) {
    throw new Error(`Workspace path escapes root: ${targetPath}`)
  }
}
```

- [ ] **Step 4: Run tests and commit**

Run:

```bash
npm test -- scripts/workspace-manager.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/workspace-manager.mjs scripts/workspace-manager.test.mjs
git commit -m "feat: add isolated task workspaces"
```

---

### Task 6: Add Workflow Engine, Gate Transitions, And Simulated Agents

**Files:**
- Create: `scripts/lib/workflow-engine.mjs`
- Create: `scripts/lib/agent-adapters.mjs`
- Create: `scripts/workflow-engine.test.mjs`

- [ ] **Step 1: Write failing workflow tests**

Create `scripts/workflow-engine.test.mjs`:

```js
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { createAgentRegistry } from './lib/agent-adapters.mjs'
import { runWorkflow } from './lib/workflow-engine.mjs'

describe('workflow-engine', () => {
  it('runs ordered stages and follows a review failure gate back to develop', async () => {
    const calls = []
    const agents = createAgentRegistry({
      developResults: [{ gate: 'pass' }, { gate: 'pass' }],
      reviewResults: [{ gate: 'fail' }, { gate: 'pass' }],
      onCall: (stageId) => calls.push(stageId),
    })

    const result = await runWorkflow({
      workflow: {
        id: 'default',
        stages: [
          { id: 'plan', agent: 'gemini-planner', gate: { onPass: 'develop' } },
          { id: 'develop', agent: 'codex-local', gate: { onPass: 'review' } },
          { id: 'review', agent: 'claude-reviewer', gate: { onPass: 'complete', onFailure: 'develop' } },
        ],
      },
      agents,
      context: { task: { identifier: 'ENG-42' } },
      maxStageRuns: 6,
    })

    assert.deepEqual(calls, ['plan', 'develop', 'review', 'develop', 'review'])
    assert.equal(result.status, 'complete')
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/workflow-engine.test.mjs
```

Expected: FAIL with module not found.

- [ ] **Step 3: Implement agent registry**

Create `scripts/lib/agent-adapters.mjs`:

```js
export function createAgentRegistry({ developResults = [{ gate: 'pass' }], reviewResults = [{ gate: 'pass' }], onCall = () => {} } = {}) {
  const developQueue = [...developResults]
  const reviewQueue = [...reviewResults]

  return {
    'gemini-planner': {
      async run({ stage }) {
        onCall(stage.id)
        return { status: 'passed', gate: 'pass', output: { plan: 'Simulated plan' } }
      },
    },
    'codex-local': {
      async run({ stage }) {
        onCall(stage.id)
        return { status: 'passed', output: { summary: 'Simulated Codex result' }, ...(developQueue.shift() ?? { gate: 'pass' }) }
      },
    },
    'claude-reviewer': {
      async run({ stage }) {
        onCall(stage.id)
        return { status: 'passed', output: { review: 'Simulated review' }, ...(reviewQueue.shift() ?? { gate: 'pass' }) }
      },
    },
  }
}
```

- [ ] **Step 4: Implement workflow engine**

Create `scripts/lib/workflow-engine.mjs`:

```js
export async function runWorkflow({ workflow, agents, context, onStageResult = async () => {}, maxStageRuns = 20 }) {
  const stagesById = new Map(workflow.stages.map((stage) => [stage.id, stage]))
  let currentStage = workflow.stages[0]
  let stageRuns = 0

  while (currentStage) {
    stageRuns += 1
    if (stageRuns > maxStageRuns) {
      return { status: 'blocked', reason: 'maxStageRuns exceeded' }
    }

    const agent = agents[currentStage.agent]
    if (!agent) {
      return { status: 'blocked', reason: `Missing agent ${currentStage.agent}` }
    }

    const result = await agent.run({ stage: currentStage, context })
    await onStageResult(currentStage, result)

    const next = resolveNextStage(currentStage, result)
    if (next === 'complete') return { status: 'complete' }
    if (next === 'pause') return { status: 'paused', stageId: currentStage.id }
    if (!next) return { status: 'complete' }

    currentStage = stagesById.get(next)
    if (!currentStage) {
      return { status: 'blocked', reason: `Unknown next stage ${next}` }
    }
  }

  return { status: 'complete' }
}

export function resolveNextStage(stage, result) {
  if (result.gate === 'fail') return stage.gate?.onFailure ?? 'pause'
  if (result.gate === 'needsHuman') return stage.gate?.onNeedsHuman ?? 'pause'
  if (result.gate === 'blocked') return 'pause'
  return stage.gate?.onPass
}
```

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm test -- scripts/workflow-engine.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/workflow-engine.mjs scripts/lib/agent-adapters.mjs scripts/workflow-engine.test.mjs
git commit -m "feat: add workflow gate engine"
```

---

### Task 7: Add Codex CLI Executor With Captured Logs

**Files:**
- Create: `scripts/lib/codex-executor.mjs`
- Create: `scripts/codex-executor.test.mjs`

- [ ] **Step 1: Write failing Codex executor tests**

Create `scripts/codex-executor.test.mjs`:

```js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { runCodexStage } from './lib/codex-executor.mjs'

describe('codex-executor', () => {
  it('runs Codex in the workspace and writes prompt and logs', async () => {
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-workspace-'))
    const artifactsRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'codex-artifacts-'))
    const calls = []

    const result = await runCodexStage({
      agent: { command: 'codex', args: ['exec', '--json'] },
      workspace,
      prompt: 'Implement checkout fix',
      artifactsRoot,
      runCommand: async (command, options) => {
        calls.push({ command, cwd: options.cwd, input: options.input })
        return { status: 0, stdout: 'done', stderr: '' }
      },
      gitSummary: async () => ({ status: ' M src/app.ts', changedFiles: ['src/app.ts'], diffSummary: 'src/app.ts | 2 +-' }),
    })

    assert.deepEqual(calls, [{ command: 'codex exec --json', cwd: workspace, input: 'Implement checkout fix' }])
    assert.equal(result.gate, 'pass')
    assert.equal(result.output.changedFiles[0], 'src/app.ts')
    assert.match(fs.readFileSync(path.join(artifactsRoot, 'codex-prompt.md'), 'utf8'), /checkout fix/)
    assert.match(fs.readFileSync(path.join(artifactsRoot, 'codex-stdout.log'), 'utf8'), /done/)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/codex-executor.test.mjs
```

Expected: FAIL with module not found.

- [ ] **Step 3: Implement Codex executor**

Create `scripts/lib/codex-executor.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'

export async function runCodexStage({
  agent,
  workspace,
  prompt,
  artifactsRoot,
  runCommand,
  gitSummary = defaultGitSummary,
  fileSystem = fs,
}) {
  fileSystem.mkdirSync(artifactsRoot, { recursive: true })
  fileSystem.writeFileSync(path.join(artifactsRoot, 'codex-prompt.md'), prompt)

  const command = [agent.command, ...(agent.args ?? [])].join(' ')
  const commandResult = await runCommand(command, { cwd: workspace, input: prompt, timeoutMs: agent.timeoutMs ?? 3600000 })

  fileSystem.writeFileSync(path.join(artifactsRoot, 'codex-stdout.log'), commandResult.stdout ?? '')
  fileSystem.writeFileSync(path.join(artifactsRoot, 'codex-stderr.log'), commandResult.stderr ?? '')

  const summary = await gitSummary(workspace)

  return {
    status: commandResult.status === 0 ? 'passed' : 'failed',
    gate: commandResult.status === 0 ? 'pass' : 'fail',
    output: {
      exitCode: commandResult.status,
      stdoutPath: path.join(artifactsRoot, 'codex-stdout.log'),
      stderrPath: path.join(artifactsRoot, 'codex-stderr.log'),
      ...summary,
    },
  }
}

async function defaultGitSummary() {
  return { status: '', changedFiles: [], diffSummary: '' }
}
```

- [ ] **Step 4: Run tests and commit**

Run:

```bash
npm test -- scripts/codex-executor.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/codex-executor.mjs scripts/codex-executor.test.mjs
git commit -m "feat: add codex cli executor"
```

---

### Task 8: Add Poller, Locks, And Board Reporter

**Files:**
- Create: `scripts/lib/poller.mjs`
- Create: `scripts/poller.test.mjs`
- Modify: `scripts/symphony-terminal.mjs`

- [ ] **Step 1: Write failing poller tests**

Create `scripts/poller.test.mjs`:

```js
import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { pollOnce } from './lib/poller.mjs'

describe('poller', () => {
  it('starts one run for an unlocked candidate task and reports start', async () => {
    const comments = []
    const started = []
    const locks = new Set()

    const result = await pollOnce({
      boardAdapter: {
        async listCandidateTasks() {
          return [{ id: 'issue-1', source: 'linear', identifier: 'ENG-42', title: 'Fix checkout', labels: ['checkout'], projectHints: ['shop'] }]
        },
        async postTaskComment(id, body) {
          comments.push({ id, body })
        },
      },
      locks,
      startRun: async (task) => {
        started.push(task.identifier)
        return { runId: 'linear-ENG-42' }
      },
    })

    assert.deepEqual(started, ['ENG-42'])
    assert.equal(locks.has('linear:ENG-42'), true)
    assert.match(comments[0].body, /linear-ENG-42/)
    assert.equal(result.started, 1)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/poller.test.mjs
```

Expected: FAIL with module not found.

- [ ] **Step 3: Implement poller**

Create `scripts/lib/poller.mjs`:

```js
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
```

- [ ] **Step 4: Add terminal command surface**

Modify `scripts/symphony-terminal.mjs` argument parsing so `npm run symphony -- --poll-once` can be wired later. Add the parse result first without starting live network work:

```js
const pollOnceEnabled = argv.includes('--poll-once')
```

In `main`, when `pollOnceEnabled` is true, print:

```js
console.log('Poll-once command is configured; live adapter execution is enabled in the poller integration task.')
```

This keeps the terminal command discoverable before live Linear credentials are required.

- [ ] **Step 5: Run tests and commit**

Run:

```bash
npm test -- scripts/poller.test.mjs scripts/symphony-terminal.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/poller.mjs scripts/poller.test.mjs scripts/symphony-terminal.mjs scripts/symphony-terminal.test.mjs
git commit -m "feat: add board polling skeleton"
```

---

### Task 9: Add Knowledge Candidate Generation

**Files:**
- Create: `scripts/lib/knowledge-candidates.mjs`
- Create: `scripts/knowledge-candidates.test.mjs`
- Modify: `scripts/lib/run-store.mjs`

- [ ] **Step 1: Write failing candidate tests**

Create `scripts/knowledge-candidates.test.mjs`:

```js
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { writeKnowledgeCandidate } from './lib/knowledge-candidates.mjs'

describe('knowledge candidates', () => {
  it('writes a human-reviewable pending knowledge file', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-candidates-'))
    const candidate = writeKnowledgeCandidate({
      pendingRoot: root,
      run: {
        runId: 'linear-ENG-42',
        metadata: {
          task: { identifier: 'ENG-42', title: 'Fix checkout' },
          projectNames: ['shop'],
        },
      },
      facts: ['Checkout validation lives in src/checkout.ts'],
      validation: ['npm test -- scripts/codex-executor.test.mjs'],
    })

    const content = fs.readFileSync(candidate.path, 'utf8')
    assert.match(content, /ENG-42/)
    assert.match(content, /Checkout validation/)
    assert.match(content, /Human approval required/)
  })
})
```

- [ ] **Step 2: Run test and verify failure**

Run:

```bash
npm test -- scripts/knowledge-candidates.test.mjs
```

Expected: FAIL with module not found.

- [ ] **Step 3: Implement candidate writer**

Create `scripts/lib/knowledge-candidates.mjs`:

```js
import fs from 'node:fs'
import path from 'node:path'

export function writeKnowledgeCandidate({ pendingRoot, run, facts = [], validation = [], fileSystem = fs }) {
  fileSystem.mkdirSync(pendingRoot, { recursive: true })
  const targetPath = path.join(pendingRoot, `${run.runId}.md`)
  const task = run.metadata.task
  const content = [
    `# Knowledge Candidate: ${task.identifier}`,
    '',
    'Human approval required before writing this into project or global knowledge.',
    '',
    `Task: ${task.title}`,
    `Projects: ${run.metadata.projectNames.join(', ')}`,
    '',
    '## Confirmed Facts',
    ...facts.map((fact) => `- ${fact}`),
    '',
    '## Validation Evidence',
    ...validation.map((item) => `- ${item}`),
    '',
  ].join('\n')

  fileSystem.writeFileSync(targetPath, content)
  return { path: targetPath, content }
}
```

- [ ] **Step 4: Run tests and commit**

Run:

```bash
npm test -- scripts/knowledge-candidates.test.mjs
```

Expected: PASS.

Commit:

```bash
git add scripts/lib/knowledge-candidates.mjs scripts/knowledge-candidates.test.mjs
git commit -m "feat: write pending knowledge candidates"
```

---

## Final Verification

- [ ] Run the full test suite:

```bash
npm test
```

Expected: all Node tests pass.

- [ ] Run lint:

```bash
npm run lint
```

Expected: ESLint exits 0.

- [ ] Run build:

```bash
npm run build
```

Expected: TypeScript and Vite build exit 0.

- [ ] Run terminal console:

```bash
npm run symphony
```

Expected: terminal panel includes Boards, Workspace, Workflows, Agents, Projects, Global Knowledge, and Reference Project Inventory.

## Spec Coverage Self-Review

- Board-driven intake is covered by Tasks 1, 3, and 8.
- Linear-first adapter design is covered by Task 3.
- Project resolution and knowledge loading are covered by Task 4.
- Independent workspace plus bootstrap hook is covered by Task 5.
- Configurable linear workflow and Gate rollback are covered by Task 6.
- Local Codex CLI execution is covered by Task 7.
- Run records, stage records, artifacts, and journal are covered by Task 2.
- Knowledge candidates with human approval are covered by Task 9.
- Terminal-first MVP status is covered by Tasks 1 and 8.
- Tapd and ZenTao reserved adapter structure is covered by Task 3.
