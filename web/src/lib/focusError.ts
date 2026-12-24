/**
 * After a form is sent with mistakes: once the error messages are on screen, bring the first wrong field
 * into view and put the cursor in it (a long form otherwise just seems not to react).
 */
export function focusFirstError(form: HTMLElement | null) {
  if (!form) return
  requestAnimationFrame(() => {
    const el = form.querySelector<HTMLElement>('[aria-invalid="true"]')
    if (!el) return
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
    el.scrollIntoView({ block: 'center', behavior: reduce ? 'auto' : 'smooth' })
    el.focus({ preventScroll: true })
  })
}
