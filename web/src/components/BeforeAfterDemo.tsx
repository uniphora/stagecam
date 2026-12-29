import { useEffect, useRef, useState } from 'react'
import { useProject } from '../store/project'

/* ==========================================================================
   EDIT THE DEMOS HERE
   --------------------------------------------------------------------------
   Add, remove, reorder, or edit a demo by changing the DEMOS array below.
   Files go in web/public/samples/demo/ with these names, where <n> is the id:
     raw-<n>.mp4      = the "Before" video
     tracked-<n>.mp4  = the "After" video
   The metadata fields are:
     id       -> file number/name, e.g. '1' reads raw-1.mp4 + tracked-1.mp4
     performance -> stage performance/title shown in the info bubble
     artist   -> performer/artist name shown in the info bubble
     points   -> up to 5 short checklist items (add/remove freely)
   "Try this demo" opens raw-<id>.mp4 in the project flow.
   ========================================================================== */
type Demo = {
  id: string
  performance: string
  artist: string
  points: string[]
}

const DEMOS: Demo[] = [
  {
    id: '1',
    performance: 'EASY',
    artist: 'by LE SSERAFIM',
    points: [
      'Overlapping and crossing performers',
      'Fast and complex choreography',
      'Responsive and smooth tracking',
    ],
  },
  {
    id: '2',
    performance: 'It\'s Me',
    artist: 'by ILLIT',
    points: [
      'Overlapping and covered performers',
      'Performers without recognizable faces',
      'Motion-aware tracking algorithm',
    ],
  },
  {
    id: '3',
    performance: 'Love Options',
    artist: 'covered by TWS',
    points: [
      'Specific performers in crowd',
      'Multiple performers in one frame',
      'Face-first, motion-aware tracking',
    ],
  },
]

const BASE = import.meta.env.BASE_URL

/** Playback settings — change DEFAULT_BEFORE_PCT to set the divider position. */
const DEFAULT_BEFORE_PCT = 30 // 30% before / 70% after
const CROSSFADE_MS = 1200
/** Used only until a demo's own duration is known from its metadata. */
const FALLBACK_DURATION_MS = 11_000

type Pair = { raw: string; tracked: string; demo: Demo }

function videoPair(demo: Demo): Pair {
  return {
    raw: `${BASE}samples/demo/raw-${demo.id}.mp4`,
    tracked: `${BASE}samples/demo/tracked-${demo.id}.mp4`,
    demo,
  }
}

const PAIRS = DEMOS.map(videoPair)

function CheckIcon() {
  return (
    <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
      <path
        d="m3.5 8.4 3 3 6-6.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}

/**
 * Before/after comparison of raw vs. tracked footage.
 * Muted autoplay, draggable divider, synced info bubble, and a seamless
 * crossfade between demos. The divider position is preserved.
 */
export function BeforeAfterDemo() {
  const [available, setAvailable] = useState(false)
  const [active, setActive] = useState(0)
  // Index of the demo fading in over the current one (null when settled).
  const [incoming, setIncoming] = useState<number | null>(null)
  const [pct, setPct] = useState(DEFAULT_BEFORE_PCT)
  const [busy, setBusy] = useState(false)
  const loadDemo = useProject((s) => s.loadDemo)
  const wrapRef = useRef<HTMLDivElement>(null)
  const bubbleRef = useRef<HTMLDivElement>(null)
  const layerRefs = useRef<Record<string, HTMLDivElement | null>>({})
  const [durations, setDurations] = useState<Record<string, number>>({})
  const dragging = useRef(false)

  // The raw and tracked files can differ by a few frames, so two independent
  // players drift apart. The raw reel is the clock; the tracked reel follows it.
  const syncLayer = (id: string) => {
    const el = layerRefs.current[id]
    if (!el) return
    const [raw, tracked] = Array.from(el.querySelectorAll('video')) as HTMLVideoElement[]
    if (!raw || !tracked) return
    if (Math.abs(tracked.currentTime - raw.currentTime) > 0.08) {
      tracked.currentTime = raw.currentTime
    }
    if (!raw.paused && tracked.paused) void tracked.play().catch(() => undefined)
  }

  const playLayer = (id: string, play: boolean) => {
    const el = layerRefs.current[id]
    if (!el) return
    el.querySelectorAll('video').forEach((v) => {
      if (play) void v.play().catch(() => undefined)
      else v.pause()
    })
    if (play) syncLayer(id)
  }

  // The reels are optional: activate the player once the files exist.
  useEffect(() => {
    let alive = true
    fetch(PAIRS[0].raw, { method: 'HEAD' })
      .then((r) => {
        const type = r.headers.get('content-type') ?? ''
        if (alive) setAvailable(r.ok && type.startsWith('video/'))
      })
      .catch(() => undefined)
    return () => {
      alive = false
    }
  }, [])

  // Start (and keep) only the visible pair playing; autoplay is gated in JS.
  useEffect(() => {
    if (!available) return
    playLayer(PAIRS[active].demo.id, true)
  }, [available, active])

  // Each demo stays mounted, so the crossfade is a pure opacity blend.
  // A demo is shown for exactly its own file length: the fade starts
  // CROSSFADE_MS before the clip ends, so it finishes as the clip does.
  useEffect(() => {
    if (!available || incoming !== null) return
    const seconds = durations[PAIRS[active].demo.id]
    const holdMs =
      seconds && Number.isFinite(seconds)
        ? Math.max(800, seconds * 1000 - CROSSFADE_MS)
        : FALLBACK_DURATION_MS
    const timer = window.setTimeout(() => {
      const next = (active + 1) % PAIRS.length
      // The incoming reel restarts from the top while still fully invisible.
      layerRefs.current[PAIRS[next].demo.id]?.querySelectorAll('video').forEach((v) => {
        v.currentTime = 0
      })
      playLayer(PAIRS[next].demo.id, true)
      const scope = bubbleRef.current as
        | (HTMLElement & { startViewTransition?: (cb: () => void) => { ready: Promise<void> } })
        | null
      const apply = () => setIncoming(next)
      if (scope?.startViewTransition) {
        scope.startViewTransition(apply).ready.catch(() => undefined)
      } else {
        apply()
      }
    }, holdMs)
    return () => window.clearTimeout(timer)
  }, [available, active, incoming, durations])

  // Once the fade completes, promote the incoming demo and let the next
  // schedule pick up its own duration.
  useEffect(() => {
    if (incoming === null) return
    const timer = window.setTimeout(() => {
      playLayer(PAIRS[active].demo.id, false)
      setActive(incoming)
      setIncoming(null)
    }, CROSSFADE_MS)
    return () => window.clearTimeout(timer)
  }, [incoming, active])

  const registerDuration = (id: string, seconds: number) => {
    if (!Number.isFinite(seconds) || seconds <= 0) return
    setDurations((d) => (Math.abs((d[id] ?? -1) - seconds) < 0.05 ? d : { ...d, [id]: seconds }))
  }

  const infoIndex = incoming ?? active
  const activePair = PAIRS[infoIndex]
  const info = activePair.demo
  const points = info.points.slice(0, 5)

  const setFromClientX = (clientX: number) => {
    const el = wrapRef.current
    if (!el) return
    const r = el.getBoundingClientRect()
    setPct(Math.max(0, Math.min(100, ((clientX - r.left) / Math.max(1, r.width)) * 100)))
  }

  const tryDemo = async () => {
    if (busy) return
    setBusy(true)
    try {
      await loadDemo(activePair.raw, `${activePair.demo.performance} — ${activePair.demo.artist}.mp4`)
    } finally {
      setBusy(false)
    }
  }

  return (
    <section id="watch-demo" className="watch-demo">
      <div className="watch-demo-grid">
        <div className="watch-demo-video">
          {available ? (
            <div
              className="ba-frame"
              ref={wrapRef}
              role="slider"
              tabIndex={0}
              aria-label="Before and after comparison"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(pct)}
              aria-valuetext={`${Math.round(pct)}% before, ${Math.round(100 - pct)}% after`}
              onPointerDown={(e) => {
                e.preventDefault()
                e.currentTarget.setPointerCapture(e.pointerId)
                dragging.current = true
                setFromClientX(e.clientX)
              }}
              onPointerMove={(e) => {
                if (dragging.current) setFromClientX(e.clientX)
              }}
              onPointerUp={(e) => {
                dragging.current = false
                e.currentTarget.releasePointerCapture(e.pointerId)
              }}
              onPointerCancel={() => {
                dragging.current = false
              }}
              onKeyDown={(e) => {
                if (e.key === 'ArrowLeft') setPct((p) => Math.max(0, p - 4))
                else if (e.key === 'ArrowRight') setPct((p) => Math.min(100, p + 4))
                else if (e.key === 'Home') setPct(0)
                else if (e.key === 'End') setPct(100)
              }}
            >
              {PAIRS.map((p, i) => (
                <div
                  key={p.demo.id}
                  ref={(el) => {
                    layerRefs.current[p.demo.id] = el
                  }}
                  className={`ba-layer${i === active ? ' is-active' : ''}${i === incoming ? ' is-incoming' : ''}`}
                  aria-hidden={i !== infoIndex}
                >
                  <video
                    className="ba-video"
                    src={p.raw}
                    muted
                    playsInline
                    preload="auto"
                    onLoadedMetadata={(e) => registerDuration(p.demo.id, e.currentTarget.duration)}
                    onTimeUpdate={() => syncLayer(p.demo.id)}
                    onPlay={() => syncLayer(p.demo.id)}
                  />
                  <video
                    className="ba-video ba-video-top"
                    src={p.tracked}
                    style={{ clipPath: `inset(0 0 0 ${pct}%)` }}
                    muted
                    playsInline
                    preload="auto"
                  />
                </div>
              ))}

              <span className="ba-label ba-before">Before</span>
              <span className="ba-label ba-after">After</span>

              <div className="ba-line" style={{ left: `${pct}%` }} aria-hidden>
                <span className="ba-handle">
                  <svg viewBox="0 0 24 24" width="14" height="14">
                    <path
                      d="M9 6 4 12l5 6M15 6l5 6-5 6"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    />
                  </svg>
                </span>
              </div>
            </div>
          ) : (
            <div className="ba-frame ba-loading" aria-busy="true">
              <span className="ba-spinner" aria-hidden />
              <span className="ba-loading-text">Loading demo…</span>
            </div>
          )}
        </div>

        <div id="demo-info" ref={bubbleRef} className="demo-info">
          <p className="demo-info-title">
            <span className="demo-info-lead">Watch</span>
            <span className="demo-info-main">
              <strong className="demo-info-performance" key={`performance-${infoIndex}`}>{info.performance}</strong>{' '}
              <span className="demo-info-artist" key={`artist-${infoIndex}`}>{info.artist}</span>
            </span>
            <span className="demo-info-tail-text">to see how StageCam works</span>
          </p>
          <ul className="demo-info-points">
            {points.map((point) => (
              <li key={point} data-point={point}>
                <span className="demo-info-check"><CheckIcon /></span>
                <span>{point}</span>
              </li>
            ))}
          </ul>
          <button
            type="button"
            className="btn demo-try lg"
            onClick={() => void tryDemo()}
            disabled={!available || busy}
          >
            Try this demo
          </button>
        </div>
      </div>
    </section>
  )
}
