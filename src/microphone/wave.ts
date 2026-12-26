/** 交付、试听和服务端校验共用同一种无附加块的 PCM WAV。 */
export const sampleRate = 16_000
export const maxSeconds = 60
export const headerBytes = 44
export const bytesPerFrame = 2
export const maxBytes = headerBytes + sampleRate * bytesPerFrame * maxSeconds

/** 写入固定的单声道 PCM16 格式。仅接受非空并且完整的采样帧。 */
export function waveHeader(frames: number): Uint8Array {
  if (!Number.isInteger(frames) || frames < 1 || frames > sampleRate * maxSeconds) {
    throw new Error('录音长度超出了允许范围。')
  }
  const dataBytes = frames * bytesPerFrame
  const header = new Uint8Array(headerBytes)
  const view = new DataView(header.buffer)
  const text = new TextEncoder()
  header.set(text.encode('RIFF'), 0)
  view.setUint32(4, dataBytes + headerBytes - 8, true)
  header.set(text.encode('WAVEfmt '), 8)
  view.setUint32(16, 16, true)
  view.setUint16(20, 1, true)
  view.setUint16(22, 1, true)
  view.setUint32(24, sampleRate, true)
  view.setUint32(28, sampleRate * bytesPerFrame, true)
  view.setUint16(32, bytesPerFrame, true)
  view.setUint16(34, 16, true)
  header.set(text.encode('data'), 36)
  view.setUint32(40, dataBytes, true)
  return header
}

export function encodeWave(samples: Float32Array): Uint8Array<ArrayBuffer> {
  const header = waveHeader(samples.length)
  const bytes = new Uint8Array(header.length + samples.length * bytesPerFrame)
  bytes.set(header)
  const view = new DataView(bytes.buffer)
  for (let i = 0; i < samples.length; i++) {
    const value = Math.min(1, Math.max(-1, samples[i]))
    const pcm = Math.round(value * (value < 0 ? 32768 : 32767))
    view.setInt16(header.length + i * bytesPerFrame, pcm, true)
  }
  return bytes
}
