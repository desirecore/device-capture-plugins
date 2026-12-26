import { inks, widths, paper } from './ink'

const icon = (d: string) => `<svg width="18" height="18" viewBox="0 0 24 24" fill="none"
  stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>`

export const pen = icon('M14 5l5 5 M3 21l5-1L21 7a2 2 0 0 0 0-3l-1-1a2 2 0 0 0-3 0L4 16z M13 21h8')
const clear = icon('M6 20L2 16a2 2 0 0 1 0-3L13 2a2 2 0 0 1 3 0l6 6a2 2 0 0 1 0 3l-9 9H6z M6.5 8.5l9 9 M13 20h9')
const undo = icon('M9 14l-6-5 6-5 M3 9h12a6 6 0 0 1 0 12H9')
const widthNames = ['细', '中', '粗']

export const screen = `
<header>
  <span class="badge">${pen}</span>
  <div><div class="brand">DesireCore</div><h1>手写签章</h1></div>
</header>
<section aria-label="签章编辑区">
  <div id="edit">
    <div class="bar">
      <div class="brush">
        <fieldset aria-label="墨水颜色">
          ${Object.entries(inks).map(([value, ink]) => `
            <label title="${ink.name}">
              <input type="radio" name="color" value="${value}" aria-label="${ink.name}" ${value === 'black' ? 'checked' : ''}>
              <span class="color" style="--ink: rgb(${ink.rgb.join(',')})"></span>
            </label>`).join('')}
        </fieldset>
        <fieldset aria-label="笔画粗细">
          ${widths.map((width, i) => `
            <label title="${widthNames[i]}">
              <input type="radio" name="width" value="${width}" aria-label="${widthNames[i]}" ${width === 8 ? 'checked' : ''}>
              <span class="line" style="--weight: ${width / 2}px"></span>
            </label>`).join('')}
        </fieldset>
      </div>
      <div class="tools">
        <button id="undo" aria-label="撤销" title="撤销" disabled>${undo}<span>撤销</span></button>
        <button id="clear" aria-label="清除" title="清除" disabled>${clear}<span>清除</span></button>
      </div>
    </div>
    <div class="sheet">
      <span id="guide">请在此处签名</span>
      <canvas id="paper" aria-label="签名区，可用鼠标、手写笔或手指书写"
        width="${paper.width}" height="${paper.height}"></canvas>
    </div>
  </div>
  <div id="review" hidden>
    <div class="bar">
      <strong tabindex="-1" id="preview-heading">签章预览</strong>
      <span id="size"></span>
      <button id="back">继续书写</button>
    </div>
    <div class="sheet checker"><canvas id="preview" aria-label="签章图片预览"></canvas></div>
  </div>
  <div id="feedback" role="status" aria-live="polite"></div>
  <footer>
    <button id="cancel">取消</button>
    <button id="next" class="primary" disabled>预览签章</button>
    <button id="confirm" class="primary" hidden>确认保存</button>
  </footer>
</section>`

export const styles = `
:root{font:15px/1.5 system-ui,-apple-system,"Segoe UI","PingFang SC","Microsoft YaHei",sans-serif;
 color:#1c2739;background:#f4f6fa;color-scheme:light}
*{box-sizing:border-box}
[hidden]{display:none!important}
body{margin:0 auto;padding:clamp(16px,5vh,60px) clamp(12px,4vw,44px) 26px;max-width:960px}
header,.bar,.brush,.tools,footer,fieldset,button,.badge,label,label span{display:flex;align-items:center}
header{gap:13px;margin:0 0 22px 2px}
.badge{width:48px;height:48px;border-radius:15px;color:#185cd7;background:#e0ebff;justify-content:center}
.badge svg{width:25px;height:25px}
.brand{font-weight:600;font-size:13px;color:#586b86}
h1{font-size:24px;line-height:1.3;margin:1px 0 0;font-weight:650}
section{background:white;border:1px solid #dee4ee;border-radius:20px;padding:8px 22px 18px;
 box-shadow:0 6px 25px rgba(32,56,100,.045)}
.bar,footer{gap:8px;justify-content:space-between;flex-wrap:wrap}
.bar{padding:8px 0 13px;min-height:64px}
.tools{gap:6px}
.brush{gap:12px;flex-wrap:wrap}
fieldset{border:0;margin:0;padding:0;gap:3px}
fieldset+fieldset{border-left:1px solid #dce1ea;padding-left:12px}
label{position:relative;cursor:pointer}
label input{position:absolute;inset:0;width:100%;height:100%;opacity:0;margin:0;cursor:pointer}
label span{width:36px;height:36px;justify-content:center;border-radius:9px}
label span:after{content:"";border-radius:50%;height:21px;width:21px;background:var(--ink)}
label .line:after{height:var(--weight);width:19px;border-radius:8px;background:currentColor}
input:checked+span{background:#edf3ff;color:#175dd8;box-shadow:inset 0 0 0 1.5px #3974d8}
input:focus-visible+span,button:focus-visible{outline:3px solid #609bff;outline-offset:2px}
label:hover span,button:not(:disabled):hover{background:#f0f4fb}
button{cursor:pointer;gap:5px;border:0;background:transparent;color:#384860;font:inherit;font-weight:550;
 padding:8px 12px;min-height:40px;border-radius:9px;touch-action:manipulation;justify-content:center}
button:disabled{opacity:.42;cursor:default}
button.primary{background:#195fda;color:#fff;padding:10px 21px}
button.primary:not(:disabled):hover{background:#0e50c3}
.bar button{font-size:14px;padding:8px}
.sheet{background:#fdfdfe;position:relative;border:1px solid #cdd7e7;border-radius:13px;overflow:hidden}
.sheet:not(.checker):before{content:"";position:absolute;border-bottom:1px dashed #c8d1e0;bottom:22%;left:6%;right:6%}
#paper{display:block;width:100%;position:relative;touch-action:none;user-select:none;cursor:crosshair}
#guide{position:absolute;inset:0;display:grid;place-items:center;color:#73829d;pointer-events:none;
 font-size:clamp(17px,2.6vw,24px);letter-spacing:2px;user-select:none}
.checker{display:grid;place-items:center;aspect-ratio:${paper.width}/${paper.height};
 background:conic-gradient(#eef1f5 25%,#fff 0 50%,#eef1f5 0 75%,#fff 0) 0 0/22px 22px}
#preview{position:absolute;max-width:97%;max-height:95%}
p,#size,#feedback{color:#58677d;font-size:14px}
#feedback{padding:13px 2px 16px}
#feedback.error{color:#b22524}
footer{display:grid;grid-template-columns:1fr auto 1fr;border-top:1px solid #e8ebf1;padding-top:15px}
#cancel{justify-self:start}
#next{grid-column:3;justify-self:end}
#confirm{grid-column:2}
#back{width:auto;color:#175dd8;font-size:14px}
#preview-heading:focus{outline:none}
p{margin:16px 3px 0}
.finished{padding:38px 24px;text-align:center}
.finished h2{font-size:21px;margin:0}
@media(max-width:570px){
  section{padding:5px 11px 12px;border-radius:16px}
  .bar{gap:4px;padding:4px 0 7px}
  .bar .tools{margin-left:auto}
  .brush{gap:6px}
  fieldset{gap:1px}
  fieldset+fieldset{padding-left:6px}
  label span{width:33px;height:35px}
  footer button,button.primary{padding:9px 10px;font-size:14px}
  #feedback,p,#size{font-size:13px}
  header{margin-bottom:14px}
}
@media(max-width:435px){
  .bar button{width:38px}
  .bar button span{display:none}
}
@media(max-height:540px) and (orientation:landscape){
  body{padding-top:5px;max-width:max(350px,calc(100vh * 2.4 - 310px))}
  header{display:none}
  .bar{min-height:0;padding:0 0 6px}
  #feedback{padding:5px}
  footer{padding-top:7px}
}`
