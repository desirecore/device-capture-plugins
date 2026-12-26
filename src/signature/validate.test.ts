import assert from 'node:assert/strict'
import test from 'node:test'
import { crc32, inflateSync } from 'node:zlib'
import { renderInk } from './ink'
import { validate } from './validate'

const ink = { color: 'blue', width: 8, strokes: [[[0, 0], [30, 70]], [[98, 23]]] }
const payload = (input: unknown) => Buffer.from(JSON.stringify(input))

test('确认导出的 PNG 与预览逐像素一致，包含透明留白及独立点画', () => {
  const preview = renderInk(ink)
  const { data, details } = validate(payload(ink))
  assert.deepEqual(details, { width: preview.width, height: preview.height, strokes: 2 })
  assert.equal(data.subarray(0, 8).toString('hex'), '89504e470d0a1a0a')
  assert.equal(data.readUInt32BE(16), preview.width)
  assert.equal(data.readUInt32BE(20), preview.height)
  assert.deepEqual([...data.subarray(24, 29)], [8, 6, 0, 0, 0])
  const chunks: string[] = []
  for (let offset = 8; offset < data.length; ) {
    const end = offset + 8 + data.readUInt32BE(offset)
    const type = data.toString('ascii', offset + 4, offset + 8)
    assert.equal(crc32(data.subarray(offset + 4, end)), data.readUInt32BE(end))
    chunks.push(type)
    if (type === 'IDAT') {
      const rows = inflateSync(data.subarray(offset + 8, end))
      const stride = preview.width * 4
      assert.equal(rows.length, (stride + 1) * preview.height)
      for (let y = 0; y < preview.height; y++) {
        const start = (stride + 1) * y
        assert.equal(rows[start], 0)
        assert.deepEqual(rows.subarray(start + 1, start + 1 + stride),
          Buffer.from(preview.pixels.subarray(stride * y, stride * (y + 1))))
      }
    }
    offset = end + 4
  }
  assert.deepEqual(chunks, ['IHDR', 'IDAT', 'IEND'])
  const inset = (preview.width - 1 - 98) / 2
  assert.ok(inset > 4)
  const alpha = (x: number, y: number) => preview.pixels[4 * ((inset + y) * preview.width + inset + x) + 3]
  assert.equal(preview.pixels[3], 0)
  assert.equal(alpha(0, 0), 255)
  assert.equal(alpha(15, 35), 255)
  assert.equal(alpha(98, 23), 255)
  assert.equal(alpha(61, 44), 0)
})

test('拒绝未落笔、仅点击、非法坐标和伪造的图片或元数据', () => {
  for (const strokes of [[], [[]], [[[]]], [[[10, 10]]], [[[10, 10], [10, 10]]],
    [[[0, 0], [1, 1]]], [[[0, 0], [-1, 10]]], [[[0, 0], [99_999, 10]]],
    [[[0, 0], [20, '8']]], [[[0, 0], [20, 8.5]]], [[[0, 0], [20, 8, 9]]]]) {
    assert.throws(() => validate(payload({ ...ink, strokes })))
  }
  for (const invalid of [null, {}, [], { ...ink, color: '__proto__' }, { ...ink, width: 0 },
    { ...ink, color: 'constructor' }, { ...ink, width: '8' }, { ...ink, image: 'data:image/png,abc' }]) {
    assert.throws(() => validate(payload(invalid)))
  }
  assert.throws(() => validate(Buffer.from('invalid')))
})

test('在绘制前限制数据大小、笔画数、点数和累计路径长度', () => {
  const many = (n: number, distance: number) => Array.from({ length: n }, (_, i) => [i % 2 * distance, 20])
  for (const strokes of [Array(500).fill([[1, 1], [24, 6]]), [many(30_000, 5)], [many(2_000, 1_200)]]) {
    assert.throws(() => validate(payload({ ...ink, strokes })))
  }
  assert.throws(() => validate(Buffer.concat([payload(ink), Buffer.alloc(1024 * 1024, 32)])))
})
