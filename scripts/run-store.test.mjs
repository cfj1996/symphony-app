import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { appendJournal, createRun, runJournalPath, sanitizeSegment, writeStageResult } from './lib/run-store.mjs'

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

    const metadata = JSON.parse(fs.readFileSync(path.join(root, run.runId, 'run.json'), 'utf8'))
    assert.deepEqual(metadata, {
      runId: 'linear-ABC-123',
      task: { id: 'linear-1', source: 'linear', identifier: 'ABC-123', title: 'Fix login' },
      projectNames: ['admin'],
      workflowId: 'default-board-flow',
      status: 'created',
      createdAt: '2026-05-13T00:00:00.000Z',
      updatedAt: '2026-05-13T00:00:00.000Z',
    })
    assert.equal(fs.readFileSync(runJournalPath(run), 'utf8'), '# Run linear-ABC-123\n\n')

    writeStageResult(run, 'plan/review', { status: 'passed', output: { summary: 'Plan ready' } })
    appendJournal(run, 'Plan completed', () => new Date('2026-05-13T00:01:00.000Z'))

    const stage = JSON.parse(fs.readFileSync(path.join(root, run.runId, 'stages', 'plan_review.json'), 'utf8'))
    assert.deepEqual(stage, {
      stageId: 'plan/review',
      status: 'passed',
      output: { summary: 'Plan ready' },
    })
    assert.match(fs.readFileSync(runJournalPath(run), 'utf8'), /- 2026-05-13T00:01:00.000Z Plan completed/)
  })

  it('falls back to the task id when identifier is missing and sanitizes path segments', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'symphony-app-runs-'))
    const run = createRun({
      runsRoot: root,
      task: { id: 'Bug 42', source: 'Linear Board' },
      projectNames: [],
      workflowId: 'default-board-flow',
      now: () => new Date('2026-05-13T00:00:00.000Z'),
    })

    assert.equal(sanitizeSegment('Linear Board'), 'Linear_Board')
    assert.equal(run.runId, 'Linear_Board-Bug_42')
  })
})
