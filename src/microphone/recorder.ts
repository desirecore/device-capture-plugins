import { encodeWave, maxSeconds, sampleRate } from './wave'

/** 工作线程仅转发单声道输入，输出保持静音，避免将麦克风直接回放到扬声器。 */
const processor = `
  class MicInput extends AudioWorkletProcessor {
    process(inputs) {
      const frame = inputs[0][0]
      if (frame) {
        const copy = frame.slice()
        this.port.postMessage(copy, [copy.buffer])
      }
      return true
    }
  }
  registerProcessor('mic-input', MicInput)
`

export async function openDevice(id: string, signal: AbortSignal) {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('当前浏览器无法访问麦克风，请使用桌面版 Chrome 或 Edge。')
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: { ...(id ? { deviceId: { exact: id } } : {}), channelCount: { ideal: 1 } }, video: false,
  })
  const release = () => stream.getTracks().forEach(track => track.stop())
  const track = stream.getAudioTracks()[0]
  const actual = track?.getSettings().deviceId
  if (signal.aborted || !track || track.readyState !== 'live' || (id && actual && actual !== id)) {
    release()
    throw new Error('所选麦克风已不可用，请重新选择。')
  }
  signal.addEventListener('abort', release, { once: true })
  return stream
}

interface RecorderCallbacks {
  onReady: (label: string) => void
  onStop: () => void
  onInterrupted: (message: string) => void
}

/** 每次点击开始只创建一个实例，取消与超时也能终止仍在等待权限的请求。 */
export class MicrophoneRecorder {
  private readonly controller = new AbortController()
  private context?: AudioContext
  private source?: MediaStreamAudioSourceNode
  private node?: AudioWorkletNode
  private timer?: number
  private samples = new Float32Array(0)
  private rate = 0
  private count = 0
  private peak = 0

  get seconds() { return this.rate ? this.count / this.rate : 0 }

  readPeak() {
    const value = this.peak
    this.peak = 0
    return value
  }

  async start(deviceId: string, callbacks: RecorderCallbacks) {
    const { signal } = this.controller
    const stream = await openDevice(deviceId, signal)
    if (signal.aborted) return
    const track = stream.getAudioTracks()[0]
    const interrupted = () => {
      if (!signal.aborted) callbacks.onInterrupted('麦克风已断开，录音已丢弃。请检查连接后重新录音。')
    }
    track.addEventListener('ended', interrupted, { signal })
    const context = new AudioContext()
    this.context = context
    this.rate = context.sampleRate
    const url = URL.createObjectURL(new Blob([processor], { type: 'text/javascript' }))
    try {
      await context.audioWorklet.addModule(url)
    } finally {
      URL.revokeObjectURL(url)
    }
    if (signal.aborted) return
    await context.resume()
    if (signal.aborted) return
    if (track.readyState !== 'live') return interrupted()
    const node = new AudioWorkletNode(context, 'mic-input', {
      channelCount: 1, channelCountMode: 'explicit', outputChannelCount: [1],
    })
    this.node = node
    node.onprocessorerror = () => {
      if (!signal.aborted) callbacks.onInterrupted('录音处理中断，请重新录音。')
    }
    this.samples = new Float32Array(this.rate * maxSeconds)
    node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
      if (signal.aborted) return
      const chunk = data.subarray(0, this.samples.length - this.count)
      this.samples.set(chunk, this.count)
      this.count += chunk.length
      for (let i = 0; i < chunk.length; i++) this.peak = Math.max(this.peak, Math.abs(chunk[i]))
      if (this.count === this.samples.length) callbacks.onStop()
    }
    this.source = context.createMediaStreamSource(stream)
    this.source.connect(node)
    node.connect(context.destination)
    this.timer = window.setTimeout(callbacks.onStop, maxSeconds * 1000)
    callbacks.onReady(track.label || '系统默认麦克风')
  }

  close() {
    this.controller.abort()
    window.clearTimeout(this.timer)
    this.source?.disconnect()
    this.node?.port.close()
    this.node?.disconnect()
    void this.context?.close().catch(() => {})
    this.context = undefined
    this.samples = new Float32Array(0)
  }

  async finish() {
    const frames = this.samples.subarray(0, this.count)
    this.close()
    const frameCount = Math.floor(frames.length * sampleRate / this.rate)
    if (!frameCount) throw new Error('未收到麦克风声音，请检查设备后重新录音。')
    if (this.rate === sampleRate) return encodeWave(frames)
    // 以设备原生采样率录制，在浏览器内重采样，避免部分浏览器拒绝不同采样率的实时连接。
    const offline = new OfflineAudioContext(1, frameCount, sampleRate)
    const source = offline.createBufferSource()
    const buffer = offline.createBuffer(1, frames.length, this.rate)
    buffer.copyToChannel(frames, 0)
    source.buffer = buffer
    source.connect(offline.destination)
    source.start()
    return encodeWave((await offline.startRendering()).getChannelData(0))
  }
}
