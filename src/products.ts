/** 每款只打入自己的页面、校验逻辑与工具名。安装版本由根 package.json 给出。 */
export const products = [
  {
    kind: 'camera', id: 'camera-capture', name: '摄像头采集', tool: 'capture_photo',
    action: '拍一张照片', extension: 'jpg', limit: 12 * 1024 * 1024,
    purpose: '打开本机摄像头页面，用户选择设备、预览并确认后将一张 JPEG 照片保存到会话工作目录。不采集声音。',
  },
  {
    kind: 'signature', id: 'handwritten-signature', name: '手写签章', tool: 'draw_signature',
    action: '画一个测试签名', extension: 'png', limit: 1024 * 1024,
    purpose: '打开本机手绘签章页面，用户绘制、预览并确认后将透明 PNG 保存到会话工作目录。只生成笔迹图片，不签署文件、不验证身份。',
  },
  {
    kind: 'microphone', id: 'microphone-input', name: '麦克风输入', tool: 'record_audio',
    action: '录一段声音', extension: 'wav', limit: 1_920_044,
    purpose: '打开本机麦克风接入页面，用户主动录音、试听并确认后将最长 60 秒的单声道 WAV 保存到会话工作目录。不转写。',
  },
] as const
export type Product = typeof products[number]
export type Validate = (bytes: Buffer) => { data: Buffer; details: Record<string, number | string> }
