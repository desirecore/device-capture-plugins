import { createHash, randomUUID } from 'node:crypto'
import { closeSync, fstatSync, fsyncSync, openSync, realpathSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { Product } from './products'

/** 唯一目标来自宿主绑定，不接受模型路径。保存前再次确认仍是同一工作目录。 */
export function destinationFor(product: Product, meta: any) {
  const binding = meta?.['com.desirecore/workdir']
  if (binding?.schemaVersion !== 1 || typeof binding.cwd !== 'string' || !isAbsolute(binding.cwd)) {
    throw new Error('请先在本机会话中选择可写的工作目录。')
  }
  const root = realpathSync(binding.cwd)
  const identity = statSync(root, { bigint: true })
  if (!identity.isDirectory()) throw new Error('会话工作目录不可用。')
  const destination = join(root, `${product.id}-${randomUUID()}.${product.extension}`)
  return {
    destination,
    save(data: Buffer) {
      const current = statSync(root, { bigint: true })
      if (identity.dev !== current.dev || identity.ino !== current.ino || realpathSync(binding.cwd) !== root) {
        throw new Error('工作目录发生变化，请重新发起。')
      }
      const digest = createHash('sha256').update(data).digest('hex')
      const fd = openSync(destination, 'wx', 0o600)
      try {
        writeFileSync(fd, data)
        fsyncSync(fd)
        if (fstatSync(fd).size !== data.length) throw new Error('文件写入不完整。')
      } catch (error) {
        try { unlinkSync(destination) } catch { /* 只尝试撤销本次新建文件 */ }
        throw error
      } finally { closeSync(fd) }
      return { path: destination, size: data.length, sha256: digest }
    },
  }
}
