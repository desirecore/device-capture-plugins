import { createHash, randomUUID } from 'node:crypto'
import {
  accessSync, closeSync, constants, fstatSync, fsyncSync, lstatSync, openSync, realpathSync,
  statSync, unlinkSync, writeFileSync,
} from 'node:fs'
import { isAbsolute, join } from 'node:path'
import type { Product } from './products'

/** 可证明尚未交付时，页面才能邀请用户重试。 */
export class SaveUnavailable extends Error {}

function requireWritable(root: string) {
  try {
    accessSync(root, constants.W_OK | constants.X_OK)
    // Windows 的 access 不检查目录 ACL，以独占创建的空文件探测实际权限，立即清理。
    if (process.platform === 'win32') {
      const path = join(root, '.capture-check-' + randomUUID())
      const fd = openSync(path, 'wx', 0o600)
      try { closeSync(fd) } finally { unlinkSync(path) }
    }
  } catch {
    throw new Error('无法写入会话工作目录，请检查权限或选择可写的目录。')
  }
}

function canRetry(error: unknown) {
  return ['ENOSPC', 'EDQUOT', 'EACCES', 'EPERM', 'EROFS', 'EBUSY', 'EMFILE', 'ENFILE']
    .includes((error as NodeJS.ErrnoException)?.code ?? '')
}

function writeExclusive(path: string, data: Buffer) {
  let fd: number
  try { fd = openSync(path, 'wx', 0o600) }
  catch (error) {
    if (canRetry(error)) throw new SaveUnavailable()
    throw error
  }
  const identity = (() => {
    try { return fstatSync(fd, { bigint: true }) }
    catch (error) { closeSync(fd); throw error }
  })()
  try {
    try {
      writeFileSync(fd, data)
      fsyncSync(fd)
      if (fstatSync(fd).size !== data.length) throw new Error('文件写入不完整。')
    } finally { closeSync(fd) }
  } catch (error) {
    // 文件被替换、无法确认归属或清理失败时，不能删除他人的文件或承诺可重试。
    const current = lstatSync(path, { bigint: true })
    if (!identity.ino || current.dev !== identity.dev || current.ino !== identity.ino) throw error
    unlinkSync(path)
    if (canRetry(error)) throw new SaveUnavailable()
    throw error
  }
}

/** 唯一目标来自宿主绑定，不接受模型路径。保存前再次确认仍是同一工作目录。 */
export function destinationFor(product: Product, meta: any) {
  const binding = meta?.['com.desirecore/workdir']
  if (binding?.schemaVersion !== 1 || typeof binding.cwd !== 'string' || !isAbsolute(binding.cwd)) {
    throw new Error('请先在本机会话中选择可写的工作目录。')
  }
  const root = realpathSync(binding.cwd)
  const identity = statSync(root, { bigint: true })
  if (!identity.isDirectory()) throw new Error('会话工作目录不可用。')
  requireWritable(root)
  const destination = join(root, `${product.id}-${randomUUID()}.${product.extension}`)
  return {
    destination,
    save(data: Buffer) {
      const current = statSync(root, { bigint: true })
      if (identity.dev !== current.dev || identity.ino !== current.ino || realpathSync(binding.cwd) !== root) {
        throw new Error('工作目录发生变化，请重新发起。')
      }
      const digest = createHash('sha256').update(data).digest('hex')
      writeExclusive(destination, data)
      return { path: destination, size: data.length, sha256: digest }
    },
  }
}
