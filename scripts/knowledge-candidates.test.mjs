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
      pendingRoot: path.join(root, 'pending', 'knowledge'),
      run: {
        runId: 'linear-ENG-42',
        metadata: {
          task: { identifier: 'ENG-42', title: 'Fix checkout' },
          projectNames: ['shop', 'admin'],
        },
      },
      facts: ['Checkout validation lives in src/checkout.ts'],
      validation: ['npm test -- scripts/codex-executor.test.mjs'],
    })

    assert.equal(candidate.path, path.join(root, 'pending', 'knowledge', 'linear-ENG-42.md'))
    assert.equal(fs.existsSync(candidate.path), true)

    const content = fs.readFileSync(candidate.path, 'utf8')
    assert.equal(candidate.content, content)
    assert.match(content, /^# Knowledge Candidate: ENG-42/m)
    assert.match(content, /Human approval required before writing this into project or global knowledge\./)
    assert.match(content, /Task: Fix checkout/)
    assert.match(content, /Projects: shop, admin/)
    assert.match(content, /## Confirmed Facts/)
    assert.match(content, /- Checkout validation lives in src\/checkout\.ts/)
    assert.match(content, /## Validation Evidence/)
    assert.match(content, /- npm test -- scripts\/codex-executor\.test\.mjs/)
  })

  it('falls back to task id or run id when the task identifier is missing', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-candidates-'))

    const taskIdCandidate = writeKnowledgeCandidate({
      pendingRoot: root,
      run: {
        runId: 'linear-Bug_42',
        metadata: {
          task: { id: 'Bug 42', title: 'Fix checkout' },
          projectNames: [],
        },
      },
    })

    const runIdCandidate = writeKnowledgeCandidate({
      pendingRoot: root,
      run: {
        runId: 'linear-no-task-id',
        metadata: {
          task: { title: 'Fix checkout' },
          projectNames: [],
        },
      },
    })

    assert.match(taskIdCandidate.content, /^# Knowledge Candidate: Bug 42/m)
    assert.match(runIdCandidate.content, /^# Knowledge Candidate: linear-no-task-id/m)
    assert.doesNotMatch(taskIdCandidate.content, /undefined/)
    assert.doesNotMatch(runIdCandidate.content, /undefined/)
  })
})
