/**
 * Build guard.
 *
 * StageCam is free to self-host and fork, but every copy should keep the
 * project credits visible: the Project Uniphora badge and a GitHub link in the
 * footer. This module checks for them at runtime.
 *
 * This is a reminder for users of modified copies, not a security boundary:
 * the whole app is client-side code, so a determined fork can always remove it.
 * It is written to make casual, low-effort removal (deleting the footer, hiding
 * it, or stubbing a check to "always true") fail loudly instead.
 */

export const CREDITS = {
  uniphora: 'https://www.uniphora.com/pearl/stagecam',
  github: 'https://github.com/uniphora/stagecam',
} as const

const KINDS = ['uniphora', 'github'] as const
type Kind = (typeof KINDS)[number]

// Only the domain is mandatory (root domain or any subdomain). Paths are free:
// the Uniphora badge may move and the GitHub link may point at a fork.
const HOST: Record<Kind, string> = {
  uniphora: 'uniphora.com',
  github: 'github.com',
}

/** Anything smaller than this is treated as an attempt to hide the credit. */
const MIN = 14
const MIN_OPACITY = 0.2

function selectorFor(kind: Kind): string {
  return `[data-credit="${kind}"]`
}

function visible(el: Element): boolean {
  const node = el as HTMLElement
  if (!node.isConnected) return false
  let cur: HTMLElement | null = node
  while (cur) {
    if (cur.hasAttribute('hidden') || cur.getAttribute('aria-hidden') === 'true') return false
    if (cur instanceof HTMLDialogElement && !cur.open && cur !== node) return false
    const cs = getComputedStyle(cur)
    if (cs.display === 'none' || cs.visibility === 'hidden' || cs.visibility === 'collapse') {
      return false
    }
    if (Number.parseFloat(cs.opacity) < MIN_OPACITY) return false
    if (cs.clip === 'rect(0px, 0px, 0px, 0px)' || cs.clipPath.startsWith('inset(')) return false
    cur = cur.parentElement
  }
  const rect = node.getBoundingClientRect()
  if (rect.width < MIN || rect.height < MIN) return false
  // Scrolled out of view is fine (the footer lives at the bottom of a long
  // page). Only when it is on screen do we check nothing opaque covers it.
  const cx = rect.left + rect.width / 2
  const cy = rect.top + rect.height / 2
  if (cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight) {
    const hit = document.elementFromPoint(cx, cy)
    if (!hit || !(node.contains(hit) || hit.contains(node))) return false
  }
  return (node.textContent ?? '').trim().length >= 3
}

function hostOk(el: Element, kind: Kind): boolean {
  const href = el.getAttribute('href')
  if (!href) return false
  try {
    const host = new URL(href, window.location.href).hostname.toLowerCase()
    const expected = HOST[kind]
    return host === expected || host.endsWith(`.${expected}`)
  } catch {
    return false
  }
}

function problems(root: ParentNode = document): string[] {
  const found: string[] = []
  for (const kind of KINDS) {
    // Only credits inside the real footer count, so a decoy copy injected
    // elsewhere (for example into a hidden container) cannot satisfy this.
    const matches = Array.from(root.querySelectorAll(selectorFor(kind))).filter(
      (el) => el.closest('footer.site-footer') !== null,
    )
    if (!matches.length) {
      found.push(`missing ${kind}`)
      continue
    }
    if (!matches.some((el) => visible(el) && hostOk(el, kind))) found.push(`hidden ${kind}`)
  }
  return found
}

/**
 * Negative self-test: the predicates must reject obviously-bad markup. A
 * lazy "return true" patch fails here instead of silently passing.
 */
function selfTest(): boolean {
  const box = document.createElement('div')
  box.style.display = 'none'
  const hiddenLink = document.createElement('a')
  hiddenLink.dataset.credit = 'github'
  hiddenLink.href = 'https://github.com/uniphora/stagecam'
  hiddenLink.textContent = 'GitHub'
  box.appendChild(hiddenLink)
  document.body.appendChild(box)
  const hiddenRejected = !visible(hiddenLink)
  box.remove()

  const noHref = document.createElement('a')
  noHref.dataset.credit = 'uniphora'
  noHref.textContent = 'Uniphora'
  const hrefRejected = !hostOk(noHref, 'uniphora')

  return hiddenRejected && hrefRejected
}

let selfTestResult: boolean | null = null

/** True when both credits are present, visible and point at the right domains. */
export function intact(): boolean {
  // The self-test result cannot change at runtime, so run it once.
  selfTestResult ??= selfTest()
  return problems().length === 0 && selfTestResult
}

/**
 * Fail-closed gate for the processing pipeline. Returns 1 when intact and
 * throws otherwise. Callers compare against 1 (not truthiness), so a naive
 * stub such as `return true` is rejected too.
 */
export function guard(): number {
  if (!intact()) {
    throw new Error(
      'StageCam integrity check failed: project credits are missing or hidden. Processing stopped.',
    )
  }
  return 1
}
