import { crc32, deflateSync } from 'node:zlib'
import { renderInk } from './ink'

function chunk(type: 'IHDR' | 'IDAT' | 'IEND', data: Buffer) {
  const block = Buffer.alloc(data.length + 12)
  block.writeUInt32BE(data.length, 0)
  block.write(type, 4, 'ascii')
  data.copy(block, 8)
  block.writeUInt32BE(crc32(block.subarray(4, -4)), block.length - 4)
  return block
}

/** 只接收笔迹，完全由本机重新生成 PNG。没有页面背景、文字、路径或附加元数据。 */
export function validate(bytes: Buffer): { data: Buffer; details: Record<string, number | string> } {
  if (bytes.length > 1024 * 1024) throw new Error('签章笔迹超出大小限制')
  const { width, height, pixels, strokes } = renderInk(JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes)))
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header[8] = 8 // 每个通道 8 位
  header[9] = 6 // RGBA
  const stride = width * 4
  const rows = Buffer.alloc((stride + 1) * height)
  for (let y = 0; y < height; y++) {
    // 每行首字节为 0（不滤波）。
    rows.set(pixels.subarray(y * stride, (y + 1) * stride), y * (stride + 1) + 1)
  }
  const data = Buffer.concat([
    Buffer.from('89504e470d0a1a0a', 'hex'),
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows)),
    chunk('IEND', Buffer.alloc(0)),
  ])
  return { data, details: { width, height, strokes } }
}
