/** 静态界面。摄像头名称和回执始终作为纯文本填入。 */
export const page = `
<style>
  :root { font: 15px/1.55 system-ui, "PingFang SC", "Microsoft YaHei", sans-serif; color: #17243c; background: #f3f6fb; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: clamp(12px, 4svh, 48px) 18px; }
  [hidden] { display: none !important; }
  main { max-width: 810px; margin: auto; }
  header, .actions, .info, .title, .status, .mirror { display: flex; align-items: center; gap: 10px; }
  header, .info { justify-content: space-between; }
  header { margin: 0 0 18px; }
  .title { gap: 13px; }
  .brand { display: grid; place-items: center; border-radius: 14px; width: 48px; height: 48px; background: #dfebff; color: #1455d5; }
  h1, h2, p { margin: 0; }
  h1 { font-size: 22px; letter-spacing: .01em; line-height: 1.4; }
  .sub { color: #53647c; font-size: 13px; }
  .status { flex: none; border: 1px solid #dde4ee; background: white; gap: 7px; padding: 5px 11px; border-radius: 30px; font-size: 13px; }
  .status::before { content: ""; width: 8px; height: 8px; border-radius: 50%; background: #71829b; }
  [data-mode=live] .status::before, [data-mode=done] .status::before { background: #0e956c; }
  [data-mode=loading] .status::before, [data-mode=review] .status::before { background: #2466db; }
  [data-mode=error] .status::before { background: #bd3023; }
  section { padding: 20px; background: #fff; border-radius: 22px; border: 1px solid #dee5ee; box-shadow: 0 9px 32px #18365809; }
  .stage { height: clamp(215px, 48svh, 440px); display: grid; place-items: center; position: relative;
    border-radius: 14px; overflow: hidden; background: #111b2e; color: white; }
  .stage video, .stage img { display: block; position: absolute; inset: 0; object-fit: contain; width: 100%; height: 100%; }
  video.flipped { transform: scaleX(-1); }
  .placeholder { z-index: 1; max-width: 410px; padding: 16px; text-align: center; }
  .placeholder svg { color: #a8c3f0; }
  .placeholder p { color: #c0cde0; font-size: 14px; }
  h2 { margin: 12px 0 8px; font-size: 18px; }
  .info { margin-top: 12px; flex-wrap: wrap; gap: 3px 10px; }
  #size { font-variant-numeric: tabular-nums; }
  #controls { margin-top: 17px; display: grid; grid-template-columns: minmax(0, 1fr) 175px auto; gap: 16px; align-items: end; }
  label { min-width: 0; font-size: 14px; font-weight: 550; }
  select, button, input { font: inherit; color: inherit; cursor: pointer; }
  button, select { background: white; border: 1px solid #ced7e4; min-height: 42px; border-radius: 10px; }
  select { width: 100%; padding: 7px; margin-top: 6px; font-weight: 400; }
  .mirror { min-height: 42px; gap: 8px; cursor: pointer; }
  input { accent-color: #185ad4; height: 18px; width: 18px; margin: 0; }
  button { font-weight: 550; padding: 9px 18px; }
  button:hover { background: #f4f7fc; }
  button.primary { color: #fff; border-color: transparent; background: #1559d2; min-width: 130px; }
  button.primary:hover { background: #0c49b8; }
  :disabled { opacity: .55; cursor: not-allowed; }
  :focus-visible { outline: 3px solid #508bfd; outline-offset: 3px; }
  .actions { margin-top: 18px; border-top: 1px solid #edf0f6; padding-top: 18px; flex-wrap: wrap; }
  #cancel { margin-right: auto; }
  #retake { min-width: 130px; }
  footer { display: flex; align-items: flex-start; justify-content: center; gap: 7px; margin: 14px auto; }
  footer svg { flex: none; margin-top: 2px; }
  @media (max-width: 600px) {
    body { padding: 14px 10px; }
    section { padding: 12px; border-radius: 16px; }
    header { padding: 0 3px; margin-bottom: 12px; }
    .title { gap: 9px; }
    h1 { font-size: 19px; }
    .brand { width: 41px; height: 41px; }
    .stage { height: clamp(210px, 40svh, 350px); }
    #controls { grid-template-columns: minmax(0, 1fr) auto; gap: 10px 16px; margin-top: 10px; }
    #controls label:first-child { grid-column: 1 / -1; }
    button { padding: 9px 12px; }
    button.primary, #retake { min-width: 105px; }
    .actions { gap: 7px; padding-top: 12px; margin-top: 12px; }
    footer { justify-content: flex-start; margin-left: 4px; }
  }
</style>
<main data-mode="idle">
  <header>
    <div class="title">
      <div class="brand">
        <svg width="27" height="27" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
          <path d="M5 7h2l2-3h6l2 3h2a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3H5a3 3 0 0 1-3-3v-7a3 3 0 0 1 3-3z"/>
          <circle cx="12" cy="13" r="4"/>
        </svg>
      </div>
      <div><p class="sub">DesireCore</p><h1>摄像头采集</h1></div>
    </div>
    <span class="status" role="status" id="status">未开启</span>
  </header>
  <section aria-label="拍照">
    <div class="stage">
      <video id="video" aria-label="摄像头实时预览" playsinline muted hidden></video>
      <img id="preview" alt="本次拍摄的照片" hidden>
      <div class="placeholder" id="placeholder">
        <svg width="58" height="48" viewBox="0 0 58 48" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true">
          <path d="M2 14V8Q2 2 8 2H16M42 2H50Q56 2 56 8V14M56 34V40Q56 46 50 46H42M16 46H8Q2 46 2 40V34"/>
          <circle cx="29" cy="24" r="11"/><path d="M24 24a5 5 0 0 1 5-5"/>
        </svg>
        <h2 id="heading">准备拍照</h2>
        <p id="hint">点击「打开摄像头」，在浏览器中允许使用摄像头。</p>
      </div>
    </div>
    <div class="info sub"><span id="summary" role="status">先预览，再拍照。确认后才会保存照片。</span><span id="size"></span></div>
    <div id="controls" hidden>
      <label>摄像头<select id="device" aria-label="摄像头"><option value="">系统默认摄像头</option></select></label>
      <label>分辨率<select id="resolution" aria-label="分辨率">
        <option value="">自动</option><option value="640x480">640 × 480</option>
        <option value="1280x720">1280 × 720</option><option value="1920x1080">1920 × 1080</option>
        <option value="3840x2160">3840 × 2160</option>
      </select></label>
      <label class="mirror"><input id="mirror" type="checkbox">水平镜像</label>
    </div>
    <div class="actions" id="actions">
      <button id="cancel" type="button">取消</button>
      <button id="main" class="primary" type="button">打开摄像头</button>
      <button id="retake" type="button" hidden>重拍</button>
    </div>
  </section>
  <footer class="sub">
    <svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">
      <rect x="4" y="8" width="12" height="10" rx="2"/><path d="M6 8V6a4 4 0 1 1 8 0v2M10 12v2"/>
    </svg>
    <span>仅访问视频，拍照后立即关闭摄像头。确认的 JPEG 照片将交给本机 DesireCore。</span>
  </footer>
</main>`
