import { createInterface } from 'node:readline'
import { capture, type Capture } from './session'

const versions = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']
const message = (text: string, isError = false) => ({ content: [{ type: 'text', text }], isError })

/** 每个安装只提供一个工具。工作目录、审批和取消均由宿主绑定到单次请求。 */
export function serve(runtime: Capture, version: string) {
  const { product } = runtime
  const tool = {
    name: product.tool,
    description: product.purpose + ' 必须由本人操作；取消、关闭或超时后请先询问用户，不要自动重试。返回本机路径、文件大小和 SHA-256。',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
  }
  let active: { id: number | string; controller: AbortController } | undefined
  let closed = false
  const send = (payload: unknown) => {
    if (!closed) process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...payload as object }) + '\n')
  }
  const shutdown = () => {
    closed = true
    active?.controller.abort()
    process.stdin.destroy()
  }
  process.once('SIGINT', shutdown)
  process.once('SIGTERM', shutdown)
  process.stdout.on('error', shutdown)

  async function receive(line: string) {
    let request
    try { request = JSON.parse(line) } catch {
      return send({ id: null, error: { code: -32700, message: 'Parse error' } })
    }
    const { id, method, params } = request ?? {}
    if (method === 'notifications/cancelled' && id === undefined) {
      if (active && params?.requestId === active.id) active.controller.abort()
      return
    }
    if (typeof id !== 'string' && typeof id !== 'number') return
    const reply = (result: unknown) => send({ id, result })
    if (method === 'initialize') return reply({
      protocolVersion: versions.includes(params?.protocolVersion) ? params.protocolVersion : versions[0],
      capabilities: { tools: {} }, serverInfo: { name: product.id, version, title: product.name },
    })
    if (method === 'ping') return reply({})
    if (method === 'tools/list') return reply({ tools: [tool] })
    if (method !== 'tools/call') return send({ id, error: { code: -32601, message: 'Method not found' } })
    const args = params?.arguments === undefined ? {} : params.arguments
    if (params?.name !== tool.name || !args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length) {
      return send({ id, error: { code: -32602, message: '工具名称不符或参数不为空。' } })
    }
    if (active) return reply(message('已有采集任务，请先完成或关闭现有页面。', true))
    const controller = new AbortController()
    active = { id, controller }
    const token = params?._meta?.progressToken
    const progress = typeof token === 'string' || typeof token === 'number'
    let count = 0
    const pulse = progress ? setInterval(() => send({
      method: 'notifications/progress',
      params: { progressToken: token, progress: ++count, message: '请在本机浏览器确认或取消' + product.name + '。' },
    }), 12_000) : undefined
    try {
      const receipt = await capture(runtime, params?._meta, controller.signal, progress ? 300_000 : 50_000)
      reply(message(JSON.stringify(receipt)))
    } catch (e) {
      const reason = e instanceof Error && !('code' in e) ? e.message : '工作目录不可用，无法开始采集。'
      reply(message(reason, true))
    } finally {
      clearInterval(pulse)
      active = undefined
    }
  }
  createInterface({ input: process.stdin }).on('line', line => {
    if (line.trim() && !closed) void receive(line)
  }).on('close', shutdown)
}
