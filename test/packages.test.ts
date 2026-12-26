import test from 'node:test'
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from 'node:fs'
import { once } from 'node:events'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createInterface } from 'node:readline'
import { createHash } from 'node:crypto'
import { unzipSync } from 'fflate'
import { products } from '../src/products'

const digest = (data: Uint8Array) => createHash('sha256').update(data).digest('hex')
const version = JSON.parse(readFileSync('package.json', 'utf8')).version
for (const p of products) {
  test(p.name + ' 发行包可脱离源码目录独立握手，仅登记目标工具', { timeout: 12_000 }, async t => {
    const cwd = mkdtempSync(join(tmpdir(), 'plugin-'))
    const files = unzipSync(readFileSync(`dist/${p.id}-${version}.zip`))
    const json = (path: string) => JSON.parse(Buffer.from(files[path]).toString())
    const manifest = json('app-release.json')
    assert.equal(manifest.definition.id, p.id)
    assert.deepEqual(manifest.definition, json('app.json'))
    assert.deepEqual(json('tools.json').toolNames, [p.tool])
    const { command, args } = json('runtime.json').launch
    assert.equal(command, 'node')
    for (const entry of manifest.files) {
      assert.match(entry.path, /^[A-Za-z0-9.-]+$/)
      assert.equal(entry.sha256, digest(files[entry.path]))
      assert.equal(entry.size, files[entry.path].length)
      writeFileSync(join(cwd, entry.path), files[entry.path])
    }
    const child = spawn(process.execPath, args, { cwd, stdio: 'pipe' })
    t.after(() => { child.kill(); rmSync(cwd, { recursive: true, force: true }) })
    const replies = createInterface({ input: child.stdout })[Symbol.asyncIterator]()
    let seq = 0
    async function rpc(method: string, params = {}) {
      child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: ++seq, method, params }) + '\n')
      const reply = JSON.parse((await replies.next()).value)
      assert.equal(reply.id, seq)
      return reply
    }
    const hello = (await rpc('initialize', { protocolVersion: '2025-11-25' })).result
    assert.equal(hello.serverInfo.name, p.id)
    assert.equal(hello.serverInfo.version, version)
    child.stdin.write('{"jsonrpc":"2.0","method":"notifications/initialized"}\n')
    const { tools } = (await rpc('tools/list')).result
    assert.deepEqual(tools.map((x: { name: string }) => x.name), [p.tool])
    assert.equal((await rpc('tools/call', { name: p.tool, arguments: { path: 'file' } })).error.code, -32602)
    const missing = await rpc('tools/call', { name: p.tool, arguments: {} })
    assert.equal(missing.result.isError, true)
    assert.match(missing.result.content[0].text, /工作目录/)
    const done = once(child, 'exit')
    child.stdin.end()
    assert.equal((await done)[0], 0)
  })
}
