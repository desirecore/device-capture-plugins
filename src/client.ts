/** 临时凭据只出现在首次打开的地址片段及同源请求头中，不写入本地存储或页面链接。 */
let key = ''
let finished = false
let sending = false
let checking = false
let timer: number
let notice: HTMLElement | undefined

/** 只有服务端明确确认没有写出文件时，才保留预览等待用户主动重试。 */
export class RetrySaveError extends Error {}
class SessionEnded extends Error {}

async function request(action: string, bytes?: Uint8Array) {
  const result = await fetch('/' + action, {
    method: 'POST', headers: { 'X-Capture-Key': key, 'Content-Type': 'application/octet-stream' },
    body: bytes ? new Blob([new Uint8Array(bytes)]) : null, redirect: 'error',
    credentials: 'omit', keepalive: action === 'cancel', cache: 'no-store',
    signal: AbortSignal.timeout(action === 'confirm' ? 15_000 : 3000),
  })
  if (result.status === 403 || result.status === 410) throw new SessionEnded()
  if (action === 'confirm' && result.status === 507) {
    throw new RetrySaveError('尚未保存。请检查工作目录权限或磁盘空间，然后再次确认，或取消本次采集。')
  }
  if (!result.ok) throw new Error(result.status === 422 ? '提交的数据无效，请重新采集。' : '无法提交，请检查会话中的文件回执。')
  return result
}

function finish(notify = false) {
  if (finished) return
  if (notify && key) void request('cancel').catch(() => {})
  finished = true
  clearInterval(timer)
  key = ''
  document.getElementById('capture-destination')?.remove()
  notice?.remove()
}

function expire() {
  if (finished) return
  finish(true)
  window.dispatchEvent(new Event('capture-expired'))
  const message = document.createElement('p')
  message.style.cssText = 'font:16px/1.6 system-ui;text-align:center;margin:20vh auto;color:#334155'
  message.textContent = '本次采集已结束。请关闭页面，回到 DesireCore 查看结果或重新发起。'
  document.body.replaceChildren(message)
}

export async function submit(bytes: Uint8Array) {
  if (finished || sending) throw new Error('本次采集已结束或正在提交。')
  if (notice) throw new RetrySaveError('本机连接中断，恢复后请再次确认。')
  sending = true
  try {
    await request('confirm', bytes)
    finish()
  } catch (error) {
    // 收不到最终回执时不重放提交。文件可能已经写出，请在会话里核对。
    if (!(error instanceof RetrySaveError)) finish(true)
    throw error
  } finally {
    sending = false
  }
}

export async function cancel() {
  if (!finished && !sending) finish(true)
}

function disconnected() {
  if (notice) return
  window.dispatchEvent(new Event('capture-disconnected'))
  document.querySelector('main')?.setAttribute('inert', '')
  notice = document.createElement('div')
  notice.setAttribute('role', 'alert')
  notice.style.cssText = 'position:fixed;inset:0;z-index:100;display:grid;place-items:center;background:#f4f6fadc;color:#17243c;padding:24px;font:16px/1.6 system-ui'
  notice.textContent = '正在重新连接本机会话。设备已暂停，已采集的内容暂留在此页。'
  document.body.appendChild(notice)
}

async function checkConnection() {
  if (checking || finished || sending) return
  checking = true
  try {
    for (const delay of [0, 600, 1400]) {
      if (delay) await new Promise(resolve => window.setTimeout(resolve, delay))
      if (finished || sending) return
      try {
        const { destination } = await (await request('status')).json()
        if (finished || sending) return
        if (notice) {
          notice.remove()
          notice = undefined
          document.querySelector('main')?.removeAttribute('inert')
          window.dispatchEvent(new Event('capture-reconnected'))
        }
        return destination as string
      } catch (error) {
        if (finished || sending) return
        if (error instanceof SessionEnded) break
        disconnected()
      }
    }
    expire()
  } finally { checking = false }
}

export async function boot(mount: () => Promise<unknown>) {
  key = location.hash.slice(1)
  history.replaceState(null, '', '/')
  if (!/^[a-f0-9]{64}$/.test(key)) { key = ''; return expire() }
  window.addEventListener('pagehide', () => { void cancel() }, { once: true })
  window.addEventListener('pageshow', e => { if (e.persisted) location.reload() })
  try {
    const destination = await checkConnection()
    if (finished || !destination) return
    await mount()
    if (finished) return
    const info = document.createElement('div')
    info.id = 'capture-destination'
    info.style.cssText = 'font:13px/1.6 system-ui;margin:12px auto;text-align:center;color:#52617a;overflow-wrap:anywhere;max-width:790px'
    const summary = document.createElement('span')
    summary.textContent = '确认后，当前会话可读取文件。保存到 '
    const folder = document.createElement('bdi')
    folder.textContent = destination.slice(0, Math.max(destination.lastIndexOf('/'), destination.lastIndexOf(String.fromCharCode(92))) + 1)
    info.append(summary, folder)
    document.body.appendChild(info)
    timer = window.setInterval(() => { void checkConnection() }, 2500)
  } catch { expire() }
}
