import test from 'node:test'
import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { capture } from '../src/session'
import { products } from '../src/products'
import { validate } from '../src/signature/validate'

const readOnly = { skip: process.platform === 'win32' || process.getuid?.() === 0 }
function fixture(t: test.TestContext, lease = 2000) {
  const cwd = mkdtempSync(join(tmpdir(), 'capture-'))
  const controller = new AbortController()
  t.after(() => {
    controller.abort()
    chmodSync(cwd, 0o700)
    rmSync(cwd, { recursive: true, force: true })
  })
  const launch = Promise.withResolvers<URL>()
  const start = () => capture({
    product: products[1], script: '', validate,
    open: async url => launch.resolve(new URL(url)),
  }, { 'com.desirecore/workdir': { schemaVersion: 1, cwd } }, controller.signal, 5000, lease)
  const post = async (name: string, bytes?: string) => {
    const { origin, hash } = await launch.promise
    return fetch(origin + '/' + name, {
      method: 'POST', body: bytes,
      headers: { Origin: origin, 'x-capture-key': hash.slice(1), 'content-type': 'application/octet-stream' },
    })
  }
  return { cwd, start, post }
}

test('不可写目录在打开页面之前报错', readOnly, async t => {
  const { cwd, start } = fixture(t)
  chmodSync(cwd, 0o555)
  await assert.rejects(async () => start(), /写入|可写/)
  assert.deepEqual(readdirSync(cwd), [])
})
test('采集后临时写入失败，用户可在原请求中再次确认，未重放写入', readOnly, async t => {
  const { cwd, start, post } = fixture(t)
  const result = start()
  result.catch(() => {})
  const planned = (await (await post('status')).json()).destination
  const ink = JSON.stringify({ color: 'blue', width: 8, strokes: [[[100, 30], [185, 103]]] })
  chmodSync(cwd, 0o555)
  assert.equal((await post('confirm', ink)).status, 507)
  assert.deepEqual(readdirSync(cwd), [])
  chmodSync(cwd, 0o700)
  assert.equal((await (await post('status')).json()).destination, planned)
  assert.deepEqual(readdirSync(cwd), [])
  assert.equal((await post('confirm', ink)).status, 204)
  assert.equal((await result).path, planned)
  assert.equal(readdirSync(cwd).length, 1)
})
test('失联后回收请求，即使没有收到关页通知也能释放服务', async t => {
  const { cwd, start, post } = fixture(t, 600)
  const result = start()
  const ended = assert.rejects(result, /失去连接/)
  for (let n = 0; n < 4; n++) {
    assert.equal((await post('status')).status, 200)
    await new Promise(resolve => setTimeout(resolve, 200))
  }
  await ended
  assert.deepEqual(readdirSync(cwd), [])
})
