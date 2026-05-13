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

  it('keeps unsafe run ids inside the pending root with a safe filename', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-candidates-'))
    const pendingRoot = path.join(root, 'pending')
    const outsidePath = path.join(root, 'evil.md')

    const candidate = writeKnowledgeCandidate({
      pendingRoot,
      run: {
        runId: '..\\evil',
        metadata: {
          task: { identifier: 'ENG-99', title: 'Fix path safety' },
          projectNames: ['shop'],
        },
      },
    })

    assert.equal(path.resolve(candidate.path).startsWith(`${path.resolve(pendingRoot)}${path.sep}`), true)
    assert.equal(path.basename(candidate.path), '.._evil.md')
    assert.equal(fs.existsSync(candidate.path), true)
    assert.equal(fs.existsSync(outsidePath), false)
  })

  it('normalizes markdown-controlled fields without allowing structural injection', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-candidates-'))
    const candidate = writeKnowledgeCandidate({
      pendingRoot: root,
      run: {
        runId: 'linear-ENG-100',
        metadata: {
          task: {
            identifier: 'ENG-100\n# Fake',
            title: 'Fix checkout\n# Fake\n- injected',
          },
          projectNames: ['shop\n# Fake', 'admin\r\n- injected'],
        },
      },
      facts: ['Safe first line\n# Fake\n- injected bullet'],
      validation: ['npm test\n# Fake\n- injected command'],
    })

    assert.match(candidate.content, /^# Knowledge Candidate: ENG-100 # Fake$/m)
    assert.match(candidate.content, /^Task: Fix checkout # Fake - injected$/m)
    assert.match(candidate.content, /^Projects: shop # Fake, admin - injected$/m)
    assert.match(candidate.content, /^- Safe first line$/m)
    assert.match(candidate.content, /^  # Fake$/m)
    assert.match(candidate.content, /^  - injected bullet$/m)
    assert.match(candidate.content, /^- npm test$/m)
    assert.match(candidate.content, /^  # Fake$/m)
    assert.match(candidate.content, /^  - injected command$/m)
    assert.doesNotMatch(candidate.content, /^# Fake$/m)
    assert.doesNotMatch(candidate.content, /^- injected/m)
  })
})
