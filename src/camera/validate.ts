import type { Buffer } from 'node:buffer'

/** 与浏览器拍照和回环上传使用同一上限。 */
export const maxPhotoBytes = 12 * 1024 * 1024
export const maxEdge = 4096

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('照片的 JPEG 结构无效，请重新拍照。')
}

/** 仅接受画布导出的 8 位单帧基线 JPEG，不尝试解码像素或修复损坏的图片。 */
export function validate(bytes: Buffer): { data: Buffer; details: Record<string, number | string> } {
  if (bytes.length > maxPhotoBytes) throw new Error('照片超过 12 MiB，请降低分辨率。')
  check(bytes.length >= 4 && bytes.readUInt16BE(0) === 0xffd8)
  const quantization = new Set<number>()
  const huffman = new Set<number>()
  const components = new Map<number, number>()
  let width = 0
  let height = 0
  let cursor = 2
  // 对段数也设限，避免大量空段占用主线程。
  for (let count = 0; count < 128; count++) {
    check(bytes[cursor++] === 0xff)
    while (bytes[cursor] === 0xff) cursor++
    check(cursor + 3 <= bytes.length)
    const marker = bytes[cursor++]
    const length = bytes.readUInt16BE(cursor)
    const end = cursor + length
    check(length >= 2 && end <= bytes.length)
    const payload = bytes.subarray(cursor + 2, end)
    cursor = end

    if (marker >= 0xe0 && marker <= 0xef) continue // JFIF、ICC 等应用段
    if (marker === 0xdb) {
      // 8 位量化表每张含一字节表号和 64 个非零系数。
      check(payload.length > 0 && payload.length % 65 === 0)
      for (let i = 0; i < payload.length; i += 65) {
        check(payload[i] <= 3 && !payload.subarray(i + 1, i + 65).includes(0))
        quantization.add(payload[i])
      }
    } else if (marker === 0xc4) {
      readHuffmanTables(payload, huffman)
    } else if (marker === 0xc0) {
      check(!components.size && payload.length >= 6 && payload[0] === 8)
      height = payload.readUInt16BE(1)
      width = payload.readUInt16BE(3)
      check(width > 0 && height > 0 && width <= maxEdge && height <= maxEdge)
      const channels = payload[5]
      check((channels === 1 || channels === 3) && payload.length === 6 + channels * 3)
      for (let i = 6; i < payload.length; i += 3) {
        check(!components.has(payload[i]) && [0x11, 0x12, 0x21, 0x22].includes(payload[i + 1]))
        components.set(payload[i], payload[i + 2])
      }
    } else if (marker === 0xda) {
      check(components.size && payload[0] === components.size && payload.length === components.size * 2 + 4)
      for (let i = 1; i < payload.length - 3; i += 2) {
        const table = components.get(payload[i])
        check(table !== undefined && quantization.has(table))
        components.delete(payload[i])
        check(huffman.has(payload[i + 1] >> 4) && huffman.has(0x10 | (payload[i + 1] & 15)))
      }
      check(payload.at(-3) === 0 && payload.at(-2) === 63 && payload.at(-1) === 0)
      checkScan(bytes, cursor)
      return { data: bytes, details: { width, height } }
    } else {
      check(false)
    }
  }
  throw new Error('照片的 JPEG 段数过多。')
}

function readHuffmanTables(payload: Buffer, tables: Set<number>) {
  let i = 0
  check(payload.length >= 18)
  while (i < payload.length) {
    check(i + 17 <= payload.length)
    const id = payload[i++]
    check(id === 0 || id === 1 || id === 0x10 || id === 0x11)
    let size = 0
    let slots = 1
    for (let n = 0; n < 16; n++) {
      const codes = payload[i++]
      slots = slots * 2 - codes
      check(slots > 0)
      size += codes
    }
    check(size > 0 && size <= 256 && i + size <= payload.length)
    tables.add(id)
    i += size
  }
}

// 画布默认输出连续扫描，段内的 FF 必须转义。拒绝嵌套图片、截断和尾随数据。
function checkScan(bytes: Buffer, start: number) {
  const end = bytes.length - 2
  check(start < end && bytes.readUInt16BE(end) === 0xffd9)
  for (let i = start; i < end; i++) {
    if (bytes[i] === 0xff) check(bytes[++i] === 0)
  }
}
