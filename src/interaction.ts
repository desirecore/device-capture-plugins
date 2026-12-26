/** 状态切换时阻止上一步的连击、长按和未结束的指针动作落到新按钮上。 */
const gates = new WeakMap<HTMLButtonElement, AbortController>()
export function armAction(button: HTMLButtonElement) {
  gates.get(button)?.abort()
  const controller = new AbortController()
  gates.set(button, controller)
  const { signal } = controller
  const options = { capture: true, signal }
  button.disabled = true
  let ready = false
  let blockedPointer = false
  const release = window.setTimeout(() => {
    ready = true
    button.disabled = false
  }, 600)
  signal.addEventListener('abort', () => window.clearTimeout(release), { once: true })
  document.addEventListener('pointerdown', () => { blockedPointer = !ready }, options)
  button.addEventListener('keydown', event => {
    if (event.repeat && (event.key === 'Enter' || event.key === ' ')) event.preventDefault()
  }, options)
  button.addEventListener('click', event => {
    if (!ready || event.detail > 1 || (event.detail > 0 && blockedPointer)) {
      event.preventDefault()
      event.stopImmediatePropagation()
      return
    }
    controller.abort()
    gates.delete(button)
  }, options)
}
