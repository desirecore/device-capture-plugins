import { cancel, submit } from '../client'
import { checkInk, inks, paper, renderInk, type Point, type Signature } from './ink'
import { screen, styles } from './screen'

document.title = '手写签章'
const style = document.createElement('style')
style.textContent = styles
document.head.append(style)
const main = document.createElement('main')
main.innerHTML = screen
document.body.append(main)
const byId = <T extends HTMLElement = HTMLElement>(name: string) => main.querySelector<T>('#' + name)!
const canvas = byId<HTMLCanvasElement>('paper')
const preview = byId<HTMLCanvasElement>('preview')
const next = byId<HTMLButtonElement>('next')
const confirm = byId<HTMLButtonElement>('confirm')
const back = byId<HTMLButtonElement>('back')
const discard = byId<HTMLButtonElement>('cancel')
const undo = byId<HTMLButtonElement>('undo')
const clear = byId<HTMLButtonElement>('clear')
const context = canvas.getContext('2d')!
const drawing: Signature = { color: 'black', width: 8, strokes: [] }
let active: number | null = null
let allowedPoints = paper.maxPoints
let cleared: Point[][] = []
let approvedPreview: Uint8Array | undefined
let state: 'editing' | 'preview' | 'saving' | 'closed' = 'editing'

function hint(text: string, error = false) {
  byId('feedback').textContent = text
  byId('feedback').classList.toggle('error', error)
}

function refresh() {
  byId('guide').hidden = drawing.strokes.length !== 0
  undo.disabled = active !== null || (!drawing.strokes.length && !cleared.length)
  clear.disabled = active !== null || !drawing.strokes.length
  next.disabled = true
  if (active !== null) return
  if (!drawing.strokes.length) {
    hint(cleared.length ? '已清除笔迹，点「撤销」可恢复。' : '可使用鼠标、手写笔或手指。辅助线不会出现在图片中。')
    return
  }
  try {
    checkInk(drawing)
    next.disabled = false
    hint('预览时会自动裁去多余的空白，保留透明背景。')
  } catch (error) {
    hint(error instanceof Error ? error.message : '请重新书写。', true)
  }
}

function line([x, y]: Point, [endX, endY]: Point) {
  context.beginPath()
  context.moveTo(x, y)
  context.lineTo(endX, endY)
  context.stroke()
}

function redraw() {
  context.clearRect(0, 0, canvas.width, canvas.height)
  context.strokeStyle = 'rgb(' + inks[drawing.color].rgb.join(',') + ')'
  context.lineWidth = drawing.width
  context.lineCap = 'round'
  for (const stroke of drawing.strokes) {
    for (let i = 0; i < stroke.length; i++) line(stroke[i - 1] ?? stroke[0], stroke[i])
  }
  refresh()
}

function point(event: PointerEvent): Point {
  const rect = canvas.getBoundingClientRect()
  const coord = (px: number, size: number, max: number) => Math.min(max - 1, Math.max(0, Math.round(px * max / size)))
  return [coord(event.clientX - rect.left, rect.width, paper.width), coord(event.clientY - rect.top, rect.height, paper.height)]
}

canvas.addEventListener('pointerdown', event => {
  if (state !== 'editing' || event.button !== 0 || active !== null || !event.isPrimary) return
  allowedPoints = paper.maxPoints - drawing.strokes.reduce((sum, stroke) => sum + stroke.length, 0)
  if (drawing.strokes.length >= paper.maxStrokes || allowedPoints < 2) {
    hint('已达到书写上限，请预览或撤销后再写。', true)
    return
  }
  canvas.setPointerCapture(event.pointerId)
  active = event.pointerId
  const start = point(event)
  cleared = []
  drawing.strokes.push([start])
  line(start, start)
  refresh()
})

function end(event: PointerEvent, rollback = false) {
  if (active !== event.pointerId) return
  active = null
  if (canvas.hasPointerCapture(event.pointerId)) canvas.releasePointerCapture(event.pointerId)
  if (rollback) {
    drawing.strokes.pop()
    redraw()
  } else refresh()
}

function move(event: PointerEvent) {
  if (active !== event.pointerId) return
  const stroke = drawing.strokes.at(-1)!
  const [x, y] = point(event)
  const prev = stroke.at(-1)!
  if (prev[0] === x && prev[1] === y) return
  if (stroke.length >= allowedPoints) {
    end(event, true)
    hint('笔迹超出上限，已撤回这一笔。请预览或撤销后再写。', true)
    return
  }
  stroke.push([x, y])
  line(prev, [x, y])
}

canvas.addEventListener('pointermove', event => {
  if (event.pointerId !== active) return
  for (const sample of event.getCoalescedEvents?.() ?? []) move(sample)
  move(event)
})
canvas.addEventListener('pointerup', event => {
  move(event)
  end(event)
})
canvas.addEventListener('pointercancel', event => end(event, true))
canvas.addEventListener('lostpointercapture', event => end(event, true))
main.addEventListener('change', event => {
  const input = event.target
  if (!(input instanceof HTMLInputElement) || state !== 'editing') return
  if (input.name === 'color') drawing.color = input.value as Signature['color']
  if (input.name === 'width') drawing.width = Number(input.value)
  redraw()
})
clear.addEventListener('click', () => {
  cleared = drawing.strokes
  drawing.strokes = []
  redraw()
})
undo.addEventListener('click', () => {
  if (drawing.strokes.length) drawing.strokes.pop()
  else {
    drawing.strokes = cleared
    cleared = []
  }
  redraw()
})
document.addEventListener('keydown', event => {
  if (state === 'editing' && (event.metaKey || event.ctrlKey) && !event.shiftKey && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    undo.click()
  }
})

function mode(review: boolean) {
  state = review ? 'preview' : 'editing'
  byId('edit').hidden = next.hidden = review
  byId('review').hidden = back.hidden = confirm.hidden = !review
}

next.addEventListener('click', () => {
  const { width, height, pixels } = renderInk(drawing)
  preview.width = width
  preview.height = height
  preview.getContext('2d')!.putImageData(new ImageData(pixels, width, height), 0, 0)
  approvedPreview = new TextEncoder().encode(JSON.stringify(drawing))
  byId('size').textContent = width + ' × ' + height + ' px · PNG'
  mode(true)
  hint('方格代表透明区域。此操作只保存图片，不会自动签署文档。')
  back.focus()
})
back.addEventListener('click', () => {
  approvedPreview = undefined
  mode(false)
  refresh()
  next.focus()
})

function finish(title: string, message: string) {
  if (state === 'closed') return
  state = 'closed'
  active = null
  approvedPreview = undefined
  cleared = drawing.strokes = []
  canvas.width = preview.width = 0
  const section = document.createElement('section')
  section.className = 'finished'
  section.setAttribute('role', 'status')
  const heading = document.createElement('h2')
  heading.textContent = title
  const detail = document.createElement('p')
  detail.textContent = message
  section.append(heading, detail)
  main.replaceChildren(main.querySelector('header')!, section)
}

confirm.addEventListener('click', async () => {
  if (state !== 'preview' || !approvedPreview) return
  state = 'saving'
  discard.disabled = back.disabled = confirm.disabled = true
  hint('正在保存签章…')
  try {
    await submit(approvedPreview)
    finish('签章已提交', '可以关闭此页，回到 DesireCore 查看保存结果。')
  } catch {
    finish('未能确认保存结果', '请关闭此页并回到 DesireCore 核对结果。')
  }
})
discard.addEventListener('click', async () => {
  if (state !== 'editing' && state !== 'preview') return
  finish('已取消', '本次笔迹已清除，可以关闭此页。')
  try { await cancel() } catch { /* 本地已丢弃，离线时请求由宿主超时收尾。 */ }
})
window.addEventListener('capture-expired', () => finish('请求已结束', '请回到 DesireCore 查看结果或重新发起请求。'))
redraw()
