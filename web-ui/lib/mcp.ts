/**
 * MCP client — spawns the bundled GhostForge MCP server (mcp-server/index.js)
 * over stdio and calls tools via JSON-RPC. Also introspects available tools.
 *
 * The server is spawned lazily and cached per process. Each call re-sends
 * `initialize` when needed so the server can be (re)started at any time.
 */

import { spawn, ChildProcess } from 'child_process'
import { existsSync } from 'fs'
import { join, dirname } from 'path'

let mcpProcess: ChildProcess | null = null
let mcpReady = false
let nextId = 1
const pending = new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>()
let stderrTail = ''

export interface McpToolInfo {
  name: string
  description?: string
  inputSchema?: Record<string, unknown>
}

function locateMcpServer(): string | null {
  let probe = process.cwd()
  for (let i = 0; i < 6; i++) {
    const candidate = join(probe, 'mcp-server', 'index.js')
    if (existsSync(candidate)) return candidate
    const parent = dirname(probe)
    if (parent === probe) break
    probe = parent
  }
  return null
}

function ensureServer(): boolean {
  if (mcpProcess && mcpReady) return true
  const serverPath = locateMcpServer()
  if (!serverPath) return false

  const child = spawn('node', [serverPath], {
    stdio: ['pipe', 'pipe', 'pipe'],
  })
  mcpProcess = child

  // JSON-RPC messages are newline-delimited, but a 'data' chunk can end in
  // the middle of one: keep the partial tail until the rest arrives.
  let buf = ''
  child.stdout?.on('data', (chunk: Buffer) => {
    buf += chunk.toString()
    const lines = buf.split('\n')
    buf = lines.pop() ?? ''
    if (buf.length > 16 * 1024 * 1024) buf = '' // never buffer an unbounded line
    for (const line of lines) {
      if (!line.trim()) continue
      let msg: { id?: number; result?: unknown; error?: { message?: string } }
      try { msg = JSON.parse(line) } catch { continue }
      const p = pending.get(msg.id!)
      if (!p) continue
      pending.delete(msg.id!)
      if (msg.error) p.reject(new Error(msg.error.message || 'MCP error'))
      else p.resolve(msg.result)
    }
  })

  child.stderr?.on('data', (chunk: Buffer) => {
    stderrTail = (stderrTail + chunk.toString()).slice(-2000)
  })

  const reset = (reason: string) => {
    // Only the current process may reset shared state (an old one exiting
    // after a restart must not clear the new one).
    if (mcpProcess !== child) return
    mcpReady = false
    mcpProcess = null
    for (const [, p] of pending) p.reject(new Error(reason))
    pending.clear()
  }

  // Without an 'error' listener a failed spawn (e.g. ENOENT) crashes the process.
  child.on('error', (err) => reset(`MCP server failed: ${err.message}`))
  child.stdin?.on('error', () => { /* EPIPE after the server died; 'exit' handles cleanup */ })
  child.on('exit', () => reset('MCP server exited'))

  mcpReady = true
  return true
}

async function request<T = unknown>(method: string, params?: Record<string, unknown>, timeoutMs = 15000): Promise<T> {
  if (!ensureServer()) throw new Error('MCP server not found (mcp-server/index.js)')
  const id = nextId++
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id)
      reject(new Error(`MCP request timed out: ${method}`))
    }, timeoutMs)
    pending.set(id, {
      resolve: (v) => { clearTimeout(timer); resolve(v as T) },
      reject: (e) => { clearTimeout(timer); reject(e) },
    })
    mcpProcess?.stdin?.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
  })
}

/** List the tools exposed by the bundled MCP server. */
export async function listMcpTools(): Promise<McpToolInfo[]> {
  const result = (await request<{ tools?: McpToolInfo[] }>('tools/list')) || {}
  return result.tools || []
}

/** Call a tool on the bundled MCP server. */
export async function callMcpTool(
  name: string,
  args: Record<string, unknown> = {},
): Promise<string> {
  const result = await request<{ content?: Array<{ type: string; text?: string }>; isError?: boolean }>('tools/call', { name, arguments: args })
  const text = (result.content || []).map(c => c.text || '').join('\n')
  if (result.isError) throw new Error(text || `MCP tool failed: ${name}`)
  return text
}

export function closeMcp(): void {
  mcpProcess?.kill()
  mcpProcess = null
  mcpReady = false
}

export function mcpStderrTail(): string {
  return stderrTail
}
