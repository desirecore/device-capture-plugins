import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import fs from 'node:fs'
import http from 'node:http'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import test from 'node:test'
import { validate } from '../src/microphone/validate'
import { encodeWave } from '../src/microphone/wave'
import { products } from '../src/products'
import { capture } from '../src/session'

const wave = encodeWave(new Float32Array(3200))
const prefix = Buffer.from(wave.subarray(0, 12))
const replacement = Buffer.from('other synthetic writer')
const microphone = products.find(product => product.kind === 'microphone')!

interface Faults {
  access?: 'EACCES'
  create?: 'EACCES' | 'EPERM'
  unlink?: 'EPERM'
  partialWrite?: 'short' | 'replaced'
}

function ioError(code: string) {
  return Object.assign(new Error('synthetic filesystem failure'), { code })
}

function simulatedWindows<T>(run: () => T): T {
  const original = Object.getOwnPropertyDescriptor(process, 'platform')!
  Object.defineProperty(process, 'platform', { ...original, value: 'win32' })
  try { return run() }
  finally { Object.defineProperty(process, 'platform', original) }
}

function fixture(t: test.TestContext, faults: Faults = {}) {
  const cwd = fs.realpathSync(fs.mkdtempSync(join(tmpdir(), 'capture-windows-')))
  const meta = { 'com.desirecore/workdir': { schemaVersion: 1, cwd } }
  const controller = new AbortController()
  const page = Promise.withResolvers<URL>()
  const open = t.mock.fn(async (address: string) => {
    const url = new URL(address)
    assert.match(url.origin, /^http:\/\/127\.0\.0\.1:\d+$/)
    page.resolve(url)
  })
  const checkAudio = t.mock.fn(validate)
  const server = t.mock.method(http, 'createServer')
  const accessModes: Array<number | undefined> = []
  const opens: { path: string; flags: string | number; mode: fs.Mode | null | undefined }[] = []
  const writes: string[] = []
  const unlinks: string[] = []
  let output: { path: string; fd: number; replaceAfterClose: boolean } | undefined
  const local = (path: unknown): path is string => typeof path === 'string' && dirname(path) === cwd
  const { accessSync, openSync, closeSync, writeFileSync, unlinkSync } = fs

  const access = t.mock.method(fs, 'accessSync', (path: fs.PathLike, mode?: number) => {
    if (path === cwd) {
      accessModes.push(mode)
      if (faults.access) throw ioError(faults.access)
    }
    accessSync(path, mode)
  })
  const fileOpen = t.mock.method(fs, 'openSync', (...args: Parameters<typeof openSync>) => {
    const [path, flags, mode] = args
    if (!local(path)) return openSync(...args)
    opens.push({ path, flags, mode })
    if (flags === 'wx' && faults.create) throw ioError(faults.create)
    const fd = openSync(...args)
    if (flags === 'wx') output = { path, fd, replaceAfterClose: false }
    return fd
  })
  const close = t.mock.method(fs, 'closeSync', (fd: number) => {
    const closing = output?.fd === fd ? output : undefined
    try { closeSync(fd) }
    finally { if (closing) output = undefined }
    if (!closing?.replaceAfterClose) return
    // 另一写入者在句柄关闭后替换路径，先于产品核对清理对象。
    fs.renameSync(closing.path, closing.path + '.partial')
    const replacementFd = openSync(closing.path, 'wx', 0o600)
    try { writeFileSync(replacementFd, replacement) }
    finally { closeSync(replacementFd) }
  })
  const write = t.mock.method(fs, 'writeFileSync', (...args: Parameters<typeof writeFileSync>) => {
    const [target] = args
    const current = typeof target === 'number' && output?.fd === target ? output : undefined
    const path = current?.path ?? target
    if (!local(path)) return writeFileSync(...args)
    writes.push(path)
    if (!current || !faults.partialWrite) return writeFileSync(...args)
    writeFileSync(target, prefix)
    current.replaceAfterClose = faults.partialWrite === 'replaced'
    throw ioError('ENOSPC')
  })
  const unlink = t.mock.method(fs, 'unlinkSync', (path: fs.PathLike) => {
    if (local(path)) {
      unlinks.push(path)
      if (faults.unlink) throw ioError(faults.unlink)
    }
    unlinkSync(path)
  })
  syncBuiltinESMExports()
  t.after(() => {
    controller.abort()
    for (const mocked of [access, fileOpen, close, write, unlink, server]) mocked.mock.restore()
    syncBuiltinESMExports()
    fs.rmSync(cwd, { recursive: true, force: true })
  })

  const begin = (timeout = 5000) => {
    const result = simulatedWindows(() => capture({
      product: microphone, script: '', validate: checkAudio, open,
    }, meta, controller.signal, timeout))
    void result.catch(() => {})
    return result
  }
  const post = async (route: 'status' | 'cancel' | 'confirm') => {
    const { origin, hash } = await page.promise
    return fetch(origin + '/' + route, {
      method: 'POST', redirect: 'error', body: route === 'confirm' ? wave : undefined,
      headers: { Origin: origin, 'x-capture-key': hash.slice(1), 'content-type': 'application/octet-stream' },
    })
  }
  const destination = async () => {
    const status = await post('status')
    assert.equal(status.status, 200)
    const { destination } = await status.json()
    assert.equal(dirname(destination), cwd)
    return String(destination)
  }
  return { cwd, begin, opened: page.promise, post, destination, accessModes, opens, writes, unlinks, open, checkAudio, server }
}

function assertNoWrites(f: ReturnType<typeof fixture>) {
  assert.deepEqual(f.accessModes, [fs.constants.W_OK | fs.constants.X_OK])
  assert.deepEqual(f.opens, [])
  assert.deepEqual(f.writes, [])
  assert.deepEqual(f.unlinks, [])
  assert.deepEqual(fs.readdirSync(f.cwd), [])
}

async function assertSavedOnce(f: ReturnType<typeof fixture>, planned: string, result: ReturnType<typeof capture>, attempts = 1) {
  assert.deepEqual(await result, {
    path: planned, size: wave.byteLength, sha256: createHash('sha256').update(wave).digest('hex'),
    sampleRate: 16_000, channels: 1, bitsPerSample: 16, durationMs: 200,
  })
  await f.post('confirm').then(response => assert.equal(response.ok, false), () => {})
  assert.deepEqual(f.opens, Array.from({ length: attempts }, () => ({ path: planned, flags: 'wx', mode: 0o600 })))
  assert.deepEqual(f.writes, [planned])
  assert.deepEqual(fs.readdirSync(f.cwd), [basename(planned)])
  assert.deepEqual(fs.readFileSync(planned), Buffer.from(wave))
}

for (const end of ['取消', '超时'] as const) {
  test(`Windows 无删除权限仍打开页面，未确认${end}时无写入`, async t => {
    const f = fixture(t, { unlink: 'EPERM' })
    const result = f.begin(end === '超时' ? 250 : undefined)
    await f.opened
    assert.equal(f.open.mock.callCount(), 1)
    assertNoWrites(f)
    if (end === '取消') assert.equal((await f.post('cancel')).status, 204)
    await assert.rejects(result, end === '取消' ? /用户取消/ : /超时/)
    assertNoWrites(f)
    assert.equal(f.checkAudio.mock.callCount(), 0)
  })
}

test('Windows 访问检查明确拒绝时不创建服务或打开页面', t => {
  const f = fixture(t, { access: 'EACCES' })
  assert.throws(f.begin, /无法写入会话工作目录/)
  assertNoWrites(f)
  assert.equal(f.server.mock.callCount(), 0)
  assert.equal(f.open.mock.callCount(), 0)
  assert.equal(f.checkAudio.mock.callCount(), 0)
})

test('Windows 允许创建但拒绝删除时，只在用户确认后排他保存一份', async t => {
  const f = fixture(t, { unlink: 'EPERM' })
  const result = f.begin()
  const planned = await f.destination()
  assertNoWrites(f)
  assert.equal((await f.post('confirm')).status, 204)
  await assertSavedOnce(f, planned, result)
  assert.deepEqual(f.unlinks, [])
})

test('Windows 最终创建的 EACCES 与 EPERM 返回 507，只接受再次明确确认', async t => {
  const faults: Faults = {}
  const f = fixture(t, faults)
  const result = f.begin()
  const planned = await f.destination()
  assertNoWrites(f)
  for (const code of ['EACCES', 'EPERM'] as const) {
    faults.create = code
    assert.equal((await f.post('confirm')).status, 507)
    assert.equal(await f.destination(), planned)
    assert.deepEqual(fs.readdirSync(f.cwd), [])
    assert.deepEqual(f.writes, [])
  }
  faults.create = undefined
  assert.equal(await f.destination(), planned)
  assert.equal(f.opens.length, 2)
  assert.deepEqual(f.writes, [])
  assert.equal((await f.post('confirm')).status, 204)
  await assertSavedOnce(f, planned, result, 3)
  assert.deepEqual(f.unlinks, [])
})

test('Windows 部分写入已清理时返回 507，用户可取消', async t => {
  const f = fixture(t, { partialWrite: 'short' })
  const result = f.begin()
  const planned = await f.destination()
  assertNoWrites(f)
  assert.equal((await f.post('confirm')).status, 507)
  assert.deepEqual(f.writes, [planned])
  assert.deepEqual(f.unlinks, [planned])
  assert.deepEqual(fs.readdirSync(f.cwd), [])
  assert.equal(await f.destination(), planned)
  assert.equal((await f.post('cancel')).status, 204)
  await assert.rejects(result, /用户取消/)
  assert.equal(f.opens.length, 1)
})

for (const fault of ['清理被拒', '路径已被替换'] as const) {
  test(`Windows 部分写入且${fault}时返回 500 终止，不承诺可重试`, async t => {
    const f = fixture(t, fault === '清理被拒'
      ? { partialWrite: 'short', unlink: 'EPERM' }
      : { partialWrite: 'replaced' })
    const result = f.begin()
    const planned = await f.destination()
    assertNoWrites(f)
    assert.equal((await f.post('confirm')).status, 500)
    await assert.rejects(result, /无法保存/)
    await f.post('confirm').then(response => assert.equal(response.ok, false), () => {})
    assert.deepEqual(f.opens, [{ path: planned, flags: 'wx', mode: 0o600 }])
    assert.deepEqual(f.writes, [planned])
    if (fault === '清理被拒') {
      assert.deepEqual(f.unlinks, [planned])
      assert.deepEqual(fs.readdirSync(f.cwd), [basename(planned)])
      assert.deepEqual(fs.readFileSync(planned), prefix)
    } else {
      assert.deepEqual(f.unlinks, [])
      assert.deepEqual(fs.readdirSync(f.cwd).sort(), [basename(planned), basename(planned) + '.partial'])
      assert.deepEqual(fs.readFileSync(planned), replacement)
      assert.deepEqual(fs.readFileSync(planned + '.partial'), prefix)
    }
  })
}
