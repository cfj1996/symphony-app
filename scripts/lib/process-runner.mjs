import { spawn } from 'node:child_process'

export function runProcess(command, { args = [], cwd, input = '', timeoutMs = 3600000 } = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    })
    let stdout = ''
    let stderr = ''
    let timedOut = false
    let settled = false

    const timer = setTimeout(() => {
      timedOut = true
      child.kill('SIGTERM')
    }, timeoutMs)
    const finish = (result) => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      resolve(result)
    }

    child.stdout.on('data', (chunk) => {
      stdout += chunk
    })
    child.stderr.on('data', (chunk) => {
      stderr += chunk
    })
    child.on('error', (error) => {
      finish({ status: 1, stdout, stderr, error, timedOut })
    })
    child.on('close', (status, signal) => {
      finish({ status, signal, stdout, stderr, timedOut })
    })

    if (input) {
      child.stdin.write(input)
    }
    child.stdin.end()
  })
}
