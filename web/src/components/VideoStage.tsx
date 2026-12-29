import { Pause, Play, SpeakerHigh, SpeakerSlash, SkipBack, SkipForward } from '@phosphor-icons/react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { TrackedDet } from '../lib/identity'
import type { BBox } from '../lib/math'
import { boxAtTime, type KeyHit } from '../lib/smooth'

export type OverlayBox = {
  box: BBox
  color?: string
  label?: string
  index?: number
  id?: string
}

type Props = {
  src?: string | null
  width: number
  height: number
  duration: number
  currentTime: number
  onTime: (t: number) => void
  boxes?: OverlayBox[]
  paths?: { id: string; name: string; color: string; path: KeyHit[] }[]
  tracks?: TrackedDet[]
  onBoxClick?: (index: number) => void
  onPathClick?: (id: string) => void
  /** When set, drag on empty stage draws a box and calls this. */
  onDrawBox?: (box: BBox) => void
  drawMode?: boolean
  timeMin?: number
  filterId?: string | null
  selectedId?: string | null
  showCrop?: BBox | null
  emptyHint?: string
  onScrubPreview?: (t: number) => void
  /** Notifies the parent when playback starts/stops. */
  onPlayingChange?: (playing: boolean) => void
  /** Hide static boxes while the video is scrubbing/playing (they go stale). */
  hideBoxesWhileMoving?: boolean
  /** Start with audio muted (default true). */
  defaultMuted?: boolean
  /** Autoplay (muted) on mount and loop forever. */
  autoPlay?: boolean
  loop?: boolean
  /** Tighter transport for embedded demo players. */
  compact?: boolean
}

const SPEEDS = [0.5, 0.75, 1, 1.25, 1.5, 2]
const SKIP_SEC = 5

function paintBox(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  label: string | undefined,
  mode: 'normal' | 'hover' | 'selected',
) {
  const line = mode === 'selected' ? 3.5 : mode === 'hover' ? 2.5 : 2
  if (mode === 'selected' || mode === 'hover') {
    ctx.fillStyle = mode === 'selected' ? `${color}28` : `${color}18`
    ctx.fillRect(x, y, w, h)
  }
  ctx.save()
  if (mode === 'selected' || mode === 'hover') {
    ctx.shadowColor = color
    ctx.shadowBlur = mode === 'selected' ? 10 : 6
  }
  ctx.strokeStyle = color
  ctx.lineWidth = line
  ctx.strokeRect(x, y, w, h)
  ctx.restore()
  if (label) {
    const fontWeight = mode === 'selected' ? '700' : mode === 'hover' ? '600' : '500'
    const fontSize = mode === 'selected' ? 13 : 12
    ctx.font = `${fontWeight} ${fontSize}px system-ui, -apple-system, Segoe UI, sans-serif`
    const padX = 8
    const padY = 5
    const tw = ctx.measureText(label).width + padX * 2
    const th = fontSize + padY * 2
    const ly = Math.max(0, y - th - 2)
    ctx.fillStyle = color
    ctx.fillRect(x, ly, tw, th)
    ctx.fillStyle = '#fff'
    ctx.fillText(label, x + padX, ly + th - padY - 1)
  }
}

function formatClock(t: number): string {
  if (!Number.isFinite(t) || t < 0) return '0:00'
  const m = Math.floor(t / 60)
  const s = Math.floor(t % 60)
  return `${m}:${s.toString().padStart(2, '0')}`
}

export function VideoStage({
  src,
  width,
  height,
  duration,
  currentTime,
  onTime,
  boxes = [],
  paths,
  tracks = [],
  onBoxClick,
  onPathClick,
  onDrawBox,
  drawMode = false,
  timeMin = 0,
  filterId = null,
  selectedId = null,
  showCrop = null,
  emptyHint = 'No video loaded yet',
  defaultMuted = true,
  onScrubPreview,
  onPlayingChange,
  hideBoxesWhileMoving = false,
  autoPlay = false,
  loop = false,
  compact = false,
}: Props) {
  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const wrapRef = useRef<HTMLDivElement>(null)
  const playerRef = useRef<HTMLDivElement>(null)
  const [playing, setPlaying] = useState(false)
  const [muted, setMuted] = useState(defaultMuted)
  const [hoverId, setHoverId] = useState<string | null>(null)
  const [hoverIndex, setHoverIndex] = useState<number | null>(null)
  const [ready, setReady] = useState(false)
  const [buffering, setBuffering] = useState(true)
  const [speed, setSpeed] = useState(1)
  const [scrubbing, setScrubbing] = useState(false)
  const [scrubPreview, setScrubPreview] = useState(currentTime)
  const [draftBox, setDraftBox] = useState<BBox | null>(null)
  const [localTime, setLocalTime] = useState(currentTime)
  const [localDuration, setLocalDuration] = useState(duration)
  const drawOrigin = useRef<{ x: number; y: number } | null>(null)
  const onTimeRef = useRef(onTime)
  const onScrubPreviewRef = useRef(onScrubPreview)
  const onPlayingChangeRef = useRef(onPlayingChange)
  // Mirror the latest callbacks so long-lived effects/handlers never go stale.
  useEffect(() => {
    onTimeRef.current = onTime
    onScrubPreviewRef.current = onScrubPreview
    onPlayingChangeRef.current = onPlayingChange
  })
  const scrubLocal = useRef(currentTime)
  const seekBusy = useRef(false)
  const pendingSeek = useRef<number | null>(null)
  const controlled = duration > 0.05
  const displayTime = scrubbing ? scrubPreview : controlled ? currentTime : localTime
  const displayDuration = Math.max(controlled ? duration : localDuration, 0.1)
  const aspect =
    width > 0 && height > 0 ? `${width} / ${height}` : '16 / 9'

  useEffect(() => {
    setReady(false)
    setBuffering(Boolean(src))
    setLocalTime(0)
    setLocalDuration(duration)
    setScrubPreview(0)
    setMuted(defaultMuted)
  }, [src, duration, defaultMuted])

  useEffect(() => {
    if (!scrubbing) setScrubPreview(currentTime)
  }, [currentTime, scrubbing])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.playbackRate = speed
  }, [speed])

  useEffect(() => {
    const v = videoRef.current
    if (!v) return
    v.muted = muted
  }, [muted])

  useEffect(() => {
    const v = videoRef.current
    if (!v || !src || !controlled) return
    if (scrubbing || playing) return
    // The element may already be playing before React state catches up; never
    // yank it back to a stale time in that window.
    if (!v.paused) return
    if (Math.abs(v.currentTime - currentTime) > 0.04) v.currentTime = currentTime
  }, [currentTime, playing, scrubbing, src, controlled])

  const flushSeek = (t: number) => {
    const v = videoRef.current
    if (!v) return
    if (seekBusy.current) {
      pendingSeek.current = t
      return
    }
    if (Math.abs(v.currentTime - t) < 0.02) return
    seekBusy.current = true
    pendingSeek.current = null
    const onSeeked = () => {
      v.removeEventListener('seeked', onSeeked)
      seekBusy.current = false
      if (pendingSeek.current != null) {
        const next = pendingSeek.current
        pendingSeek.current = null
        flushSeek(next)
      }
    }
    v.addEventListener('seeked', onSeeked)
    v.currentTime = t
  }

  const overlayAt = useCallback(
    (t: number): OverlayBox[] => {
      // Static detections only describe the frame they were computed on; hide
      // them while the video moves (paths stay, they're interpolated).
      const moving = hideBoxesWhileMoving && (scrubbing || playing)
      const fromPaths: OverlayBox[] = paths?.length
        ? (paths
            .filter((p) => !filterId || p.id === filterId)
            .map((p) => {
              const box = boxAtTime(p.path, t)
              if (!box) return null
              return { box, color: p.color, label: p.name, id: p.id, index: -1 }
            })
            .filter(Boolean) as OverlayBox[])
        : []
      const fromTracks: OverlayBox[] = tracks.length
        ? tracks
            .filter((tr) => !filterId || tr.id === filterId)
            .map((tr) => ({
              box: tr.box,
              color: tr.color,
              label: tr.name,
              id: tr.id,
              index: -1,
            }))
        : []
      const base = fromPaths.length ? fromPaths : fromTracks
      // Don't double-draw a person already painted from their path.
      const seen = new Set(base.map((b) => b.id).filter(Boolean) as string[])
      const extra = boxes.filter((b) => !(b.id && seen.has(b.id)))
      const withDraft = draftBox
        ? [...extra, { box: draftBox, color: '#f59e0b', label: 'New', index: -2 }]
        : extra
      const shown = moving ? [] : withDraft
      return shown.length ? [...base, ...shown] : base.length ? base : shown
    },
    [paths, filterId, tracks, boxes, draftBox, hideBoxesWhileMoving, scrubbing, playing],
  )

  const overlayItems = useMemo(() => overlayAt(currentTime), [overlayAt, currentTime])

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    const video = videoRef.current
    if (!canvas || !wrap) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let raf = 0
    const paint = (items: OverlayBox[], crop: BBox | null) => {
      const rect = wrap.getBoundingClientRect()
      const dpr = window.devicePixelRatio || 1
      const w = Math.floor(rect.width * dpr)
      const h = Math.floor(rect.height * dpr)
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w
        canvas.height = h
        canvas.style.width = `${rect.width}px`
        canvas.style.height = `${rect.height}px`
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      ctx.clearRect(0, 0, rect.width, rect.height)

      if (!src || width <= 0 || height <= 0) return

      const scale = Math.min(rect.width / width, rect.height / height)
      const ox = (rect.width - width * scale) / 2
      const oy = (rect.height - height * scale) / 2

      if (crop) {
        ctx.strokeStyle = 'rgba(255,255,255,0.85)'
        ctx.lineWidth = 1.5
        ctx.setLineDash([6, 4])
        ctx.strokeRect(ox + crop.x * scale, oy + crop.y * scale, crop.w * scale, crop.h * scale)
        ctx.setLineDash([])
      }

      const ordered = [...items].sort((a, b) => {
        const aSel = (a.id && a.id === selectedId) || (a.index != null && a.index === hoverIndex)
        const bSel = (b.id && b.id === selectedId) || (b.index != null && b.index === hoverIndex)
        return Number(aSel) - Number(bSel)
      })

      for (const item of ordered) {
        const { box, color = '#2563eb', label, id, index } = item
        const x = ox + box.x * scale
        const y = oy + box.y * scale
        const bw = box.w * scale
        const bh = box.h * scale
        const isSelected =
          (id != null && id === selectedId) ||
          (index != null && index >= 0 && selectedId === `idx-${index}`)
        const isHover =
          (id != null && id === hoverId) || (index != null && index >= 0 && index === hoverIndex)
        const mode = isSelected ? 'selected' : isHover ? 'hover' : 'normal'
        paintBox(ctx, x, y, bw, bh, color, label, mode)
      }
    }

    const tick = () => {
      let t = currentTime
      if (scrubbing) {
        t = scrubLocal.current
      } else if (playing && video) {
        t = video.currentTime
        onTimeRef.current(t)
      }
      paint(overlayAt(t), showCrop)
      if (playing || scrubbing) raf = requestAnimationFrame(tick)
    }

    tick()
    const ro = new ResizeObserver(() => paint(overlayItems, showCrop))
    ro.observe(wrap)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
    }
  }, [
    overlayItems,
    overlayAt,
    width,
    height,
    playing,
    scrubbing,
    paths,
    boxes,
    filterId,
    showCrop,
    selectedId,
    hoverId,
    hoverIndex,
    currentTime,
    src,
    draftBox,
  ])

  const toVideoPoint = (clientX: number, clientY: number) => {
    if (!wrapRef.current || width <= 0 || height <= 0) return null
    const rect = wrapRef.current.getBoundingClientRect()
    const scale = Math.min(rect.width / width, rect.height / height)
    const ox = (rect.width - width * scale) / 2
    const oy = (rect.height - height * scale) / 2
    return {
      x: (clientX - rect.left - ox) / scale,
      y: (clientY - rect.top - oy) / scale,
    }
  }

  const hitTest = (clientX: number, clientY: number): OverlayBox | null => {
    const pt = toVideoPoint(clientX, clientY)
    if (!pt) return null
    const items = overlayAt(scrubbing ? scrubLocal.current : currentTime)
    for (let i = items.length - 1; i >= 0; i--) {
      const b = items[i].box
      if (pt.x >= b.x && pt.y >= b.y && pt.x <= b.x + b.w && pt.y <= b.y + b.h) return items[i]
    }
    return null
  }

  const seekTo = (t: number, commit = false) => {
    const clamped = Math.max(timeMin, Math.min(displayDuration, t))
    scrubLocal.current = clamped
    setScrubPreview(clamped)
    flushSeek(clamped)
    if (commit) {
      if (controlled) onTime(clamped)
      else setLocalTime(clamped)
    }
  }

  /** Called when a scrub/seek settles (not during continuous drag). */
  const settle = () => {
    const t = scrubLocal.current
    seekTo(t, true)
    setScrubbing(false)
    onScrubPreviewRef.current?.(t)
  }

  const togglePlay = () => {
    const v = videoRef.current
    if (!v) return
    if (v.paused) {
      // Drop any in-flight seek so it can't yank the video back once playing.
      pendingSeek.current = null
      seekBusy.current = false
      void v.play()
    } else v.pause()
  }

  const skipBy = (delta: number) => {
    const t = Math.max(timeMin, Math.min(displayDuration, displayTime + delta))
    seekTo(t, true)
    onScrubPreviewRef.current?.(t)
  }

  useEffect(() => {
    const root = playerRef.current
    if (!root || !src) return
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return
      if (e.key === ' ' || e.key === 'k') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'm') {
        e.preventDefault()
        setMuted((m) => !m)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        skipBy(-SKIP_SEC)
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        skipBy(SKIP_SEC)
      }
    }
    root.addEventListener('keydown', onKey)
    return () => root.removeEventListener('keydown', onKey)
    // Handlers are stable enough for the latest values; re-binding on every
    // time tick would thrash listeners, so only re-bind on source change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [src, displayTime])

  const pct =
    ((Math.max(timeMin, Math.min(displayDuration, displayTime)) - timeMin) /
      Math.max(0.1, displayDuration - timeMin)) *
    100

  if (!src) {
    return (
      <div className="player">
        <div className="stage stage-empty" role="status" style={{ aspectRatio: aspect }}>
          <div className="stage-empty-inner">
            <span className="stage-empty-mark" aria-hidden />
            <p>{emptyHint}</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className={`player${compact ? ' compact' : ''}`} ref={playerRef} tabIndex={0} aria-label="Video player">
      <div
        ref={wrapRef}
        className={`stage${drawMode ? ' draw-mode' : ''}`}
        style={{ aspectRatio: aspect }}
        onClick={(e) => {
          if (drawMode) return
          const hit = hitTest(e.clientX, e.clientY)
          if (hit) {
            if (hit.index != null && hit.index >= 0 && onBoxClick) onBoxClick(hit.index)
            else if (hit.id && onPathClick) onPathClick(hit.id)
            return
          }
          togglePlay()
        }}
        onPointerDown={(e) => {
          if (!drawMode || !onDrawBox) return
          const pt = toVideoPoint(e.clientX, e.clientY)
          if (!pt) return
          e.currentTarget.setPointerCapture(e.pointerId)
          drawOrigin.current = pt
          setDraftBox({ x: pt.x, y: pt.y, w: 1, h: 1, score: 1 })
        }}
        onPointerMove={(e) => {
          if (drawMode && drawOrigin.current) {
            const pt = toVideoPoint(e.clientX, e.clientY)
            if (!pt) return
            const o = drawOrigin.current
            const x = Math.min(o.x, pt.x)
            const y = Math.min(o.y, pt.y)
            const w = Math.abs(pt.x - o.x)
            const h = Math.abs(pt.y - o.y)
            setDraftBox({ x, y, w, h, score: 1 })
            return
          }
          if (!onBoxClick && !onPathClick && !paths?.length && !boxes.length) return
          const hit = hitTest(e.clientX, e.clientY)
          setHoverId(hit?.id ?? null)
          setHoverIndex(hit?.index != null && hit.index >= 0 ? hit.index : null)
        }}
        onPointerUp={(e) => {
          if (!drawMode || !onDrawBox || !drawOrigin.current || !draftBox) return          e.currentTarget.releasePointerCapture(e.pointerId)
          drawOrigin.current = null
          if (draftBox.w > 8 && draftBox.h > 8) onDrawBox(draftBox)
          setDraftBox(null)
        }}
        onPointerLeave={() => {
          setHoverId(null)
          setHoverIndex(null)
        }}
      >
        <video
          ref={videoRef}
          src={src}
          playsInline
          muted={muted}
          autoPlay={autoPlay}
          loop={loop}
          preload="auto"
          controls={false}
          onLoadedMetadata={(e) => {
            const v = e.currentTarget
            setReady(true)
            setBuffering(false)
            if (Number.isFinite(v.duration) && v.duration > 0) setLocalDuration(v.duration)
            if (controlled && Math.abs(v.currentTime - currentTime) > 0.05) {
              v.currentTime = currentTime
            }
          }}
          onCanPlay={() => {
            setReady(true)
            setBuffering(false)
          }}
          onWaiting={() => setBuffering(true)}
          onPlaying={() => {
            setBuffering(false)
            setPlaying(true)
            onPlayingChangeRef.current?.(true)
          }}
          onPlay={() => {
            setPlaying(true)
            onPlayingChangeRef.current?.(true)
          }}
          onPause={() => {
            setPlaying(false)
            onPlayingChangeRef.current?.(false)
          }}
          onEnded={() => {
            setPlaying(false)
            onPlayingChangeRef.current?.(false)
          }}
          onTimeUpdate={(e) => {
            if (!controlled && (playing || scrubbing)) {
              setLocalTime(e.currentTarget.currentTime)
            }
          }}
        />
        <canvas ref={canvasRef} className="stage-overlay" />
        {(!ready || buffering) && (
          <div className="stage-loading" role="status" aria-live="polite">
            <div className="stage-skeleton" aria-hidden />
            <p>Loading video…</p>
          </div>
        )}
      </div>

      <div className="transport">
        <button
          type="button"
          className="btn icon-btn"
          aria-label={`Skip back ${SKIP_SEC} seconds`}
          onClick={() => skipBy(-SKIP_SEC)}
        >
          <SkipBack size={18} weight="fill" aria-hidden />
        </button>
        <button
          type="button"
          className="btn icon-btn"
          aria-label={playing ? 'Pause' : 'Play'}
          onClick={togglePlay}
        >
          {playing ? (
            <Pause size={18} weight="fill" aria-hidden />
          ) : (
            <Play size={18} weight="fill" aria-hidden />
          )}
        </button>
        <button
          type="button"
          className="btn icon-btn"
          aria-label={`Skip forward ${SKIP_SEC} seconds`}
          onClick={() => skipBy(SKIP_SEC)}
        >
          <SkipForward size={18} weight="fill" aria-hidden />
        </button>
        <input
          className="scrub"
          type="range"
          min={timeMin}
          max={Math.max(timeMin + 0.1, displayDuration)}
          step={0.01}
          value={Math.max(timeMin, Math.min(displayDuration, displayTime))}
          style={{ ['--pct' as string]: `${pct}%` }}
          onPointerDown={() => {
            setScrubbing(true)
            videoRef.current?.pause()
            setPlaying(false)
          }}
          onPointerUp={settle}
          onChange={(e) => {
            seekTo(Number(e.target.value), false)
            onScrubPreviewRef.current?.(Number(e.target.value))
          }}
          aria-label="Seek"
        />
        <span className="time-readout">
          {formatClock(displayTime)} / {formatClock(displayDuration)}
        </span>
        <button
          type="button"
          className="btn icon-btn"
          aria-label={muted ? 'Unmute' : 'Mute'}
          aria-pressed={muted}
          onClick={() => setMuted((m) => !m)}
        >
          {muted ? (
            <SpeakerSlash size={18} weight="regular" aria-hidden />
          ) : (
            <SpeakerHigh size={18} weight="regular" aria-hidden />
          )}
        </button>
        <label className="speed-field">
          <span className="sr-only">Playback speed</span>
          <select
            className="speed-select"
            value={speed}
            onChange={(e) => setSpeed(Number(e.target.value))}
            aria-label="Playback speed"
          >
            {SPEEDS.map((s) => (
              <option key={s} value={s}>
                {s}×
              </option>
            ))}
          </select>
        </label>
      </div>
    </div>
  )
}
