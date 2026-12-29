import { useEffect } from 'react'

/** Warn before closing/refreshing the tab when work is in progress. */
export function useUnloadGuard(armed: boolean) {
  useEffect(() => {
    if (!armed) return
    const onBeforeUnload = (e: BeforeUnloadEvent) => {
      e.preventDefault()
      e.returnValue = ''
    }
    window.addEventListener('beforeunload', onBeforeUnload)
    return () => window.removeEventListener('beforeunload', onBeforeUnload)
  }, [armed])
}
