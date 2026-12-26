import { paper, type Point } from './ink'

type Bounds = Pick<DOMRectReadOnly, 'left' | 'top' | 'width' | 'height'>
type Pointer = Pick<PointerEvent, 'clientX' | 'clientY'>

/** 笔离开纸面时只画到线段和边界的第一个交点，直到再次按下才开始新笔。 */
export function sampleStroke(event: Pointer, rect: Bounds, previous?: Point): { point: Point; end: boolean } | undefined {
  if (!(rect.width > 0 && rect.height > 0)) return
  const x = (event.clientX - rect.left) * paper.width / rect.width
  const y = (event.clientY - rect.top) * paper.height / rect.height
  if (!Number.isFinite(x) || !Number.isFinite(y)) return
  const end = x < 0 || x >= paper.width || y < 0 || y >= paper.height
  if (end && !previous) return

  const [fromX, fromY] = previous ?? [x, y]
  let t = 1
  if (x < 0) t = Math.min(t, fromX / (fromX - x))
  if (y < 0) t = Math.min(t, fromY / (fromY - y))
  if (x >= paper.width) t = Math.min(t, (paper.width - 1 - fromX) / (x - fromX))
  if (y >= paper.height) t = Math.min(t, (paper.height - 1 - fromY) / (y - fromY))
  const point: Point = [
    Math.min(paper.width - 1, Math.max(0, Math.round(fromX + (x - fromX) * t))),
    Math.min(paper.height - 1, Math.max(0, Math.round(fromY + (y - fromY) * t))),
  ]
  return { point, end }
}
