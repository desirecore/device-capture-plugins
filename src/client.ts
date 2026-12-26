/** 临时凭据只出现在首次打开的地址片段及同源请求头中，不写入本地存储或页面链接。 */
let key = ''
let finished = false
let sending = false
let timer: number

async function request(action: string, bytes?: Uint8Array, keepalive = false) {
  const result = await fetch('/' + action, {
    method: 'POST', headers: { 'X-Capture-Key': key, 'Content-Type': 'application/octet-stream' },
    body: bytes ? new Blob([new Uint8Array(bytes)]) : null, redirect: 'error',
    credentials: 'omit', keepalive, cache: 'no-store', signal: AbortSignal.timeout(15_000),
  })
  if (!result.ok) throw new Error(result.status === 422 ? '提交的数据无效，请重新采集。' : '无法提交，请检查会话中的文件回执。')
  return result
}

function finish() {
  finished = true
  clearInterval(timer)
  key = ''
  document.getElementById('capture-destination')?.remove()
}

function expire() {
  if (finished) return
  finish()
  window.dispatchEvent(new Event('capture-expired'))
  const notice = document.createElement('p')
  notice.style.cssText = 'font:16px/1.6 system-ui;text-align:center;margin:20vh auto;color:#334155'
  notice.textContent = '本次采集已结束。请关闭页面，回到 DesireCore 查看结果或重新发起。'
  document.body.replaceChildren(notice)
}

export async function submit(bytes: Uint8Array) {
  if (finished || sending) throw new Error('本次采集已结束或正在提交。')
  sending = true
  try {
    await request('confirm', bytes)
    finish()
  } catch (error) {
    // 收不到最终回执时不再次提交，避免他人重用该凭据。
    const pending = request('cancel', undefined, true)
    finish()
    await pending.catch(() => {})
    throw error
  } finally {
    sending = false
  }
}

export async function cancel() {
  if (finished || sending) return
  const pending = request('cancel', undefined, true)
  finish()
  await pending.catch(() => {})
}

export async function boot(mount: () => Promise<unknown>) {
  key = location.hash.slice(1)
  history.replaceState(null, '', '/')
  if (!/^[a-f0-9]{64}$/.test(key)) return expire()
  try {
    const { destination } = await (await request('status')).json()
    window.addEventListener('pagehide', () => { void cancel() }, { once: true })
    window.addEventListener('pageshow', e => { if (e.persisted) location.reload() })
    await mount()
    const info = document.createElement('div')
    info.id = 'capture-destination'
    info.style.cssText = 'font:13px/1.6 system-ui;margin:12px auto;text-align:center;color:#52617a;overflow-wrap:anywhere;max-width:790px'
    const summary = document.createElement('span')
    summary.textContent = '确认后，当前会话可读取文件。保存到 '
    const folder = document.createElement('bdi')
    folder.textContent = destination.slice(0, Math.max(destination.lastIndexOf('/'), destination.lastIndexOf(String.fromCharCode(92))) + 1)
    info.append(summary, folder)
    document.body.appendChild(info)
    timer = window.setInterval(async () => {
      if (!finished && !sending) {
        try { await request('status') } catch { if (!sending) expire() }
      }
    }, 2500)
  } catch { expire() }
}
