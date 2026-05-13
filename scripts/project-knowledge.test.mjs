import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { describe, it } from 'node:test'
import { loadRunKnowledge } from './lib/knowledge-loader.mjs'
import { matchesProject, resolveProjectsForTask } from './lib/project-resolver.mjs'

describe('project resolver and knowledge loader', () => {
  it('matches enabled projects from labels, mapping hints, and project names', () => {
    const projects = [
      { name: 'meilan', boardMappings: { labels: ['dashboard'] } },
      { name: 'admin', boardMappings: { projectHints: ['Admin Runtime'] } },
      { name: 'symphony', boardMappings: { labels: ['backend'] } },
      { name: 'disabled', enabled: false, boardMappings: { labels: ['dashboard'] } },
    ]

    const matches = resolveProjectsForTask(
      { labels: ['bug', 'dashboard'], projectHints: ['Admin Runtime', 'symphony'] },
      projects,
    )

    assert.deepEqual(
      matches.map((project) => project.name),
      ['meilan', 'admin', 'symphony'],
    )
  })

  it('does not match disabled projects', () => {
    const project = { name: 'meilan', enabled: false, boardMappings: { labels: ['dashboard'] } }

    assert.equal(matchesProject({ labels: ['dashboard'] }, project), false)
    assert.deepEqual(resolveProjectsForTask({ labels: ['dashboard'] }, [project]), [])
  })

  it('loads global knowledge before task and project knowledge in sorted order', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-loader-'))
    const projectRoot = path.join(root, 'project')
    fs.mkdirSync(path.join(projectRoot, 'docs', 'nested'), { recursive: true })
    fs.writeFileSync(path.join(root, 'company.md'), 'Company rules')
    fs.writeFileSync(path.join(projectRoot, 'README.md'), 'Project readme')
    fs.writeFileSync(path.join(projectRoot, 'docs', 'b-arch.md'), 'Architecture B')
    fs.writeFileSync(path.join(projectRoot, 'docs', 'a-arch.md'), 'Architecture A')
    fs.writeFileSync(path.join(projectRoot, 'docs', 'nested', 'z-note.md'), 'Nested note')

    const knowledge = loadRunKnowledge({
      globalKnowledge: [path.join(root, 'company.md'), path.join(root, 'missing.md')],
      task: { identifier: 'ENG-42', title: 'Fix checkout', description: 'Checkout fails' },
      projects: [
        {
          name: 'project',
          path: projectRoot,
          knowledge: [
            path.join(projectRoot, 'README.md'),
            path.join(projectRoot, 'missing'),
            path.join(projectRoot, 'docs'),
          ],
        },
      ],
    })

    assert.deepEqual(
      knowledge.sections.map((section) => section.kind),
      ['global', 'task', 'project', 'project', 'project', 'project'],
    )
    assert.deepEqual(
      knowledge.sections.map((section) => path.basename(section.path)),
      ['company.md', 'board:ENG-42', 'README.md', 'a-arch.md', 'b-arch.md', 'z-note.md'],
    )
    assert.match(knowledge.prompt, /Company rules/)
    assert.match(knowledge.prompt, /ENG-42/)
    assert.match(knowledge.prompt, /Architecture A/)
    assert.match(knowledge.prompt, /Nested note/)
  })
})
