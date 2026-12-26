import { bytesPerFrame, headerBytes, maxBytes, sampleRate, waveHeader } from './wave'

/** 用实际字节数重建 44 字节头并逐字节核实。拒绝伪造长度、额外块、半帧及超时音频。 */
export function validate(bytes: Buffer): { data: Buffer; details: Record<string, number | string> } {
  if (!Buffer.isBuffer(bytes) || bytes.length <= headerBytes || bytes.length > maxBytes) {
    throw new Error('录音不能为空或超过 60 秒。')
  }
  const frames = (bytes.length - headerBytes) / bytesPerFrame
  if (!Number.isInteger(frames) || !bytes.subarray(0, headerBytes).equals(waveHeader(frames))) {
    throw new Error('需要完整的单声道 WAV 录音（16 kHz、16 位 PCM）。')
  }
  return {
    data: bytes,
    details: {
      sampleRate,
      channels: 1,
      bitsPerSample: 16,
      durationMs: Math.max(1, Math.round(frames * 1000 / sampleRate)),
    },
  }
}
