import assert from 'node:assert/strict'
import test from 'node:test'
import { renderInk, type Point } from './ink'
import { sampleStroke } from './stroke'

const rect = { left: 10, top: 20, width: 720, height: 300 }
const point = (x: number, y: number, previous?: Point) =>
  sampleStroke({ clientX: rect.left + x, clientY: rect.top + y }, rect, previous)

test('画布外不能起笔，区域内仍按原坐标系记录', () => {
  assert.equal(point(0, -0.01), undefined)
  assert.equal(point(720, 60), undefined)
  assert.equal(point(-1, 300), undefined)
  assert.equal(point(300, 300), undefined)
  assert.deepEqual(point(0, 0), { point: [0, 0], end: false })
  assert.deepEqual(point(200, 60), { point: [400, 120], end: false })
  assert.deepEqual(point(719.9, 299.9), { point: [1439, 599], end: false })
})

test('向任一边或斜角移出时在最先碰到的边界停笔', () => {
  const start: Point = [200, 100]
  assert.deepEqual(point(-100, 150, start), { point: [0, 200], end: true })
  assert.deepEqual(point(720, 50, start), { point: [1439, 100], end: true })
  assert.deepEqual(point(300, -50, start), { point: [400, 0], end: true })
  assert.deepEqual(point(100, 350, start), { point: [200, 599], end: true })
  assert.deepEqual(point(900, -350, start), { point: [400, 0], end: true })
  assert.deepEqual(point(180, -1, [160, 0]), { point: [160, 0], end: true })
})

test('越过上沿横移再返回时只保留画布内的第一段，输出不会横贯画布', () => {
  const stroke: Point[] = []
  for (const [x, y] of [[72, 30], [72, -30], [648, -30], [648, 30]]) {
    const sample = point(x, y, stroke.at(-1))!
    stroke.push(sample.point)
    if (sample.end) break
  }
  assert.deepEqual(stroke, [[144, 60], [144, 0]])
  const result = renderInk({ width: 8, color: 'black', strokes: [stroke] })
  assert.equal(result.width, 49)
  assert.equal(result.height, 109)
})
