import assert from 'node:assert/strict'
import test from 'node:test'
import { maxEdge, maxPhotoBytes, validate } from './validate.ts'

// 测试夹具由 31 × 21 的纯色像素生成，使用标准 8 位 JPEG 基线编码。
const sample = Buffer.from('/9j/2wBDAAMCAgICAgMCAgIDAwMDBAYEBAQEBAgGBgUGCQgKCgkICQkKDA8MCgsOCwkJDRENDg8QEBEQCgwSExIQEw8QEBD/2wBDAQMDAwQDBAgEBAgQCwkLEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBAQEBD/wAARCAAVAB8DASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAf/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/8QAFQEBAQAAAAAAAAAAAAAAAAAAAAj/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIRAxEAPwCwAJUUaAAAAAA//9k=', 'base64')
const frame = sample.indexOf(Buffer.from([0xff, 0xc0]))
const tables = sample.indexOf(Buffer.from([0xff, 0xc4]))
const scan = sample.indexOf(Buffer.from([0xff, 0xda]))

test('从实际 JPEG 帧读取宽高，保留用户确认的原始字节', () => {
  const { data, details } = validate(sample)
  assert.equal(data, sample)
  assert.deepEqual(details, { width: 31, height: 21 })
})

test('拒绝所有截断、伪造首尾、嵌套图片及尾部附加数据', () => {
  for (let i = 0; i < sample.length; i++) assert.throws(() => validate(sample.subarray(0, i)), /JPEG/)
  for (const bytes of [
    Buffer.from('ffd8ffd9', 'hex'),
    Buffer.concat([sample, sample]),
    Buffer.concat([sample.subarray(0, scan + 14), sample]),
    Buffer.concat([sample.subarray(0, scan + 14), sample.subarray(-2)]),
    Buffer.concat([sample, Buffer.from([0])]),
  ]) assert.throws(() => validate(bytes), /JPEG/)
})

test('拒绝过长、空尺寸及超出最长边的照片', () => {
  assert.throws(() => validate(Buffer.alloc(maxPhotoBytes + 1)), /12 MiB/)
  for (const offset of [frame + 5, frame + 7]) {
    for (const size of [0, maxEdge + 1]) {
      const bad = Buffer.from(sample)
      bad.writeUInt16BE(size, offset)
      assert.throws(() => validate(bad), /JPEG/)
    }
  }
})

test('校验段边界、量化表、霍夫曼表、分量及扫描引用', () => {
  for (const [offset, value] of [
    [4, 255], [5, 1], [7, 0], [frame + 4, 16], [frame + 13, 1],
    [frame + 11, 4], [tables + 5, 9], [tables + 4, 7], [scan + 5, 9], [scan + 6, 0x55],
  ]) {
    const bad = Buffer.from(sample)
    bad[offset] = value
    assert.throws(() => validate(bad), /JPEG/, String(offset))
  }
})
