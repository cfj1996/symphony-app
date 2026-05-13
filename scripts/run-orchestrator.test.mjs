import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { startBoardRun } from './lib/run-orchestrator.mjs'

describe('run orchestrator', () => {
  it('runs a board task through project resolution, workspace, workflow, and pending knowledge', async () => {
    const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-app-run-'))
    const projectRoot = path.join(appRoot, 'projects', 'alpha')
    fs.mkdirSync(projectRoot, { recursive: true })
    fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Alpha\n')
    fs.mkdirSync(path.join(appRoot, 'knowledge'), { recursive: true })
    fs.writeFileSync(path.join(appRoot, 'knowledge', 'company.md'), '# Company rules\n')
    const commands = []

    const result = await startBoardRun({
      appRoot,
      config: {
        globalKnowledge: [path.join(appRoot, 'knowledge', 'company.md')],
        workspace: { root: 'runs/workspaces' },
        workflows: [
          {
            id: 'default-board-flow',
            board: 'linear',
            stages: [
              { id: 'plan', name: 'Plan', agent: 'gemini-planner', gate: { onPass: 'develop' } },
              { id: 'develop', name: 'Develop', agent: 'codex-local', gate: { onPass: 'review' } },
              { id: 'review', name: 'Review', agent: 'claude-reviewer', gate: { onPass: 'complete' } },
            ],
          },
        ],
        agents: [
          { id: 'gemini-planner', kind: 'simulated-planner' },
          { id: 'codex-local', kind: 'codex-cli', command: 'codex', args: ['exec', '-'], timeoutMs: 1000 },
          { id: 'claude-reviewer', kind: 'simulated-reviewer' },
        ],
        projects: [
          {
            name: 'alpha',
            path: projectRoot,
            boardMappings: { labels: ['alpha'] },
            knowledge: ['README.md'],
          },
        ],
      },
      task: {
        id: 'issue-id',
        source: 'linear',
        identifier: 'ENG-42',
        title: 'Implement alpha',
        description: 'Use project knowledge',
        labels: ['alpha'],
        projectHints: [],
      },
      runCommand: async (command, options) => {
        commands.push({ command, ...options })
        return { status: 0, stdout: 'codex ok', stderr: '' }
      },
      now: () => new Date('2026-05-13T00:00:00.000Z'),
    })

    assert.equal(result.workflowResult.status, 'complete')
    assert.equal(result.projects[0].name, 'alpha')
    assert.equal(fs.readFileSync(path.join(result.workspaces[0].path, 'README.md'), 'utf8'), '# Alpha\n')
    assert.equal(commands[0].command, 'codex')
    assert.equal(commands[0].cwd, result.workspaces[0].path)
    assert.match(commands[0].input, /# Company rules/)
    assert.match(commands[0].input, /# Alpha/)

    const runMetadata = JSON.parse(fs.readFileSync(path.join(result.run.runRoot, 'run.json'), 'utf8'))
    assert.equal(runMetadata.status, 'complete')
    assert.equal(fs.existsSync(path.join(result.run.stagesRoot, Buffer.from('plan').toString('base64url') + '.json')), true)
    assert.equal(fs.existsSync(path.join(result.run.stagesRoot, Buffer.from('develop').toString('base64url') + '.json')), true)
    assert.equal(fs.existsSync(path.join(result.run.stagesRoot, Buffer.from('review').toString('base64url') + '.json')), true)
    assert.match(fs.readFileSync(result.knowledgeCandidate.path, 'utf8'), /Human approval required/)
  })

  it('blocks runs without a matching project mapping', async () => {
    const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-app-run-'))

    await assert.rejects(
      startBoardRun({
        appRoot,
        config: {
          workflows: [{ id: 'default-board-flow', board: 'linear', stages: [] }],
          projects: [{ name: 'alpha', boardMappings: { labels: ['alpha'] }, knowledge: [] }],
        },
        task: { id: 'issue-id', source: 'linear', identifier: 'ENG-43', labels: ['beta'] },
        runCommand: async () => ({ status: 0, stdout: '', stderr: '' }),
      }),
      /No project mapping matched task ENG-43/,
    )
  })

  it('marks an existing run failed when orchestration fails after metadata creation', async () => {
    const appRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-app-run-'))
    const projectRoot = path.join(appRoot, 'projects', 'alpha')
    fs.mkdirSync(projectRoot, { recursive: true })
    fs.writeFileSync(path.join(projectRoot, 'README.md'), '# Alpha\n')

    await assert.rejects(
      startBoardRun({
        appRoot,
        config: {
          workspace: { root: 'runs/workspaces' },
          workflows: [{ id: 'default-board-flow', board: 'linear', stages: [] }],
          projects: [
            {
              name: 'alpha',
              path: projectRoot,
              bootstrap: 'npm install',
              boardMappings: { labels: ['alpha'] },
              knowledge: ['README.md'],
            },
          ],
        },
        task: {
          id: 'issue-id',
          source: 'linear',
          identifier: 'ENG-50',
          title: 'Implement alpha',
          labels: ['alpha'],
          projectHints: [],
        },
        runCommand: async () => ({ status: 1, stdout: '', stderr: 'bootstrap failed' }),
        now: () => new Date('2026-05-13T00:00:00.000Z'),
      }),
      /Bootstrap failed for alpha: bootstrap failed/,
    )

    const metadata = JSON.parse(fs.readFileSync(path.join(appRoot, 'runs', 'linear-ENG-50', 'run.json'), 'utf8'))
    assert.equal(metadata.status, 'failed')
    assert.match(metadata.error, /Bootstrap failed/)
  })
})
