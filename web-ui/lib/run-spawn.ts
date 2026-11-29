/**
 * Async subprocess helpers (no shell) for request handlers.
 *
 * spawnSync blocks the whole Node event loop — every other request — for as
 * long as the child runs (up to its timeout). These run the child without
 * blocking.
 */
import { spawn } from 'child_process'

export interface RunSpawnOptions {
  timeout?: number
  input?: string
  env?: NodeJS.ProcessEnv
  cwd?: string
}

/** Run a command; resolves on exit code 0, rejects otherwise (with stdout/stderr attached). */
export function runSpawn(cmd: string, args: string[], opts: RunSpawnOptions = {}): Promise<{ stdout: string; stderr: string }> {
  return new Promise((resolveSpawn, reject) => {
    const child = spawn(cmd, args, {
      timeout: opts.timeout,
      env: opts.env || process.env,
      ...(opts.cwd ? { cwd: opts.cwd } : {}),
    })
    let stdout = ''
    let stderr = ''
    child.stdout?.on('data', d => { stdout += d })
    child.stderr?.on('data', d => { stderr += d })
    child.on('error', reject)
    child.on('close', (code) => {
      if (code === 0) {
        resolveSpawn({ stdout, stderr })
      } else {
        const err = new Error(`Command exited with code ${code}`) as Error & { stdout?: string; stderr?: string }
        err.stdout = stdout
        err.stderr = stderr
        reject(err)
      }
    })
    if (opts.input !== undefined) {
      child.stdin?.write(opts.input)
      child.stdin?.end()
    }
  })
}

export interface SpawnCaptureResult {
  stdout: string
  stderr: string
  /** Exit code, or null when the child was killed or never started */
  status: number | null
  /** Set when the child could not start, timed out, or overflowed maxBuffer (like spawnSync's `error`) */
  error?: Error
}

export interface SpawnCaptureOptions extends RunSpawnOptions {
  windowsHide?: boolean
  /** Per-stream output cap in bytes; the child is killed past it (spawnSync's default is 1 MiB). */
  maxBuffer?: number
}

/**
 * Drop-in async replacement for `spawnSync(cmd, args, { encoding: 'utf8', ... })`:
 * never rejects, and reports a failure to start, a timeout (message contains
 * ETIMEDOUT) or an output overflow in `error`, exactly where spawnSync would.
 */
export function spawnCapture(cmd: string, args: string[], opts: SpawnCaptureOptions = {}): Promise<SpawnCaptureResult> {
  const maxBuffer = opts.maxBuffer ?? 1024 * 1024
  return new Promise(resolveCapture => {
    let stdout = ''
    let stderr = ''
    let error: Error | undefined
    let settled = false
    let timer: ReturnType<typeof setTimeout> | null = null
    const finish = (status: number | null) => {
      if (settled) return
      settled = true
      if (timer) clearTimeout(timer)
      resolveCapture({ stdout, stderr, status, ...(error ? { error } : {}) })
    }

    let child: ReturnType<typeof spawn>
    try {
      child = spawn(cmd, args, {
        env: opts.env || process.env,
        windowsHide: opts.windowsHide ?? true,
        stdio: ['pipe', 'pipe', 'pipe'],
        ...(opts.cwd ? { cwd: opts.cwd } : {}),
      })
    } catch (e) {
      error = e instanceof Error ? e : new Error(String(e))
      finish(null)
      return
    }

    const fail = (e: Error) => {
      if (!error) error = e
      child.kill('SIGTERM')
    }
    if (opts.timeout) {
      timer = setTimeout(() => fail(Object.assign(new Error(`spawn ${cmd} ETIMEDOUT`), { code: 'ETIMEDOUT' })), opts.timeout)
    }

    const collect = (which: 'stdout' | 'stderr') => (d: Buffer | string) => {
      const next = (which === 'stdout' ? stdout : stderr) + d
      if (Buffer.byteLength(next, 'utf8') > maxBuffer) {
        fail(Object.assign(new Error(`spawn ${cmd} ENOBUFS`), { code: 'ENOBUFS' }))
        return
      }
      if (which === 'stdout') stdout = next
      else stderr = next
    }
    child.stdout?.setEncoding('utf8')
    child.stderr?.setEncoding('utf8')
    child.stdout?.on('data', collect('stdout'))
    child.stderr?.on('data', collect('stderr'))
    child.on('error', e => { if (!error) error = e; finish(null) })
    child.on('close', code => finish(error ? null : code))

    child.stdin?.on('error', () => { /* child exited before reading its input */ })
    if (opts.input !== undefined) child.stdin?.write(opts.input)
    child.stdin?.end()
  })
}
