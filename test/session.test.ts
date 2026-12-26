import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, mkdirSync, renameSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { capture } from '../src/session'
import { products } from '../src/products'
import { validate } from '../src/signature/validate'
import { destinationFor } from '../src/files'

const ink = JSON.stringify({ color: 'black', width: 8, strokes: [[[180, 120], [320, 180], [220, 350]]] })
const product = products[1]

function workspace(t: test.TestContext) {
  const cwd = mkdtempSync(join(tmpdir(), 'capture-test-'))
  t.after(() => rmSync(cwd, { recursive: true, force: true }))
  return { cwd, meta: { 'com.desirecore/workdir': { schemaVersion: 1, cwd } } }
}

async function start(t: test.TestContext, duration = 8000) {
  const { cwd, meta } = workspace(t)
  const controller = new AbortController()
  t.after(() => controller.abort())
  const opened = Promise.withResolvers<URL>()
  const result = capture({
    product, validate, script: '/* test */', open: async url => opened.resolve(new URL(url)),
  }, meta, controller.signal, duration)
  result.catch(() => {})
  const { origin, hash, pathname } = await opened.promise
  assert.equal(pathname, '/')
  assert.match(origin, /^http:\/\/127\.0\.0\.1:\d+$/)
  assert.match(hash, /^#[\da-f]{64}$/)
  const post = (path: string, body?: string, headers = {}) => fetch(origin + '/' + path, {
    method: 'POST', body, headers: {
      'X-Capture-Key': hash.slice(1), 'Content-Type': 'application/octet-stream', Origin: origin, ...headers,
    },
  })
  return { cwd, post, origin, key: hash.slice(1), result, controller }
}

test('回环凭据不会进入 HTML；拒绝跨来源、错凭据、非法类型及损坏的输入', async t => {
  const { origin, post, controller, cwd, result } = await start(t)
  const response = await fetch(origin)
  assert.equal(response.headers.get('Cache-Control'), 'no-store')
  assert.match(response.headers.get('Content-Security-Policy')!, /frame-ancestors 'none'/)
  assert.doesNotMatch(await response.text(), /[0-9a-f]{64}/)
  assert.equal((await post('confirm', ink, { Origin: 'https://unrelated.invalid' })).status, 403)
  assert.equal((await post('confirm', ink, { 'X-Capture-Key': 'wrong' })).status, 403)
  assert.equal((await post('confirm', ink, { 'Content-Type': 'text/plain' })).status, 415)
  assert.equal((await post('confirm', 'x'.repeat(product.limit + 1))).status, 413)
  assert.deepEqual(readdirSync(cwd), [])
  controller.abort()
  await assert.rejects(result, /会话已取消/)
})

test('确认前无文件，仅写一份 PNG，回执与磁盘一致', async t => {
  const { post, cwd, result } = await start(t)
  const planned = (await (await post('status')).json()).destination
  assert.deepEqual(readdirSync(cwd), [])
  assert.equal((await post('confirm', ink)).status, 204)
  const receipt = await result
  assert.equal(receipt.path, planned)
  const bytes = readFileSync(planned)
  assert.equal(bytes.subarray(1, 4).toString(), 'PNG')
  assert.equal(receipt.sha256, createHash('sha256').update(bytes).digest('hex'))
  assert.equal(receipt.size, bytes.length)
  await post('confirm', ink).then(r => assert(!r.ok), () => {})
  assert.equal(readdirSync(cwd).length, 1)
})

test('不同调用的凭据互不通用，用户取消无文件', async t => {
  const a = await start(t)
  const b = await start(t)
  assert.notEqual(a.origin, b.origin)
  assert.equal((await a.post('confirm', ink, { 'X-Capture-Key': b.key })).status, 403)
  const pending = await a.post('status')
  assert.equal(pending.status, 200)
  assert.equal((await a.post('cancel')).status, 204)
  await assert.rejects(a.result, /取消/)
  assert.equal((await b.post('confirm', ink)).status, 204)
  await b.result
  assert.deepEqual(readdirSync(a.cwd), [])
})

test('格式校验失败立即结束调用，不等待浏览器关闭', async t => {
  const { post, result, cwd } = await start(t)
  assert.equal((await post('confirm', '{}')).status, 422)
  await assert.rejects(result, /格式无效/)
  assert.deepEqual(readdirSync(cwd), [])
})

test('超时不生成文件', async t => {
  const { result, cwd } = await start(t, 75)
  await assert.rejects(result, /超时/)
  assert.deepEqual(readdirSync(cwd), [])
})

test('缺失工作目录、目录被替换或输出已存在时不覆盖文件', t => {
  assert.throws(() => destinationFor(product, {}), /工作目录/)
  const { cwd, meta } = workspace(t)
  const target = destinationFor(product, meta)
  writeFileSync(target.destination, 'existing')
  assert.throws(() => target.save(Buffer.from('test')), { code: 'EEXIST' })
  assert.equal(readFileSync(target.destination, 'utf8'), 'existing')
  const second = destinationFor(product, meta)
  renameSync(cwd, cwd + '-moved')
  t.after(() => rmSync(cwd + '-moved', { recursive: true, force: true }))
  mkdirSync(cwd)
  assert.throws(() => second.save(Buffer.from('test')), /发生变化/)
  assert.deepEqual(readdirSync(cwd), [])
})
