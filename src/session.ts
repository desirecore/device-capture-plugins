import { randomBytes } from 'node:crypto'
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http'
import { destinationFor, SaveUnavailable } from './files'
import type { Product, Validate } from './products'

export interface Capture {
  product: Product
  script: string
  validate: Validate
  open: (url: string) => Promise<void>
}
type Receipt = Record<string, string | number>

function headers(response: ServerResponse, product: Product) {
  const media = product.kind === 'microphone' ? 'microphone=(self), camera=()'
    : product.kind === 'camera' ? 'camera=(self), microphone=()' : 'camera=(), microphone=()'
  response.setHeader('Cache-Control', 'no-store')
  response.setHeader('X-Content-Type-Options', 'nosniff')
  response.setHeader('Referrer-Policy', 'no-referrer')
  response.setHeader('Permissions-Policy', media + ', geolocation=()')
  response.setHeader('Content-Security-Policy', [
    "default-src 'none'", "script-src 'self' blob:", "connect-src 'self'", "style-src 'unsafe-inline'",
    "worker-src blob:", "media-src blob: 'self'", "img-src blob: data:", "frame-ancestors 'none'",
    "base-uri 'none'", "form-action 'none'", "object-src 'none'",
  ].join('; '))
}

// 一次调用仅接受一次确认。原始媒体数据只交给本次调用对应的格式校验器。
export function capture(runtime: Capture, meta: unknown, signal: AbortSignal, timeoutMs: number, leaseMs = 25_000): Promise<Receipt> {
  const { product, script, validate } = runtime
  signal.throwIfAborted()
  const target = destinationFor(product, meta)
  const key = randomBytes(32).toString('hex')
  let origin = ''
  let done = false
  let receiving = false
  return new Promise((resolve, reject) => {
    const server = createServer({ maxHeaderSize: 8192, requestTimeout: 15_000, headersTimeout: 5000 })
    server.maxConnections = 12
    const timer = setTimeout(() => finish('等待用户确认超时。'), timeoutMs)
    // 页面意外关闭或网络完全中断时可能收不到取消请求。只有当前页面能续期。
    // 总时限从调用算起，心跳不会延长总时限。
    const lease = setTimeout(() => finish('采集页面已失去连接，请重新发起。'), leaseMs)
    const onAbort = () => finish('会话已取消。')
    const finish = (result: Receipt | string) => {
      if (done) return
      done = true
      clearTimeout(timer)
      clearTimeout(lease)
      signal.removeEventListener('abort', onAbort)
      server.close()
      // 设置 Connection: close 后仍可能有未发完请求的本地连接。
      setTimeout(() => server.closeAllConnections(), 250).unref()
      if (typeof result === 'string') reject(new Error(result))
      else resolve(result)
    }
    signal.addEventListener('abort', onAbort, { once: true })
    server.on('error', () => finish('本机采集页面启动失败。'))
    server.on('request', (req: IncomingMessage, res: ServerResponse) => {
      headers(res, product)
      const reply = (status: number, text = '', mime = 'text/plain') => {
        res.writeHead(status, { 'Content-Type': mime + '; charset=utf-8', Connection: 'close' })
        res.end(text)
      }
      if (done || !origin || 'http://' + req.headers.host !== origin) return reply(403)
      if (req.method === 'GET' && req.url === '/') {
        return reply(200, `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${product.name} · DesireCore</title><link rel="icon" href="data:,"></head><body><script src="/capture.js"></script></body></html>`, 'text/html')
      }
      if (req.method === 'GET' && req.url === '/capture.js') return reply(200, script, 'text/javascript')
      if (req.method !== 'POST' || req.headers.origin !== origin || req.headers['x-capture-key'] !== key) {
        return reply(403)
      }
      if (req.url === '/status') {
        lease.refresh()
        return reply(200, JSON.stringify({ destination: target.destination }), 'application/json')
      }
      if (req.url === '/cancel') {
        reply(204)
        return finish('用户取消了采集。')
      }
      if (req.url !== '/confirm') return reply(404)
      if (receiving) return reply(409)
      if (req.headers['content-type'] !== 'application/octet-stream') return reply(415)
      const length = Number(req.headers['content-length'])
      if (!Number.isSafeInteger(length) || length < 1 || length > product.limit) return reply(413)

      lease.refresh()
      receiving = true
      const chunks: Buffer[] = []
      req.setTimeout(12_000, () => req.destroy())
      req.once('error', () => finish('采集内容传输中断，请重新发起。'))
      req.on('data', chunk => chunks.push(chunk))
      req.once('end', () => {
        receiving = false
        if (!req.complete || done || signal.aborted || res.destroyed) return
        let validated: ReturnType<Validate>
        try { validated = validate(Buffer.concat(chunks)) } catch {
          reply(422)
          return finish('提交内容格式无效，请重新发起。')
        }
        try {
          const receipt = target.save(validated.data)
          reply(204)
          finish({ ...validated.details, ...receipt })
        } catch (error) {
          if (error instanceof SaveUnavailable) {
            lease.refresh()
            return reply(507)
          }
          reply(500)
          finish('无法保存，请检查会话工作目录、权限和剩余空间。')
        }
      })
    })
    server.listen(0, '127.0.0.1', () => {
      if (done) return void server.close()
      const address = server.address()
      if (!address || typeof address === 'string') return finish('本机采集地址不可用。')
      origin = 'http://127.0.0.1:' + address.port
      runtime.open(origin + '/#' + key).catch(() => finish('无法打开本机默认浏览器，请在有桌面的本机运行。'))
    })
  })
}
