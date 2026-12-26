import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { validate } from './validate'
import { encodeWave, headerBytes, maxBytes, maxSeconds, sampleRate, waveHeader } from './wave'

test('交付标准 PCM16 小端单声道，超出满幅的样本截断', () => {
  const bytes = Buffer.from(encodeWave(Float32Array.of(-1.1, -1, -0.5, 0, 0.5, 1, 1.1)))
  assert.equal(bytes.subarray(0, 44).toString('hex'),
    '524946463200000057415645666d74201000000001000100803e0000007d000002001000646174610e000000')
  assert.equal(bytes.subarray(44).toString('hex'), '0080008000c000000040ff7fff7f')
  assert.equal(validate(bytes).data, bytes)
})

test('时长由音频样本计算，恰好 60 秒可用', () => {
  const bytes = Buffer.from(encodeWave(new Float32Array(sampleRate * maxSeconds)))
  assert.equal(bytes.length, maxBytes)
  assert.deepEqual(validate(bytes).details, { durationMs: 60_000, sampleRate: 16_000, channels: 1, bitsPerSample: 16 })
  const short = encodeWave(new Float32Array(24_000))
  assert.equal(validate(Buffer.from(short)).details.durationMs, 1_500)
  assert.throws(() => validate(Buffer.concat([bytes, Buffer.alloc(2)])))
})

test('拒绝缺帧、半帧、截断、额外尾部或超出上限的 WAV', () => {
  const bytes = Buffer.from(encodeWave(new Float32Array(256)))
  for (const wrong of [Buffer.alloc(0), bytes.subarray(0, headerBytes), bytes.subarray(0, -1),
    bytes.subarray(0, -2), Buffer.concat([bytes, Buffer.alloc(2)])]) {
    assert.throws(() => validate(wrong))
  }
  for (const frames of [0, -1, 0.5, NaN, Infinity, sampleRate * maxSeconds + 1]) {
    assert.throws(() => waveHeader(frames))
  }
})

test('逐字节核对来源不可控的 WAV 头，包括声道、编码、采样率、长度及数据块', () => {
  const original = Buffer.from(encodeWave(new Float32Array(800)))
  for (let i = 0; i < headerBytes; i++) {
    const changed = Buffer.from(original)
    changed[i] ^= 0x80
    assert.throws(() => validate(changed), '第 ' + i + ' 字节未被校验')
  }
})
