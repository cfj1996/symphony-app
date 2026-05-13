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

  it('loads relative project knowledge paths from the project path', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-loader-'))
    const projectRoot = path.join(root, 'project')
    fs.mkdirSync(projectRoot, { recursive: true })
    fs.writeFileSync(path.join(projectRoot, 'README.md'), 'Project-local readme')

    const knowledge = loadRunKnowledge({
      task: { identifier: 'ENG-43', title: 'Fix project docs' },
      projects: [{ name: 'project', path: projectRoot, knowledge: ['README.md'] }],
    })

    assert.deepEqual(
      knowledge.sections.map((section) => section.path),
      ['board:ENG-43', path.join(projectRoot, 'README.md')],
    )
    assert.match(knowledge.prompt, /Project-local readme/)
  })

  it('skips heavy directories and non-text files while loading directories', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-loader-'))
    fs.mkdirSync(path.join(root, '.git'), { recursive: true })
    fs.mkdirSync(path.join(root, 'node_modules', 'pkg'), { recursive: true })
    fs.writeFileSync(path.join(root, 'README'), 'Root readme')
    fs.writeFileSync(path.join(root, 'notes.md'), 'Useful notes')
    fs.writeFileSync(path.join(root, 'archive.bin'), Buffer.from([0, 1, 2, 3]))
    fs.writeFileSync(path.join(root, '.git', 'config'), 'git config')
    fs.writeFileSync(path.join(root, 'node_modules', 'pkg', 'README.md'), 'dependency readme')

    const knowledge = loadRunKnowledge({
      globalKnowledge: [root],
      task: { identifier: 'ENG-44', title: 'Skip noisy files' },
    })

    assert.deepEqual(
      knowledge.sections.map((section) => section.path),
      [path.join(root, 'notes.md'), path.join(root, 'README'), 'board:ENG-44'],
    )
    assert.match(knowledge.prompt, /Useful notes/)
    assert.doesNotMatch(knowledge.prompt, /dependency readme/)
    assert.doesNotMatch(knowledge.prompt, /git config/)
  })

  it('skips symlinked files and directories when the platform allows creating them', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'knowledge-loader-'))
    const targetFile = path.join(root, 'target.md')
    const targetDir = path.join(root, 'target-dir')
    const linkedFile = path.join(root, 'linked.md')
    const linkedDir = path.join(root, 'linked-dir')
    fs.mkdirSync(targetDir)
    fs.writeFileSync(targetFile, 'Linked file content')
    fs.writeFileSync(path.join(targetDir, 'README.md'), 'Linked directory content')

    try {
      fs.symlinkSync(targetFile, linkedFile)
      fs.symlinkSync(targetDir, linkedDir, 'dir')
    } catch (error) {
      if (['EPERM', 'EACCES', 'ENOTSUP', 'EINVAL'].includes(error.code)) {
        return
      }
      throw error
    }

    const knowledge = loadRunKnowledge({
      globalKnowledge: [linkedFile, linkedDir],
      task: { identifier: 'ENG-45', title: 'Skip symlinks' },
    })

    assert.deepEqual(knowledge.sections.map((section) => section.path), ['board:ENG-45'])
    assert.doesNotMatch(knowledge.prompt, /Linked file content/)
    assert.doesNotMatch(knowledge.prompt, /Linked directory content/)
  })
})
