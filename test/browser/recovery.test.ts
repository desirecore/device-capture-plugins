import assert from 'node:assert/strict'
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test, { after, before } from 'node:test'
import { unzipSync } from 'fflate'
import { chromium, type Browser, type Page } from 'playwright-core'
import { capture } from '../../src/session'
import { products, type Product } from '../../src/products'
import { validate as jpeg } from '../../src/camera/validate'
import { validate as png } from '../../src/signature/validate'
import { validate as wav } from '../../src/microphone/validate'

const version = JSON.parse(readFileSync('package.json', 'utf8')).version
let browser: Browser
before(async () => {
  browser = await chromium.launch({
    executablePath: process.env.CAPTURE_TEST_CHROMIUM,
    args: ['--use-fake-device-for-media-stream=device-count=2', '--use-fake-ui-for-media-stream', '--mute-audio'],
  })
})
after(async () => { await browser?.close() })

async function start(t: test.TestContext, kind: Product['kind'], viewport = { width: 960, height: 820 }) {
  const product = products.find(p => p.kind === kind)!
  const cwd = mkdtempSync(join(tmpdir(), 'capture-ui-'))
  const context = await browser.newContext({ viewport })
  const page = await context.newPage()
  const controller = new AbortController()
  t.after(async () => {
    controller.abort()
    await context.close()
    chmodSync(cwd, 0o700)
    rmSync(cwd, { recursive: true, force: true })
  })
  page.setDefaultTimeout(8000)
  const files = unzipSync(readFileSync(`dist/${product.id}-${version}.zip`))
  const opened = Promise.withResolvers<string>()
  const result = capture({
    product, validate: { camera: jpeg, signature: png, microphone: wav }[kind],
    script: Buffer.from(files['capture.js']).toString(),
    open: async url => opened.resolve(url),
  }, { 'com.desirecore/workdir': { schemaVersion: 1, cwd } }, controller.signal, 30_000)
  result.catch(e => opened.reject(e))
  const url = await opened.promise
  await context.grantPermissions(kind === 'signature' ? [] : [kind], { origin: new URL(url).origin })
  await page.goto(url)
  await page.waitForSelector('#capture-destination')
  return { page, result, cwd }
}

async function draw(page: Page) {
  const b = (await page.locator('#paper').boundingBox())!
  await page.mouse.move(b.x + 44, b.y + 28)
  await page.mouse.down()
  await page.mouse.move(b.x + 60, b.y + 110, { steps: 8 })
  await page.mouse.up()
}

async function doublePress(page: Page, selector: string) {
  const { x, y, width, height } = (await page.locator(selector).boundingBox())!
  await page.mouse.dblclick(x + width / 2, y + height / 2, { delay: 60 })
}

test('预览签章的连击不会保存。再次独立确认才交付', async t => {
  const { page, cwd, result } = await start(t, 'signature')
  await draw(page)
  await doublePress(page, '#next')
  await page.waitForSelector('#confirm:enabled')
  assert.deepEqual(readdirSync(cwd), [])
  await page.click('#confirm')
  assert.match(String((await result).path), /\.png$/)
})

test('默认相机被占用时改选第二台，低窗口双击拍照不会写出或重拍', async t => {
  const { page, cwd, result } = await start(t, 'camera', { width: 1100, height: 440 })
  await page.evaluate(() => {
    const media = navigator.mediaDevices
    const get = media.getUserMedia.bind(media)
    media.getUserMedia = (constraints = {}) => {
      const id = typeof constraints.video === 'object' && constraints.video.deviceId
      if (!id) return Promise.reject(new DOMException('busy', 'NotReadableError'))
      return get(constraints)
    }
  })
  await page.click('#main')
  await page.waitForSelector('main[data-mode="error"]')
  await page.waitForFunction(() => document.querySelectorAll('#device option').length >= 3)
  await page.selectOption('#device', { index: 2 })
  await page.click('#main')
  await page.waitForSelector('main[data-mode="live"]')
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await doublePress(page, '#main')
  await page.waitForSelector('main[data-mode="review"] #main:enabled')
  assert.deepEqual(readdirSync(cwd), [])
  await page.click('#main')
  assert.match(String((await result).path), /\.jpg$/)
})

test('开始录音后的重复点击不误停，短暂失联停止设备并保留试听', async t => {
  const { page, cwd, result } = await start(t, 'microphone')
  const rect = (await page.locator('#start').boundingBox())!
  await page.click('#start')
  await page.waitForSelector('body[data-phase="recording"]')
  await page.waitForTimeout(250)
  await page.mouse.click(rect.x + rect.width / 2, rect.y + rect.height / 2)
  assert.equal(await page.locator('body').getAttribute('data-phase'), 'recording')
  await page.waitForSelector('#stop:enabled')
  await page.route('**/status', route => route.abort('connectionreset'), { times: 1 })
  await page.waitForSelector('body[data-phase="preview"] main:not([inert])')
  assert.deepEqual(readdirSync(cwd), [])
  await page.click('#confirm')
  assert.ok(Number((await result).durationMs) > 100)
})

test('持续失联会主动取消，页面关闭后不再占用工具', async t => {
  const { page, result, cwd } = await start(t, 'signature')
  await draw(page)
  await page.route('**/status', route => route.abort('connectionreset'))
  await page.waitForSelector('main[inert]')
  await page.close()
  await assert.rejects(result, /用户取消/)
  assert.deepEqual(readdirSync(cwd), [])
})

test('提交时只读可恢复，重新确认前无文件', {
  skip: process.platform === 'win32' || process.getuid?.() === 0,
}, async t => {
  const { page, result, cwd } = await start(t, 'signature')
  await draw(page)
  await page.click('#next')
  chmodSync(cwd, 0o555)
  await page.click('#confirm')
  await page.waitForSelector('#feedback.error')
  assert.deepEqual(readdirSync(cwd), [])
  chmodSync(cwd, 0o700)
  await page.click('#confirm')
  assert.match(String((await result).path), /\.png$/)
  assert.equal(readdirSync(cwd).length, 1)
})
