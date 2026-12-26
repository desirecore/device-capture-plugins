import { strict as assert } from 'node:assert'
import { test } from 'node:test'
import { encodeWave, reviewWave, sampleRate } from './wave'

test('13 毫秒空录音提示重录，不进入可提交的试听状态', () => {
  const empty = encodeWave(new Float32Array(sampleRate * 0.013))
  assert.throws(() => reviewWave(empty), /重新录音/)
})

test('保留有声音的短片段及主动采集的静音样本，提示用户先试听或重录', () => {
  const click = new Float32Array(sampleRate * 0.125)
  click[12] = -0.2
  const short = reviewWave(encodeWave(click))
  assert.equal(short.seconds, 0.125)
  assert.match(short.notice, /过短/)
  assert.match(reviewWave(encodeWave(new Float32Array(sampleRate))).notice, /没有声音/)
  const voice = new Float32Array(sampleRate)
  voice[0] = 0.25
  assert.equal(reviewWave(encodeWave(voice)).notice, '')
})
