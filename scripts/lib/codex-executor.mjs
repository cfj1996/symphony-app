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

  const promptPath = path.join(artifactsRoot, 'codex-prompt.md')
  const stdoutPath = path.join(artifactsRoot, 'codex-stdout.log')
  const stderrPath = path.join(artifactsRoot, 'codex-stderr.log')

  fileSystem.writeFileSync(promptPath, prompt)

  const command = [agent.command, ...(agent.args ?? [])].join(' ')
  const commandResult = await runCommand(command, {
    cwd: workspace,
    input: prompt,
    timeoutMs: agent.timeoutMs ?? 3600000,
  })

  fileSystem.writeFileSync(stdoutPath, commandResult.stdout ?? '')
  fileSystem.writeFileSync(stderrPath, commandResult.stderr ?? '')

  const summary = await gitSummary(workspace)
  const passed = commandResult.status === 0

  return {
    status: passed ? 'passed' : 'failed',
    gate: passed ? 'pass' : 'fail',
    output: {
      exitCode: commandResult.status,
      stdoutPath,
      stderrPath,
      ...summary,
    },
  }
}

async function defaultGitSummary() {
  return { status: '', changedFiles: [], diffSummary: '' }
}
