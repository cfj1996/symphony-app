import fs from 'node:fs'
import path from 'node:path'

export async function runCodexStage({
  agent,
  workspace,
  prompt,
  artifactsRoot,
  stageId = 'codex',
  attempt = 1,
  runCommand,
  gitSummary = defaultGitSummary,
  fileSystem = fs,
}) {
  const artifactDirectory = path.join(artifactsRoot, `${safePathSegment(stageId)}-${attempt}`)
  fileSystem.mkdirSync(artifactDirectory, { recursive: true })

  const promptPath = path.join(artifactDirectory, 'codex-prompt.md')
  const stdoutPath = path.join(artifactDirectory, 'codex-stdout.log')
  const stderrPath = path.join(artifactDirectory, 'codex-stderr.log')

  fileSystem.writeFileSync(promptPath, prompt)

  const args = agent.args ?? []
  const commandResult = await runCommand(agent.command, {
    args,
    cwd: workspace,
    input: prompt,
    timeoutMs: agent.timeoutMs ?? 3600000,
  })

  fileSystem.writeFileSync(stdoutPath, commandResult.stdout ?? '')
  fileSystem.writeFileSync(stderrPath, commandResult.stderr ?? '')

  const summary = await summarizeGit(workspace, gitSummary)
  const passed = commandResult.status === 0 && commandResult.timedOut !== true

  return {
    status: passed ? 'passed' : 'failed',
    gate: passed ? 'pass' : 'fail',
    output: {
      exitCode: commandResult.status,
      stdoutPath,
      stderrPath,
      displayCommand: [agent.command, ...args].join(' '),
      ...commandMetadata(commandResult),
      ...summary,
    },
  }
}

async function defaultGitSummary() {
  return { status: '', changedFiles: [], diffSummary: '' }
}

async function summarizeGit(workspace, gitSummary) {
  try {
    return await gitSummary(workspace)
  } catch (error) {
    return {
      status: '',
      changedFiles: [],
      diffSummary: '',
      gitSummaryError: error instanceof Error ? error.message : String(error),
    }
  }
}

function commandMetadata(commandResult) {
  const metadata = {}
  if ('timedOut' in commandResult) metadata.timedOut = commandResult.timedOut
  if ('signal' in commandResult) metadata.signal = commandResult.signal
  if (commandResult.error) {
    metadata.errorMessage = commandResult.error instanceof Error ? commandResult.error.message : String(commandResult.error)
  }
  return metadata
}

function safePathSegment(value) {
  return Buffer.from(String(value), 'utf8').toString('base64url')
}
