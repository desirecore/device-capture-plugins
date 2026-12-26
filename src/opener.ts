import { spawn } from 'node:child_process'
import { join } from 'node:path'

/** 仅传入服务端构造的回环 URL。通过系统默认浏览器申请权限，不调用 shell。 */
export function openBrowser(url: string): Promise<void> {
  if (!/^http:\/\/127\.0\.0\.1:\d+\/#[a-f0-9]{64}$/.test(url)) throw new Error('无效的本机地址。')
  const windows = process.platform === 'win32'
  const file = windows
    ? join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'rundll32.exe')
    : process.platform === 'darwin' ? '/usr/bin/open' : '/usr/bin/xdg-open'
  const args = windows ? ['url.dll,FileProtocolHandler', url] : [url]
  return new Promise((resolve, reject) => {
    const child = spawn(file, args, { stdio: 'ignore', windowsHide: true, detached: true })
    child.unref()
    // 某些 Linux 浏览器使 xdg-open 一直运行到窗口关闭。
    const timer = setTimeout(resolve, 3500)
    child.once('error', error => { clearTimeout(timer); reject(error) })
    child.once('exit', code => {
      clearTimeout(timer)
      if (code === 0) resolve()
      else reject(new Error('无法启动默认浏览器。'))
    })
  })
}
