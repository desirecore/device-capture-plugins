import { maxSeconds } from './wave'

const mic = '<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-width="1.9" aria-hidden="true"><rect x="8.5" y="2" width="7" height="13" rx="3.5"/><path d="M5 10v1a7 7 0 0 0 14 0v-1M12 18v4m-4 0h8"/></svg>'

export function clock(seconds: number) {
  return [Math.floor(seconds / 60), Math.floor(seconds % 60)].map(n => String(n).padStart(2, '0')).join(':')
}

export function mount() {
  document.documentElement.lang = 'zh-CN'
  document.title = '麦克风输入'
  document.body.innerHTML = `
    <style>
      *{box-sizing:border-box}
      [hidden]{display:none!important}
      body{margin:0;min-height:100vh;background:#f4f6fa;color:#162338;display:grid;place-items:center;
        font:15px/1.55 system-ui,"PingFang SC","Microsoft YaHei",sans-serif}
      main{width:min(560px,100%);padding:24px 16px}
      article{background:white;border:1px solid #e4e8ef;border-radius:24px;padding:clamp(18px,5vw,32px);box-shadow:0 14px 42px #243c640c}
      header,.row,.buttons,button,.icon{display:flex;align-items:center;gap:12px}
      h1{margin:0;font-size:24px;font-weight:650;letter-spacing:.02em}
      .icon{color:#1460d2;background:#eaf2ff;border-radius:15px;width:52px;height:52px;justify-content:center}
      small{display:block;font-size:13px;font-weight:600;letter-spacing:.02em;color:#536583}
      label{display:block;font-size:14px;margin:24px 0 7px;font-weight:600}
      button,select{min-height:44px;color:#273750;background:#fff;border:1px solid #ccd4e2;
        border-radius:11px;font:inherit;padding:8px 12px;cursor:pointer}
      select{min-width:0;flex:1;text-overflow:ellipsis}
      button{justify-content:center;font-size:14px;font-weight:600;white-space:nowrap}
      button:hover{background:#f0f5fa}
      button:disabled,select:disabled{opacity:.55;cursor:default}
      :focus-visible{outline:3px solid #658ce1;outline-offset:3px}
      section{margin:20px 0 14px;padding:20px;border-radius:17px;text-align:center;background:#f5f8fe}
      #state{font-size:14px;font-weight:600;color:#405778}
      #time{font-weight:650;font-size:40px;letter-spacing:.04em;line-height:1.4;font-variant-numeric:tabular-nums}
      #limit{font-size:14px;color:#657590}
      .bars{height:68px;display:flex;gap:4px;align-items:center;margin:12px 0}
      .bars span{height:4px;border-radius:4px;background:#aec5ec;flex:1 1 0;transition:height 72ms ease-out}
      [data-phase=recording] .bars span{background:#2873ed}
      [data-phase=recording] #state{color:#ad282b}
      [data-phase=recording] #state::before{display:inline-block;content:"";width:9px;height:9px;background:#cb3b3f;border-radius:50%;margin-right:7px}
      audio{width:100%;display:block;margin:16px 0 8px}
      #hint{font-size:14px;color:#495e7c;overflow-wrap:anywhere;min-height:1.55em;margin:0}
      #hint.error{color:#a42524}
      .buttons{margin-top:20px;gap:10px;flex-wrap:wrap}
      .buttons button{flex-grow:1;min-height:46px}
      button.primary{background:#155fd4;color:white;border-color:transparent;flex-grow:3;font-size:15px}
      button.primary:hover{background:#0c4cb3}
      button#stop{background:#bc3439}
      button#stop:hover{background:#9e272d}
      button#stop::before{content:"";width:12px;height:12px;border-radius:3px;background:currentColor}
      footer{text-align:center;font-size:13px;color:#566780;padding:15px 6px 0}
      @media(max-width:380px){.bars{gap:2px}.row,.buttons{gap:7px}button,select{padding:8px}.buttons button{font-size:14px}}
      @media(prefers-reduced-motion:reduce){.bars span{transition:none}}
    </style>
    <main>
      <article>
        <header>
          <div class="icon">${mic}</div>
          <div><small>DesireCore</small><h1>麦克风输入</h1></div>
        </header>
        <div id="device-row">
          <label for="device">输入设备</label>
          <div class="row">
            <select id="device"><option value="">系统默认麦克风</option></select>
            <button id="refresh" title="请求麦克风权限并刷新设备列表">刷新设备</button>
          </div>
        </div>
        <section>
          <div id="state" aria-live="polite">准备录音</div>
          <div><span id="time">00:00</span> <span id="limit">/ ${clock(maxSeconds)}</span></div>
          <div class="bars" aria-hidden="true"></div>
          <audio id="player" controls preload="metadata" hidden aria-label="试听本次录音"></audio>
          <small>WAV · 16 kHz · 单声道</small>
        </section>
        <p id="hint" role="status"></p>
        <div class="buttons">
          <button id="cancel">取消</button>
          <button id="start" class="primary">开始录音</button>
          <button id="stop" class="primary" hidden>停止录音</button>
          <button id="retry" hidden>重新录音</button>
          <button id="confirm" class="primary" hidden>确认提交</button>
        </div>
      </article>
      <footer>录音仅在此页试听，确认后交给本机 DesireCore。取消会丢弃本次录音。</footer>
    </main>
  `
  const meter = document.querySelector<HTMLElement>('.bars')!
  const bars = Array.from({ length: 48 }, () => meter.appendChild(document.createElement('span')))
  const button = (id: string) => document.querySelector<HTMLButtonElement>('#' + id)!
  return {
    deviceRow: document.querySelector<HTMLElement>('#device-row')!,
    device: document.querySelector<HTMLSelectElement>('#device')!,
    player: document.querySelector<HTMLAudioElement>('#player')!,
    hint: document.querySelector<HTMLElement>('#hint')!,
    state: document.querySelector<HTMLElement>('#state')!,
    time: document.querySelector<HTMLElement>('#time')!,
    start: button('start'), stop: button('stop'), confirm: button('confirm'),
    retry: button('retry'), cancel: button('cancel'), refresh: button('refresh'),
    meter, bars, footer: document.querySelector<HTMLElement>('footer')!,
  }
}
