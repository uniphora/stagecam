import { useEffect, useState } from 'react'

/**
 * Reports the primary input mechanism, not the viewport size. Layout should
 * always use width media queries; behavior (menus, drag controls, etc.) should
 * use this hook. A hybrid device with a mouse reports `false`, while a phone
 * or tablet reports `true` regardless of how wide its viewport is.
 */
export function useCoarsePointer(): boolean {
  const [coarse, setCoarse] = useState(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false
    return window.matchMedia('(pointer: coarse)').matches
  })

  useEffect(() => {
    const query = window.matchMedia('(pointer: coarse)')
    const onChange = (event: MediaQueryListEvent) => setCoarse(event.matches)
    query.addEventListener('change', onChange)
    return () => query.removeEventListener('change', onChange)
  }, [])

  return coarse
}
