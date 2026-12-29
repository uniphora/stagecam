import { useEffect, useRef } from 'react'
import { X } from '@phosphor-icons/react'
import { TIER_ORDER } from '../lib/tiers'
import type { useProject } from '../store/project'
import { TierSettings } from './TierSettings'

type TierSheetProps = {
  capability: NonNullable<ReturnType<typeof useProject.getState>['capability']>
  tier: (typeof TIER_ORDER)[number]
  setTierOverride: (tier: (typeof TIER_ORDER)[number]) => void
  onClose: () => void
}

/**
 * Coarse-pointer presentation of the performance settings: a modal bottom
 * sheet opened from the nav chip. The grab area can be dragged down to dismiss.
 */
export function TierSheet({ capability, tier, setTierOverride, onClose }: TierSheetProps) {
  const sheetRef = useRef<HTMLDialogElement>(null)

  useEffect(() => {
    const sheet = sheetRef.current
    if (!sheet) return
    if (!sheet.open) sheet.showModal()
    return () => {
      if (sheet.open) sheet.close()
    }
  }, [])

  const startDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    const sheet = sheetRef.current
    if (!sheet || (e.pointerType === 'mouse' && e.button !== 0)) return
    const target = e.currentTarget
    const startY = e.clientY
    const height = sheet.getBoundingClientRect().height
    let dy = 0
    target.setPointerCapture(e.pointerId)

    const move = (ev: PointerEvent) => {
      dy = Math.max(0, ev.clientY - startY)
      sheet.style.transform = `translateY(${dy}px)`
      sheet.style.opacity = String(Math.max(0.4, 1 - dy / (height * 1.5)))
    }
    const finish = () => {
      target.removeEventListener('pointermove', move)
      target.removeEventListener('pointerup', finish)
      target.removeEventListener('pointercancel', finish)
      sheet.style.transform = ''
      sheet.style.opacity = ''
      if (dy > Math.min(130, height * 0.3)) onClose()
    }
    target.addEventListener('pointermove', move)
    target.addEventListener('pointerup', finish)
    target.addEventListener('pointercancel', finish)
  }

  return (
    <dialog
      ref={sheetRef}
      className="tier-sheet"
      aria-label="Performance settings"
      onCancel={(e) => {
        e.preventDefault()
        onClose()
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      <div className="tier-sheet-grab" aria-hidden onPointerDown={startDrag}>
        <span className="tier-sheet-handle" />
      </div>
      <div className="tier-sheet-head">
        <h2>Performance settings</h2>
        <button type="button" className="btn ghost-icon" aria-label="Close" onClick={onClose}>
          <X size={18} aria-hidden />
        </button>
      </div>
      <TierSettings capability={capability} tier={tier} setTierOverride={setTierOverride} />
    </dialog>
  )
}
