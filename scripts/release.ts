import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { build } from 'esbuild'
import { zipSync } from 'fflate'
import { products } from '../src/products'

const root = resolve(import.meta.dirname, '..')
const out = join(root, 'dist')
const git = (...args: string[]) => execFileSync('git', args, { cwd: root, encoding: 'utf8' }).trim()
const commit = git('status', '--porcelain') ? null : git('rev-parse', 'HEAD')
if (!commit && process.argv.includes('--publishable')) throw new Error('请先提交所有待发布源码。')
const version = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
const json = (v: unknown) => Buffer.from(JSON.stringify(v, null, 2) + '\n')
const sha256 = (value: Uint8Array) => createHash('sha256').update(value).digest('hex')
mkdirSync(out, { recursive: true })

async function bundle(contents: string, browser: boolean) {
  const result = await build({
    stdin: { contents, resolveDir: root, loader: 'ts' }, write: false, bundle: true,
    platform: browser ? 'browser' : 'node', format: browser ? 'iife' : 'esm',
    target: browser ? 'es2022' : 'node22', charset: 'utf8', legalComments: 'inline', absWorkingDir: root,
  })
  return Buffer.from(result.outputFiles[0].contents)
}

for (const p of products) {
  const contents: Record<string, Buffer> = {}
  contents['capture.js'] = await bundle(`import { boot } from './src/client'
    void boot(() => import('./src/${p.kind}/browser'))`, true)
  contents['server.mjs'] = await bundle(`import { serve } from './src/mcp'
    import { openBrowser } from './src/opener'
    import { validate } from './src/${p.kind}/validate'
    import { readFileSync } from 'node:fs'
    const script = readFileSync(new URL('./capture.js', import.meta.url), 'utf8')
    serve({ product: ${JSON.stringify(p)}, script, validate, open: openBrowser }, ${JSON.stringify(version)})`, false)
  contents['runtime.json'] = json({
    protocol: 'mcp', serviceRef: p.id, tools: [],
    launch: { transport: 'stdio', command: 'node', args: ['server.mjs'] },
  })
  contents['tools.json'] = json({
    point: 'tools', serviceRef: p.id, toolNames: [p.tool], workdirContext: 'mcp-meta-v1',
  })
  const ref = (path: string) => ({ path, sha256: sha256(contents[path]) })
  const definition = {
    id: p.id, name: p.name, productKind: 'plugin', version, entrypoints: [],
    icon: { camera: 'image', signature: 'shapes', microphone: 'audio-lines' }[p.kind],
    iconLetter: { camera: '拍', signature: '签', microphone: '录' }[p.kind],
    placementPolicy: { showInMyApps: false, allowNavPin: false, allowAgentBinding: false },
    extension: {
      apiVersion: '1.0.0', hosts: ['agent-service'],
      runtime: { kind: 'service', protocol: 'mcp', descriptorRef: ref('runtime.json') },
      contributes: [{ id: p.kind, point: 'tools', contractVersion: 1, definitionRef: ref('tools.json') }],
    },
  }
  contents['app.json'] = json(definition)
  contents.LICENSE = readFileSync(join(root, 'LICENSE'))
  contents['install.md'] = Buffer.from(`# ${p.name}

1. 在开源市场选择「交给 Agent 安装」及运行当前服务的本机。核对固定版本、ZIP 摘要和应用清单，通过 AppAuthoring 准备、提交并核验发行包。不需要安装 npm 依赖。
2. 在「应用 → 插件」中启用。需要本机桌面环境、Node.js 22.12+ 和现代默认浏览器。Linux 需要 xdg-open。
3. 选定可写的会话工作目录，告诉智能体「请使用${p.name}插件让我${p.action}」。工具名为 ${p.tool}，无参数。
4. ${p.purpose} 确认前请核对选择的目录是否共享或同步。取消不保存。拒绝权限时请检查系统及站点设置，再重新发起。
5. 用户确认后，智能体可访问保存的文件。停用或卸载插件不会删除已经保存的文件。
`)
  const files = Object.keys(contents).sort().map(path => ({
    path, size: contents[path].length, sha256: sha256(contents[path]),
    role: path === 'LICENSE' ? 'license' : path.endsWith('.md') ? 'documentation' : 'runtime',
  }))
  contents['app-release.json'] = json({
    schemaVersion: 1, canonicalization: 'app-release-c14n-v1', definition, files,
    delivery: { type: 'native-app', runtimeInstructionsPath: 'install.md' },
    source: commit ? { kind: 'git', commit } : { kind: 'worktree', sha256: sha256(json(files)) },
    supportedPlatforms: ['darwin', 'win32', 'linux'], minimumClientVersion: '10.0.226', requiredCapabilities: [],
  })
  const zip = zipSync(Object.fromEntries(Object.keys(contents).sort().map(name => [
    name, [contents[name], { mtime: new Date(2000, 0, 1), os: 0 }],
  ])), { level: 9 })
  const name = p.id + '-' + version + '.zip'
  writeFileSync(join(out, name), zip)
  writeFileSync(join(out, name + '.sha256'), sha256(zip) + '  ' + name + '\n')
  console.log(name, zip.byteLength, sha256(zip), commit ?? '本地草稿')
}
