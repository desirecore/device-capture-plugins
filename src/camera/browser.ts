import { cancel, submit } from '../client'
import { page } from './view'
import { maxEdge, maxPhotoBytes } from './validate'

document.title = '摄像头采集'
document.body.innerHTML = page
const get = <T extends HTMLElement = HTMLElement>(id: string) => document.getElementById(id) as T
const video = get<HTMLVideoElement>('video')
const preview = get<HTMLImageElement>('preview')
const device = get<HTMLSelectElement>('device')
const resolution = get<HTMLSelectElement>('resolution')
const mirror = get<HTMLInputElement>('mirror')
const main = get<HTMLButtonElement>('main')
const cancelButton = get<HTMLButtonElement>('cancel')
const retake = get<HTMLButtonElement>('retake')
const media = navigator.mediaDevices

type Phase = 'idle' | 'loading' | 'live' | 'review' | 'encoding' | 'saving' | 'error' | 'done'
let phase: Phase = 'idle'
let generation = 0
let stream: MediaStream | undefined
let photo: Blob | undefined
let photoURL = ''
let frameTimeout: number | undefined

function show(next: Phase, status: string, summary: string, button = '', heading = '', hint = '') {
  phase = next
  document.querySelector('main')!.dataset.mode = next
  get('heading').textContent = heading
  get('hint').textContent = hint
  get('status').textContent = status
  get('summary').textContent = summary
  get('size').textContent = ''
  get('actions').hidden = next === 'done'
  main.hidden = !button
  main.textContent = button
  cancelButton.disabled = next === 'saving'
  retake.hidden = next !== 'review'
  get('controls').hidden = next !== 'live' && !(next === 'error' && device.options.length)
  video.hidden = next !== 'live' && next !== 'loading'
  preview.hidden = next !== 'review' && next !== 'saving'
  get('placeholder').hidden = !heading
}

function disconnect() {
  clearTimeout(frameTimeout)
  stream?.getTracks().forEach(track => track.stop())
  stream = undefined
  video.pause()
  video.srcObject = null
}

function discard() {
  if (photoURL) URL.revokeObjectURL(photoURL)
  preview.removeAttribute('src')
  photoURL = ''
  photo = undefined
}

function finish(status: string, heading: string, hint = '可以关闭此页面。') {
  generation++
  disconnect()
  discard()
  show('done', status, '摄像头已关闭', '', heading, hint)
}

function fail(reason: string) {
  generation++
  disconnect()
  discard()
  show('error', '已关闭', '调整设备或设置后可以重试。', '重新打开', '无法继续拍照', reason)
}

function mediaError(error: unknown) {
  switch (error instanceof DOMException ? error.name : '') {
    case 'NotAllowedError': return '请在浏览器和系统设置中允许访问摄像头。'
    case 'NotFoundError': return '未找到可用摄像头，请检查设备连接。'
    case 'NotReadableError': return '摄像头可能被占用，请关闭其他使用它的程序。'
    case 'OverconstrainedError': return '所选设备或分辨率不可用，请重新选择或改用自动分辨率。'
    default: return '摄像头未能正常启动，请检查浏览器权限和设备。'
  }
}

async function refreshDevices() {
  const turn = generation
  const track = stream?.getVideoTracks()[0]
  const id = track?.getSettings().deviceId || device.value
  if (!media || (!track && !device.options.length)) return
  const list = await media.enumerateDevices().catch(() => [])
  if (turn !== generation) return
  const cameras = list.filter(item => item.kind === 'videoinput' && item.deviceId)
  device.replaceChildren()
  if (!id || !cameras.some(item => item.deviceId === id)) {
    device.add(new Option(track?.label || (id ? '已选摄像头离线' : '系统默认摄像头'), id))
  }
  cameras.forEach((item, i) => device.add(new Option(item.label || '摄像头 ' + (i + 1), item.deviceId)))
  device.value = id
}

function showDimensions() {
  if (phase === 'live') get('size').textContent = video.videoWidth + ' × ' + video.videoHeight
}

async function openCamera() {
  const turn = ++generation
  discard()
  disconnect()
  if (!media?.getUserMedia) return fail('当前浏览器不支持摄像头访问，请改用支持的浏览器。')
  show('loading', '正在打开', '请在浏览器中允许访问摄像头。', '', '正在等待画面')
  const id = device.value
  const [width, height] = resolution.value.split('x').map(Number)
  const constraints: MediaTrackConstraints = {}
  if (id) constraints.deviceId = { exact: id }
  if (width && height) {
    constraints.width = { exact: width }
    constraints.height = { exact: height }
    if ('resizeMode' in media.getSupportedConstraints()) Object.assign(constraints, { resizeMode: { exact: 'none' } })
  }
  try {
    const opened = await media.getUserMedia({ audio: false, video: Object.keys(constraints).length ? constraints : true })
    if (turn !== generation) {
      opened.getTracks().forEach(track => track.stop())
      return
    }
    stream = opened
    const track = opened.getVideoTracks()[0]
    if (!track || (id && track.getSettings().deviceId !== id)) {
      return fail('所选设备已不可用，请确认摄像头后重试。')
    }
    track.addEventListener('ended', () => {
      if (turn === generation && stream === opened) fail('摄像头已断开，请检查设备连接。')
    }, { once: true })
    frameTimeout = window.setTimeout(() => {
      if (turn === generation && stream === opened) fail('等待画面超时，请检查摄像头后重试。')
    }, 12000)
    void refreshDevices()
    video.muted = true
    video.srcObject = opened
    await video.play()
    if (turn !== generation) return
    clearTimeout(frameTimeout)
    if (!video.videoWidth || !video.videoHeight || track.readyState !== 'live') return fail('未收到摄像头画面。')
    if (width && (width !== video.videoWidth || height !== video.videoHeight)) {
      return fail('设备未提供指定分辨率，请改用其他分辨率。')
    }
    if (Math.max(video.videoWidth, video.videoHeight) > maxEdge) return fail('画面过大，请选择较低分辨率。')
    show('live', '实时预览', '镜像设置会同时应用于预览和保存的照片。', '拍照')
    showDimensions()
  } catch (error) {
    if (turn === generation) fail(mediaError(error))
  }
}

function takePhoto() {
  const turn = generation
  const width = video.videoWidth
  const height = video.videoHeight
  const track = stream?.getVideoTracks()[0]
  if (!track || track.readyState !== 'live' || track.muted || video.readyState < 2 || !width || !height) {
    return fail('摄像头已暂停或断开，请重新打开。')
  }
  if (Math.max(width, height) > maxEdge) return fail('画面过大，请选择较低分辨率。')
  try {
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const context = canvas.getContext('2d')
    if (!context) return fail('无法处理当前画面，请降低分辨率重试。')
    if (mirror.checked) context.setTransform(-1, 0, 0, 1, width, 0)
    context.drawImage(video, 0, 0)
    disconnect()
    show('encoding', '生成预览', '摄像头已关闭。', '', '正在生成照片')
    canvas.toBlob(blob => {
      if (turn !== generation) return
      if (!blob || blob.type !== 'image/jpeg' || !blob.size) return fail('无法生成 JPEG 照片，请重试。')
      if (blob.size > maxPhotoBytes) return fail('照片超过 12 MiB，请降低分辨率。')
      photo = blob
      photoURL = URL.createObjectURL(blob)
      preview.src = photoURL
      show('review', '待确认', '摄像头已关闭。请核对照片后确认。', '确认使用')
      get('size').textContent = width + ' × ' + height + ' · JPEG'
    }, 'image/jpeg', 0.92)
  } catch {
    fail('无法拍摄当前画面，请重新打开摄像头。')
  }
}

async function savePhoto(blob: Blob) {
  const turn = generation
  show('saving', '正在保存', '正在将照片交给本机 DesireCore。')
  try {
    const bytes = new Uint8Array(await blob.arrayBuffer())
    if (turn !== generation) return
    await submit(bytes)
    if (turn === generation) finish('已完成', '照片已保存')
  } catch {
    if (turn === generation) finish('提交失败', '无法确认保存结果', '请回到 DesireCore 查看本次请求的状态。')
  }
}

main.onclick = () => {
  if (phase === 'idle' || phase === 'error') void openCamera()
  else if (phase === 'live') takePhoto()
  else if (phase === 'review' && photo) void savePhoto(photo)
}
retake.onclick = () => { if (phase === 'review') void openCamera() }
cancelButton.onclick = async () => {
  if (phase === 'done' || phase === 'saving') return
  finish('已取消', '本次拍照已取消')
  try { await cancel() } catch { get('hint').textContent = '请回到 DesireCore 核对请求状态。' }
}
device.onchange = () => {
  resolution.value = ''
  if (phase === 'live') void openCamera()
}
resolution.onchange = () => { if (phase === 'live') void openCamera() }
mirror.onchange = () => { video.classList.toggle('flipped', mirror.checked) }
video.onresize = showDimensions
media?.addEventListener('devicechange', refreshDevices)
window.addEventListener('capture-expired', () => {
  if (phase !== 'done') finish('已结束', '本次请求已结束', '如需拍照，请回到 DesireCore 重新发起。')
})
window.addEventListener('pagehide', () => {
  if (phase !== 'done') finish('已结束', '本次请求已结束')
})
