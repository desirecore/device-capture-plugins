import { cancel, RetrySaveError, submit } from '../client'
import { armAction } from '../interaction'
import { MicrophoneRecorder, openDevice } from './recorder'
import { clock, mount } from './view'
import { maxSeconds, reviewWave } from './wave'

const ui = mount()
const labels = {
  idle: '准备录音', devices: '正在获取设备', opening: '正在打开麦克风',
  recording: '录音中', encoding: '正在准备试听', preview: '请试听并确认',
  sending: '正在提交', done: '录音已提交', cancelled: '已取消', expired: '请求已结束',
}
type Phase = keyof typeof labels
let current: Phase = 'idle'
let recording: MicrophoneRecorder | undefined
let deviceProbe: AbortController | undefined
let audio: Uint8Array<ArrayBuffer> | undefined
let meterTimer: number | undefined
let listVersion = 0

function describe(error: unknown) {
  switch ((error as { name?: string })?.name) {
    case 'NotAllowedError':
    case 'SecurityError':
      return '无法使用麦克风。请在浏览器和系统设置中允许麦克风权限，再重试。'
    case 'NotFoundError':
    case 'OverconstrainedError':
      return '未找到所选麦克风，请检查连接并刷新设备。'
    case 'NotReadableError':
    case 'AbortError':
      return '无法打开麦克风，请检查是否被其他应用占用。'
    default: return error instanceof Error ? error.message : '录音失败，请检查麦克风并重试。'
  }
}

function render(next: Phase, hint: string, error = false) {
  current = next
  document.body.dataset.phase = next
  const terminal = next === 'done' || next === 'cancelled' || next === 'expired'
  const hasPreview = next === 'preview' || next === 'sending'
  ui.deviceRow.hidden = terminal || hasPreview
  ui.device.disabled = ui.refresh.disabled = next !== 'idle'
  // 等待权限期间保留原按钮的占位，避免取消按钮扩展到第二击的位置。
  ui.start.hidden = next !== 'idle' && next !== 'opening'
  ui.start.disabled = next === 'opening'
  ui.stop.hidden = next !== 'recording'
  ui.retry.hidden = ui.confirm.hidden = !hasPreview
  ui.retry.disabled = ui.confirm.disabled = next === 'sending'
  ui.cancel.hidden = terminal || next === 'sending'
  ui.player.hidden = !hasPreview
  ui.meter.hidden = terminal || hasPreview
  ui.footer.hidden = terminal
  ui.state.textContent = labels[next]
  ui.hint.textContent = hint
  ui.hint.classList.toggle('error', error)
}

function forgetPreview() {
  ui.player.pause()
  if (ui.player.src) {
    URL.revokeObjectURL(ui.player.src)
    ui.player.removeAttribute('src')
    ui.player.load()
  }
  audio = undefined
}

function release() {
  listVersion++
  window.clearInterval(meterTimer)
  deviceProbe?.abort()
  deviceProbe = undefined
  recording?.close()
  recording = undefined
  forgetPreview()
}

function reset(message = '点「开始录音」即可收音。若看不到设备名称，点「刷新设备」并允许麦克风权限。', error = false) {
  release()
  ui.time.textContent = '00:00'
  ui.bars.forEach(bar => { bar.style.height = '' })
  render('idle', message, error)
}

function ended() {
  return current === 'done' || current === 'expired' || current === 'cancelled'
}

async function refreshDevices(requestPermission = false) {
  const version = ++listVersion
  const probe = requestPermission ? new AbortController() : undefined
  const devices = navigator.mediaDevices
  if (!devices?.enumerateDevices) {
    reset('无法列出麦克风设备，请使用桌面版 Chrome 或 Edge。', true)
    return
  }
  try {
    if (probe) {
      deviceProbe = probe
      render('devices', '授权后会立即释放麦克风，不会开始录音。')
      await openDevice('', probe.signal)
      if (version !== listVersion) return
    }
    const inputs = (await devices.enumerateDevices()).filter(d => d.kind === 'audioinput' && d.deviceId && d.deviceId !== 'default')
    if (version !== listVersion) return
    const previous = ui.device.value
    ui.device.replaceChildren(new Option('系统默认麦克风', ''))
    inputs.forEach((item, index) => ui.device.add(new Option(item.label || '麦克风 ' + (index + 1), item.deviceId)))
    if (previous && !inputs.some(d => d.deviceId === previous)) {
      ui.device.add(new Option('所选设备已断开', previous, true, true))
      render('idle', '所选设备已断开。请重新选择麦克风。', true)
    } else {
      ui.device.value = previous
      if (probe) render('idle', '请选择输入设备，再点「开始录音」。')
    }
  } catch (error) {
    if (version === listVersion) render('idle', describe(error), true)
  } finally {
    probe?.abort()
    if (deviceProbe === probe) deviceProbe = undefined
  }
}

function ready(recorder: MicrophoneRecorder, label: string) {
  if (recording !== recorder) return
  render('recording', label + ' · 最长 ' + maxSeconds + ' 秒，停止后可试听。')
  armAction(ui.stop)
  meterTimer = window.setInterval(() => {
    const bar = ui.bars.shift()!
    bar.style.height = Math.max(4, Math.min(68, 90 * Math.sqrt(recorder.readPeak()))) + 'px'
    ui.meter.appendChild(bar)
    ui.bars.push(bar)
    ui.time.textContent = clock(recorder.seconds)
  }, 70)
}

async function stop(interruption = '') {
  const recorder = recording
  if (!recorder || current !== 'recording') return
  window.clearInterval(meterTimer)
  render('encoding', '麦克风已关闭，正在生成 WAV 文件。')
  try {
    const bytes = await recorder.finish()
    if (recording !== recorder) return
    const { seconds, notice } = reviewWave(bytes)
    ui.time.textContent = seconds < 1 ? Math.max(1, Math.round(seconds * 1000)) + ' 毫秒' : clock(seconds)
    ui.player.src = URL.createObjectURL(new Blob([bytes], { type: 'audio/wav' }))
    audio = bytes
    recording = undefined
    const hint = interruption
      ? interruption + '已保留此前录音，请试听后确认、重新录音或取消。' + notice
      : notice || '试听后可确认提交。重新录音将丢弃这一段。'
    render('preview', hint, Boolean(interruption || notice))
    ui.player.focus()
  } catch (error) {
    if (recording === recorder) reset(interruption + describe(error), true)
  }
}

// 中断只能结束当前录音，不自动保存、重新打开设备或覆盖已生成的试听片段。
function interrupt(reason: string) {
  if (current === 'recording') void stop(reason)
  else if (current === 'opening' || current === 'devices') reset(reason + '未开始录音，请重新选择设备或开始录音。', true)
}

async function start() {
  if (current !== 'idle') return
  listVersion++
  const recorder = new MicrophoneRecorder()
  recording = recorder
  render('opening', '请在浏览器提示时允许麦克风权限。')
  try {
    await recorder.start(ui.device.value, {
      onStop: () => { if (recorder === recording) void stop() },
      onReady: label => ready(recorder, label),
      onInterrupted: message => { if (recorder === recording) interrupt(message) },
    })
  } catch (error) {
    if (recording === recorder) reset(describe(error), true)
  }
}

async function confirmAudio() {
  if (current !== 'preview' || !audio) return
  ui.player.pause()
  render('sending', '正在将本次录音交给 DesireCore。')
  try {
    await submit(audio)
    if (ended()) return
    release()
    render('done', '已将录音交给本机 DesireCore。可以关闭此页。')
  } catch (error) {
    if (ended()) return
    if (error instanceof RetrySaveError) {
      render('preview', error.message, true)
      return
    }
    release()
    render('expired', '无法确认录音保存结果，请回到 DesireCore 核对本次请求。', true)
  }
}

ui.device.onchange = () => render('idle', '已选择麦克风，请点「开始录音」。')
ui.refresh.onclick = () => { if (current === 'idle') void refreshDevices(true) }
ui.start.onclick = () => void start()
ui.stop.onclick = () => void stop()
ui.retry.onclick = () => {
  if (current !== 'preview') return
  reset('上一段录音已丢弃。可更换设备，再点「开始录音」。')
  void refreshDevices()
  ui.start.focus()
}
ui.confirm.onclick = () => void confirmAudio()
ui.cancel.onclick = () => {
  if (ended() || current === 'sending') return
  release()
  render('cancelled', '此次录音已丢弃。可以关闭此页。')
  void cancel().catch(() => {})
}
function expire() {
  if (ended()) return
  release()
  render('expired', '请回到 DesireCore 查看本次请求状态。可以关闭此页。')
}
window.addEventListener('capture-disconnected', () => {
  ui.player.pause()
  interrupt('连接中断时已停止采集。')
})
window.addEventListener('capture-expired', expire)
window.addEventListener('pagehide', expire)
navigator.mediaDevices?.addEventListener('devicechange', () => { if (current === 'idle') void refreshDevices() })
reset()
void refreshDevices()
