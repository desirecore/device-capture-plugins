/** 使用固定坐标系，窗口变化不会改变已签笔迹。所有限制由浏览器与服务端共用。 */
export const paper = { width: 1440, height: 600, maxStrokes: 160, maxPoints: 12_000, maxLength: 65_536 }
export const inks = {
  black: { name: '墨黑', rgb: [25, 32, 44] },
  blue: { name: '蓝墨', rgb: [22, 66, 164] },
  red: { name: '朱红', rgb: [183, 38, 32] },
}
export const widths = [4, 8, 12]
export type Point = [number, number]
export type Signature = { color: keyof typeof inks; width: number; strokes: Point[][] }

function invalid(): never {
  throw new Error('签章笔迹格式无效')
}

export function checkInk(input: unknown) {
  if (!input || typeof input !== 'object' || Object.keys(input).length !== 3) invalid()
  const { color, width, strokes } = input as Signature
  if (typeof color !== 'string' || !Object.hasOwn(inks, color) || !widths.includes(width)) invalid()
  if (!Array.isArray(strokes) || strokes.length > paper.maxStrokes) invalid()
  let left = paper.width, top = paper.height, right = 0, bottom = 0
  let count = 0, length = 0
  for (const stroke of strokes) {
    if (!Array.isArray(stroke) || !stroke.length || count + stroke.length > paper.maxPoints) invalid()
    count += stroke.length
    let prev: Point | undefined
    for (const point of stroke) {
      if (!Array.isArray(point) || point.length !== 2) invalid()
      const [x, y] = point
      if (!Number.isInteger(x) || x < 0 || x >= paper.width ||
          !Number.isInteger(y) || y < 0 || y >= paper.height) invalid()
      left = Math.min(x, left)
      top = Math.min(y, top)
      right = Math.max(x, right)
      bottom = Math.max(y, bottom)
      if (prev) length += Math.hypot(x - prev[0], y - prev[1])
      prev = point
    }
  }
  if (length > paper.maxLength) throw new Error('笔迹过长，请撤销部分笔画或重新书写。')
  if (length < 6 || Math.max(right - left, bottom - top) < 4) throw new Error('请先在签名区书写。')
  return { color, width, strokes, left, right, top, bottom }
}

/** 沿折线以不超过一个像素的间距落圆笔，边缘保留覆盖率，重叠处取最大值。 */
export function renderInk(input: unknown) {
  const ink = checkInk(input)
  const radius = ink.width / 2
  const pad = 20 + radius
  const width = ink.right - ink.left + 1 + pad * 2
  const height = ink.bottom - ink.top + 1 + pad * 2
  const pixels = new Uint8ClampedArray(width * height * 4)
  const [red, green, blue] = inks[ink.color].rgb
  function dab(x: number, y: number) {
    const cx = x - ink.left + pad
    const cy = y - ink.top + pad
    for (let row = Math.floor(cy) - radius; row <= Math.ceil(cy) + radius; row++) {
      for (let col = Math.floor(cx) - radius; col <= Math.ceil(cx) + radius; col++) {
        const coverage = radius + 0.5 - Math.sqrt((col - cx) ** 2 + (row - cy) ** 2)
        const i = 4 * (row * width + col)
        if (coverage * 255 <= pixels[i + 3]) continue
        pixels[i] = red
        pixels[i + 1] = green
        pixels[i + 2] = blue
        pixels[i + 3] = coverage * 255
      }
    }
  }
  for (const stroke of ink.strokes) {
    let [x, y] = stroke[0]
    dab(x, y)
    for (let i = 1; i < stroke.length; i++) {
      const [nextX, nextY] = stroke[i]
      const dx = nextX - x, dy = nextY - y
      const steps = Math.ceil(Math.hypot(dx, dy))
      for (let step = 1; step <= steps; step++) dab(x + dx * step / steps, y + dy * step / steps)
      x = nextX
      y = nextY
    }
  }
  return { width, height, pixels, strokes: ink.strokes.length }
}
