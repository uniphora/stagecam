import { useEffect, useMemo, useRef, useState } from 'react'
import { cropAtTime } from './lib/camera'
import {
  DEMO_EXPORT_ID,
  EXPORT_PRESETS,
  resolveExportSize,
  type ExportQuality,
} from './lib/exportFancam'
import { colorForIndex } from './lib/identity'
import { TIER_LABELS } from './lib/tiers'
import { GithubLogo, X } from '@phosphor-icons/react'
import { BeforeAfterDemo } from './components/BeforeAfterDemo'
import { TierSheet } from './components/TierSheet'
import { TierSettings } from './components/TierSettings'
import { FeatureArt } from './components/FeatureArt'
import { PersonAvatar } from './components/PersonAvatar'
import { ProgressBar } from './components/ProgressBar'
import { SelectField, Slider, Switch, TextInput } from './components/ui'
import { VideoStage } from './components/VideoStage'
import { detsNearTime } from './lib/dets'
import { CREDITS, intact } from './lib/integrity'
import { TamperNotice } from './components/TamperNotice'
import type { BBox } from './lib/math'
import { useUnloadGuard } from './hooks/useUnloadGuard'
import { useCoarsePointer } from './hooks/useCoarsePointer'
import { useProject } from './store/project'
import type { ChecklistStep } from './lib/checkpoint'
import './index.css'

const GITHUB_URL = CREDITS.github

/** Single-letter placeholder name: A, B, … Z, then A2, B2, … */
function nextLetter(count: number): string {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'
  const round = Math.floor(count / letters.length)
  const ch = letters[count % letters.length]
  return round ? `${ch}${round + 1}` : ch
}
const COPYRIGHT_YEAR = new Date().getFullYear()

function UniphoraBadge() {
  return (
    <a
      className="uniphora-pb uniphora-pb--badge"
      data-credit="uniphora"
      href={CREDITS.uniphora}
      target="_blank"
      rel="noopener noreferrer"
    >
      <span className="uniphora-pb__pearl" aria-hidden="true" />
      <span className="uniphora-pb__label">
        Built with <strong>Project Uniphora</strong>
      </span>
    </a>
  )
}

function SiteFooter() {
  return (
    <footer className="site-footer">
      <div className="footer-row">
        <UniphoraBadge />
        <a
          className="footer-link"
          data-credit="github"
          href={GITHUB_URL}
          target="_blank"
          rel="noopener noreferrer"
        >
          <GithubLogo size={16} weight="bold" aria-hidden />
          GitHub
        </a>
      </div>
      <p className="footer-copy">© {COPYRIGHT_YEAR} Project Uniphora</p>
    </footer>
  )
}

export default function App() {
  const step = useProject((s) => s.step)
  const analyzing = useProject((s) => s.analyzing)
  const exportingAll = useProject((s) => s.exportingAll)
  const trackPaused = useProject((s) => s.trackPaused)
  const exportPaused = useProject((s) => s.exportPaused)
  const guardUnload = useProject((s) => s.guardUnload)
  const initCapability = useProject((s) => s.initCapability)
  const capability = useProject((s) => s.capability)
  const setTierOverride = useProject((s) => s.setTierOverride)
  const tierOverride = useProject((s) => s.tierOverride)
  const reset = useProject((s) => s.reset)
  const coarsePointer = useCoarsePointer()
  const [showTierSheet, setShowTierSheet] = useState(false)
  useUnloadGuard(
    guardUnload || analyzing || exportingAll || trackPaused || exportPaused,
  )

  useEffect(() => {
    void initCapability()
  }, [initCapability])

  // Credit guard: if the footer credits are removed, hidden or re-pointed the
  // app locks down. `tampered` only ever latches on, so restoring the footer
  // does not silently unlock a session that already ran unverified.
  const [tampered, setTampered] = useState(false)
  useEffect(() => {
    if (tampered) return
    let raf = 0
    const check = () => {
      if (!intact()) {
        reset()
        setTampered(true)
        return
      }
      raf = requestAnimationFrame(check)
    }
    raf = requestAnimationFrame(check)
    return () => cancelAnimationFrame(raf)
  }, [tampered, reset])

  const tier = tierOverride ?? capability?.tier ?? 'medium'
  const isHome = step === 'home'

  const goHome = () => {
    if (isHome) {
      window.scrollTo({ top: 0, behavior: 'smooth' })
      return
    }
    const runStarted =
      guardUnload || analyzing || exportingAll || trackPaused || exportPaused
    if (
      runStarted &&
      !window.confirm('A run is in progress. Leave and lose progress?')
    ) {
      return
    }
    reset()
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  if (tampered) return <TamperNotice />

  return (
    <div className={`app${isHome ? ' app-home' : ''}`}>
      <header className="top">
        <button type="button" className="top-brand" onClick={goHome}>
          <span className="brand">StageCam</span>
        </button>
        <div className="top-actions">
          {capability && (
            <>
              {coarsePointer ? (
                <>
                  <button
                    type="button"
                    className="tier-chip"
                    title="Performance settings"
                    onClick={() => setShowTierSheet(true)}
                  >
                    {TIER_LABELS[tier]}
                  </button>
                  {showTierSheet && (
                    <TierSheet
                      capability={capability}
                      tier={tier}
                      setTierOverride={setTierOverride}
                      onClose={() => setShowTierSheet(false)}
                    />
                  )}
                </>
              ) : (
                <>
                  <button
                    type="button"
                    className="tier-chip"
                    id="tier-trigger"
                    popoverTarget="tier-popover"
                    title={capability.reasons.join(' ')}
                  >
                    {TIER_LABELS[tier]}
                  </button>
                  <div id="tier-popover" className="tier-popover" popover="auto">
                    <div className="tier-popover-head">
                      <h2>Performance settings</h2>
                      <button type="button" className="btn ghost-icon" aria-label="Close" popoverTarget="tier-popover" popoverTargetAction="hide">
                        <X size={18} aria-hidden />
                      </button>
                    </div>
                    <TierSettings
                      capability={capability}
                      tier={tier}
                      setTierOverride={setTierOverride}
                    />
                  </div>
                </>
              )}
            </>
          )}
        </div>
      </header>
      <main>
        {step === 'home' && <Home />}
        {step === 'label' && <Label />}
        {step === 'track' && <Tracking />}
        {step === 'check' && <Checking />}
        {step === 'review' && <Review />}
        {step === 'previews' && <Previews />}
      </main>
      <SiteFooter />
    </div>
  )
}

function ValidationWarnings() {
  const warnings = useProject((s) => s.validationWarnings)
  if (!warnings.length) return null
  return (
    <div className="warn-list">
      {warnings.map((w) => (
        <p key={w} className="warn">
          {w}
        </p>
      ))}
    </div>
  )
}

function Home() {
  const loadFile = useProject((s) => s.loadFile)
  const analyzing = useProject((s) => s.analyzing)
  const progress = useProject((s) => s.progress)
  const error = useProject((s) => s.error)
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy] = useState(false)
  const [dragOver, setDragOver] = useState(false)

  const openFile = (file: File | undefined | null) => {
    if (!file || !file.type.startsWith('video/')) return
    void loadFile(file)
  }
  const isBusy = busy || analyzing

  return (
    <section className="home">
      <header className="hero">
        <div className="hero-copy">
          <h1>
            Wideshot in.
            <br />
            <span className="hero-accent">Fancams out.</span>
          </h1>
          <p className="hero-lead">
            Drop one stage video. Name each performer once. StageCam follows them frame by
            frame and renders a smooth vertical fancam for everyone.
          </p>
          <div className="hero-actions">
            <button
              type="button"
              className="btn primary lg"
              disabled={isBusy}
              onClick={() => inputRef.current?.click()}
            >
              Open your video
            </button>
            <button
              type="button"
              className="btn lg"
              onClick={() => {
                void document.getElementById('watch-demo')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
              }}
            >
              Watch sample
            </button>
          </div>
        </div>
        <div className="hero-drop-wrap">
          <div
            className={`dropzone home-drop${dragOver ? ' is-drag' : ''}${isBusy ? ' is-busy' : ''}`}
            onDragEnter={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragOver={(e) => {
              e.preventDefault()
              setDragOver(true)
            }}
            onDragLeave={(e) => {
              e.preventDefault()
              if (e.currentTarget.contains(e.relatedTarget as Node)) return
              setDragOver(false)
            }}
            onDrop={(e) => {
              e.preventDefault()
              setDragOver(false)
              openFile(e.dataTransfer.files?.[0])
            }}
            onClick={() => {
              if (!isBusy) inputRef.current?.click()
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                if (!isBusy) inputRef.current?.click()
              }
            }}
            role="button"
            tabIndex={0}
            aria-label="Upload a video"
          >
            <span className="dropzone-mark" aria-hidden />
            <strong>Drop a video here</strong>
            <span className="muted tiny">or click to browse</span>
            <input
              ref={inputRef}
              type="file"
              accept="video/*"
              hidden
              onChange={(e) => {
                openFile(e.target.files?.[0])
                e.target.value = ''
              }}
            />
          </div>
        </div>
      </header>

      <BeforeAfterDemo />

      <ValidationWarnings />

      {analyzing && progress && (
        <ProgressBar
          value={progress.current}
          max={Math.max(1, progress.total)}
          label={progress.message}
          detail={
            progress.phase === 'detect' || progress.phase === 'loading'
              ? undefined
              : `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`
          }
          eta={progress.eta}
          indeterminate={
            progress.phase === 'loading' ||
            progress.phase === 'detect' ||
            progress.current === 0
          }
        />
      )}
      {error && <p className="error">{error}</p>}

      <section className="home-section" id="how">
        <div className="section-head">
          <span className="section-kicker">How it works</span>
          <h2>Four steps, one clip</h2>
        </div>
        <ol className="steps-strip">
          <li>
            <span className="step-num">1</span>
            <strong>Pick a frame</strong>
            <span>We scan the clip and land on the clearest moment.</span>
          </li>
          <li>
            <span className="step-num">2</span>
            <strong>Name the cast</strong>
            <span>Drag to any angle if someone is missing.</span>
          </li>
          <li>
            <span className="step-num">3</span>
            <strong>Track &amp; frame</strong>
            <span>Locked identities, smoothed camera paths.</span>
          </li>
          <li>
            <span className="step-num">4</span>
            <strong>Export fancams</strong>
            <span>One vertical clip per person, at full quality.</span>
          </li>
        </ol>
      </section>

      <section className="home-section" id="tracking">
        <div className="feature-row">
          <div className="feature-copy">
            <span className="section-kicker">Face-aware tracking</span>
            <h2>Identities that stay locked</h2>
            <p className="muted">
              Body, face and clothing cues are matched across frames, so performers do not swap
              even when they cross or leave the shot.
            </p>
          </div>
          <div className="feature-art" aria-hidden>
            <FeatureArt kind="tracking" />
          </div>
        </div>
      </section>

      <section className="home-section" id="privacy">
        <div className="feature-row">
          <div className="feature-copy">
            <span className="section-kicker">Private by design</span>
            <h2>Nothing leaves your device</h2>
            <p className="muted">
              Every model runs locally in your browser. Your video is never uploaded, and once
              loaded the app keeps working offline.
            </p>
          </div>
          <div className="feature-art" aria-hidden>
            <FeatureArt kind="privacy" />
          </div>
        </div>
      </section>

      <section className="home-section" id="export">
        <div className="feature-row">
          <div className="feature-copy">
            <span className="section-kicker">True 9:16 export</span>
            <h2>Fancam-ready output</h2>
            <p className="muted">
              Smooth crops at your chosen resolution, encoded at the source frame rate and
              cropped from the original footage.
            </p>
          </div>
          <div className="feature-art" aria-hidden>
            <FeatureArt kind="export" />
          </div>
        </div>
      </section>

      <section className="home-section" id="speed">
        <div className="feature-row">
          <div className="feature-copy">
            <span className="section-kicker">GPU accelerated</span>
            <h2>Fast on the hardware you have</h2>
            <p className="muted">
              WebGPU when available, WASM as a fallback. StageCam picks a safe mode
              automatically and lets you override it.
            </p>
          </div>
          <div className="feature-art" aria-hidden>
            <FeatureArt kind="speed" />
          </div>
        </div>
      </section>

    </section>
  )
}

function Label() {
  const video = useProject((s) => s.video)!
  const currentTime = useProject((s) => s.currentTime)
  const setTime = useProject((s) => s.setTime)
  const labelBoxes = useProject((s) => s.labelBoxes)
  const labelObs = useProject((s) => s.labelObs)
  const labels = useProject((s) => s.labels)
  const refSnaps = useProject((s) => s.refSnaps)
  const activeRefId = useProject((s) => s.activeRefId)
  const setActiveRef = useProject((s) => s.setActiveRef)
  const selectedId = useProject((s) => s.selectedId)
  const setSelectedId = useProject((s) => s.setSelectedId)
  const scanLabelFrame = useProject((s) => s.scanLabelFrame)
  const excludeDetection = useProject((s) => s.excludeDetection)
  const includeDetection = useProject((s) => s.includeDetection)
  const addLabel = useProject((s) => s.addLabel)
  const bindDetection = useProject((s) => s.bindDetection)
  const addExtraRef = useProject((s) => s.addExtraRef)
  const removeExtraRef = useProject((s) => s.removeExtraRef)
  const renameLabel = useProject((s) => s.renameLabel)
  const removeLabel = useProject((s) => s.removeLabel)
  const runTrack = useProject((s) => s.runTrack)
  const loadCheckpoint = useProject((s) => s.loadCheckpoint)
  const analyzing = useProject((s) => s.analyzing)
  const progress = useProject((s) => s.progress)
  const error = useProject((s) => s.error)
  const reset = useProject((s) => s.reset)
  const [draft, setDraft] = useState('')
  const [rebindIndex, setRebindIndex] = useState<number | null>(null)
  const checkpointRef = useRef<HTMLInputElement>(null)
  const detectTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const hasSnap = refSnaps.length > 0

  // Debounced detect whenever the user settles on a new position.
  const detectAt = (t: number, immediate = false) => {
    if (detectTimer.current) clearTimeout(detectTimer.current)
    const fire = () => {
      detectTimer.current = null
      // A detect is already running: retry shortly so the latest position wins.
      if (useProject.getState().analyzing) {
        detectTimer.current = setTimeout(fire, 350)
        return
      }
      // Skip if the current snapshot already covers this moment.
      const st = useProject.getState()
      const snap = st.refSnaps.find((s) => s.id === st.activeRefId)
      if (snap && Math.abs(snap.time - t) < 0.12) return
      void scanLabelFrame(t, { reuseActive: true })
    }
    if (immediate) fire()
    else detectTimer.current = setTimeout(fire, 220)
  }
  useEffect(
    () => () => {
      if (detectTimer.current) clearTimeout(detectTimer.current)
    },
    [],
  )

  const activeSnap = refSnaps.find((s) => s.id === activeRefId)
  const excluded = new Set(activeSnap?.excluded ?? [])
  // Boxes belong to one moment: hide them as soon as the frame moves away.
  const onRefFrame = activeSnap != null && Math.abs(currentTime - activeSnap.time) < 0.12

  const boxes = labelBoxes.map((box, index) => {
    // Only exact reference placements count: the person's anchor or an extra
    // reference tagged on this very snapshot and box.
    const labeled = labels.find(
      (l) =>
        (l.refId === activeRefId && l.obsIndex === index) ||
        (l.extraRefs ?? []).some(
          (r) => r.refId === activeRefId && r.obsIndex === index,
        ),
    )
    const isExcluded = excluded.has(index)
    return {
      box,
      index,
      id: labeled?.id,
      color: isExcluded ? '#9ca3af' : labeled?.color ?? '#111827',
      label: isExcluded ? 'Excluded' : (labeled?.name ?? `#${index + 1}`),
    }
  })

  return (
    <section className="layout">
      {analyzing && !hasSnap ? (
        <div className="player">
          <div className="stage-analyzing" role="status" aria-live="polite">
            <div className="stage-skeleton" aria-hidden />
            <p className="stage-analyzing-title">
              {progress?.message || 'Preparing the first frame…'}
            </p>
            <p className="stage-analyzing-sub">
              Scanning the clip for the clearest frame with the most faces.
            </p>
            {progress && progress.total > 1 && (
              <div className="stage-analyzing-bar" aria-hidden>
                <span
                  style={{
                    width: `${Math.round((progress.current / Math.max(1, progress.total)) * 100)}%`,
                  }}
                />
              </div>
            )}
          </div>
        </div>
      ) : (
      <VideoStage
        src={video.objectUrl}
        width={video.width}
        height={video.height}
        duration={video.duration}
        currentTime={currentTime}
        onTime={setTime}
        onScrubPreview={(t) => detectAt(t)}
        onPlayingChange={(isPlaying) => {
          // Re-detect as soon as playback stops so boxes match the paused frame.
          if (!isPlaying) detectAt(useProject.getState().currentTime, true)
        }}
        hideBoxesWhileMoving
        boxes={onRefFrame ? boxes : []}
        selectedId={selectedId}
        onBoxClick={(index) => {
          if (excluded.has(index)) {
            includeDetection(index)
            return
          }
          // Any box opens the same choice: assign to an existing person or
          // give it a new name. No guessing here.
          const labeled = labels.find((l) => l.refId === activeRefId && l.obsIndex === index)
          setSelectedId(labeled?.id ?? null)
          setDraft(labeled?.name ?? nextLetter(labels.length))
          setRebindIndex(index)
        }}
        onPathClick={(id) => setSelectedId(id)}
      />
      )}
      <aside className="panel sidebar">
        <div className="sidebar-scroll">
          <h2>Name your cast</h2>
          <p className="muted tiny sidebar-hint">
            Drag to any moment and pause — people are detected automatically. Name each person.
            Tag someone again later to add a second reference and improve matching.
          </p>
          <ValidationWarnings />
          <div className="actions compact-actions">
            <button type="button" className="btn" onClick={reset}>
              Start over
            </button>
          </div>

          {analyzing && hasSnap && progress && (
            <ProgressBar
              value={progress.current}
              max={Math.max(1, progress.total)}
              label={progress.message || 'Finding people…'}
              detail={
                progress.phase === 'loading' && progress.total > 1
                  ? `${Math.round((progress.current / progress.total) * 100)}%`
                  : undefined
              }
              indeterminate={
                progress.phase !== 'loading' ||
                progress.current === 0 ||
                progress.total <= 1
              }
            />
          )}

          {rebindIndex != null && !excluded.has(rebindIndex) && (
            <div className="enroll">
              <p className="enroll-title">Who is this?</p>
              {labels.length > 0 && (
                <div className="enroll-chips">
                  {labels.map((l) => (
                    <button
                      key={l.id}
                      type="button"
                      className={`chip-btn${selectedId === l.id ? ' primary' : ''}`}
                      onClick={() => {
                        bindDetection(rebindIndex, l.id)
                        setRebindIndex(null)
                      }}
                    >
                      <PersonAvatar
                        name={l.name}
                        color={l.color}
                        faceThumb={l.faceThumb}
                        size={18}
                      />
                      {l.name}
                    </button>
                  ))}
                </div>
              )}
              <form
                className="enroll-head"
                onSubmit={(e) => {
                  e.preventDefault()
                  addLabel(rebindIndex, draft)
                  setRebindIndex(null)
                }}
              >
                <PersonAvatar
                  name={draft || nextLetter(labels.length)}
                  color={colorForIndex(labels.length)}
                  faceThumb={labelObs[rebindIndex]?.faceThumb}
                  size={36}
                />
                <TextInput
                  id="name"
                  label="New?"
                  value={draft}
                  onChange={(e) => setDraft(e.target.value)}
                  autoFocus
                  autoComplete="off"
                />
              </form>
              <div className="actions compact-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!draft.trim()}
                  onClick={() => {
                    addLabel(rebindIndex, draft)
                    setRebindIndex(null)
                  }}
                >
                  Add
                </button>
                {selectedId && (
                  <button
                    type="button"
                    className="btn"
                    title="Use this box at this moment as another reference for the selected person"
                    onClick={() => {
                      addExtraRef(selectedId, rebindIndex)
                      setRebindIndex(null)
                    }}
                  >
                    Add reference
                  </button>
                )}
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    excludeDetection(rebindIndex)
                    setRebindIndex(null)
                  }}
                >
                  Exclude
                </button>
                <button type="button" className="btn" onClick={() => setRebindIndex(null)}>
                  Done
                </button>
              </div>
            </div>
          )}

          <ul className="list cast-list">
            {labels.map((l) => {
              // All reference moments are equal: one chip per moment.
              const refTimes = [l.time, ...(l.extraRefs ?? []).map((r) => r.time)].sort(
                (a, b) => a - b,
              )
              return (
                <li
                  key={l.id}
                  className={`person-row compact${selectedId === l.id ? ' selected' : ''}`}
                  style={{ ['--person' as string]: l.color }}
                  onClick={() => {
                    setSelectedId(l.id)
                    if (l.refId !== activeRefId) {
                      setActiveRef(l.refId)
                      setTime(l.time)
                    }
                  }}
                >
                  <PersonAvatar name={l.name} color={l.color} faceThumb={l.faceThumb} size={24} />
                  <TextInput
                    value={l.name}
                    aria-label={`Rename ${l.name}`}
                    onChange={(e) => renameLabel(l.id, e.target.value)}
                    onClick={(e) => e.stopPropagation()}
                  />
                  <button
                    type="button"
                    className="btn icon-btn ghost-icon"
                    aria-label={`Remove ${l.name}`}
                    onClick={(e) => {
                      e.stopPropagation()
                      removeLabel(l.id)
                    }}
                  >
                    ×
                  </button>
                  <div className="ref-chips">
                    {refTimes.map((t) => (
                      <span
                        key={t}
                        className="ref-chip"
                        role="button"
                        tabIndex={0}
                        title="Go to this frame"
                        onClick={(e) => {
                          e.stopPropagation()
                          setSelectedId(l.id)
                          setTime(t)
                          detectAt(t, true)
                        }}
                        onKeyDown={(e) => {
                          if (e.key !== 'Enter' && e.key !== ' ') return
                          e.preventDefault()
                          e.stopPropagation()
                          setSelectedId(l.id)
                          setTime(t)
                          detectAt(t, true)
                        }}
                      >
                        {t.toFixed(1)}s
                        <button
                          type="button"
                          className="ref-chip-x"
                          aria-label={`Remove reference at ${t.toFixed(1)}s`}
                          onClick={(e) => {
                            e.stopPropagation()
                            removeExtraRef(l.id, t)
                          }}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                </li>
              )
            })}
          </ul>

          {activeSnap && excluded.size > 0 && (
            <div className="excluded-row">
              {Array.from(excluded).map((i) => (
                <button
                  key={i}
                  type="button"
                  className="chip-btn"
                  onClick={() => includeDetection(i)}
                >
                  Restore #{i + 1}
                </button>
              ))}
            </div>
          )}

          {error && <p className="error">{error}</p>}
        </div>

        <div className="sidebar-footer">
          <button
            type="button"
            className="btn primary"
            disabled={!labels.length || analyzing}
            onClick={() => void runTrack()}
          >
            Track full video
          </button>
          <details className="advanced">
            <summary>Advanced</summary>
            <div className="actions compact-actions">
              <button
                type="button"
                className="btn"
                disabled={analyzing}
                onClick={() => checkpointRef.current?.click()}
              >
                Load checkpoint
              </button>
              <input
                ref={checkpointRef}
                type="file"
                accept="application/json,.json"
                hidden
                onChange={(e) => {
                  const f = e.target.files?.[0]
                  e.target.value = ''
                  if (f) void loadCheckpoint(f)
                }}
              />
            </div>
          </details>
        </div>
      </aside>
    </section>
  )
}

/**
 * Display view of the checklist: tracking before and after the marker is one
 * step now (the engine still reports them separately for resume), so users see
 * a single "Following your cast" entry.
 */
function mergeChecklistForDisplay(steps: ChecklistStep[]): ChecklistStep[] {
  const fwd = steps.find((s) => s.id === 'forward')
  const bak = steps.find((s) => s.id === 'backward')
  if (!fwd || !bak) return steps
  const rank = { pending: 0, active: 1, paused: 2, done: 3 } as const
  const stronger = rank[bak.status] > rank[fwd.status] ? bak : fwd
  const combined: ChecklistStep = {
    ...stronger,
    id: 'forward',
    label: 'Following your cast',
    current: fwd.current + bak.current,
    total: Math.max(1, fwd.total + bak.total),
  }
  return steps
    .filter((s) => s.id !== 'backward')
    .map((s) => (s.id === 'forward' ? combined : s))
}

/**
 * Plays the checklist as a sequence. Each completed step is held for a
 * minimum time so its checkmark draws fully; the next step only advances
 * after the tick animation finishes (plus a short beat). Fast steps (refine,
 * smooth) still get their own spinner phase and animated tick, one by one.
 */
function useStagedChecklist(steps: ChecklistStep[]): ChecklistStep[] {
  const [revealed, setRevealed] = useState(0)
  const [, bump] = useState(0)
  const timerRef = useRef<number | null>(null)
  // Spinner minimum + tick draw (0.42s) + a 0.3s beat before the next step.
  const MIN_MS = 900
  const TICK_MS = 420
  const BEAT_MS = 300

  useEffect(() => {
    const targetDone = steps.filter((s) => s.status === 'done').length
    // A fresh run starts over.
    if (targetDone === 0 && revealed > 0) {
      setRevealed(0)
      return
    }
    if (targetDone <= revealed || timerRef.current != null) return
    timerRef.current = window.setTimeout(() => {
      setRevealed((r) => r + 1)
      // Wait out the tick animation + beat, then allow the next reveal.
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null
        bump((n) => n + 1)
      }, TICK_MS + BEAT_MS)
    }, MIN_MS)
  }, [steps, revealed])

  useEffect(
    () => () => {
      if (timerRef.current != null) window.clearTimeout(timerRef.current)
    },
    [],
  )

  let doneCount = 0
  return steps.map((s) => {
    if (s.status !== 'done') return s
    doneCount += 1
    return doneCount <= revealed ? s : { ...s, status: 'active' as const }
  })
}

function MiniGame() {
  // Pure click-driven: no timers or animation loops, so it cannot compete
  // with the models for CPU while tracking runs.
  const [board, setBoard] = useState<(null | 'x' | 'o')[]>(() => Array(9).fill(null))
  const [won, setWon] = useState<null | 'x' | 'o' | 'draw'>(null)

  const winnerOf = (b: (null | 'x' | 'o')[]) => {
    const lines = [
      [0, 1, 2], [3, 4, 5], [6, 7, 8],
      [0, 3, 6], [1, 4, 7], [2, 5, 8],
      [0, 4, 8], [2, 4, 6],
    ]
    for (const [a, c, d] of lines) if (b[a] && b[a] === b[c] && b[a] === b[d]) return b[a]!
    return b.every(Boolean) ? 'draw' : null
  }

  const play = (i: number) => {
    if (won || board[i]) return
    const next = [...board]
    next[i] = 'x'
    let result = winnerOf(next) as null | 'x' | 'o' | 'draw'
    if (!result) {
      const empty = next.map((v, j) => (v ? -1 : j)).filter((j) => j >= 0)
      // Simple AI: take a win/block, otherwise a corner or center.
      const tryMove = (mark: 'o' | 'x') => {
        for (const j of empty) {
          const probe = [...next]
          probe[j] = mark
          if (winnerOf(probe) === mark) return j
        }
        return -1
      }
      let move = tryMove('o')
      if (move < 0) move = tryMove('x')
      if (move < 0) move = [4, 0, 2, 6, 8].find((j) => empty.includes(j)) ?? empty[0]
      next[move] = 'o'
      result = winnerOf(next)
    }
    setBoard(next)
    setWon(result)
  }

  const reset = () => {
    setBoard(Array(9).fill(null))
    setWon(null)
  }

  const msg =
    won === 'x' ? 'You win!' : won === 'o' ? 'Tough luck' : won === 'draw' ? 'Draw' : 'You are ✕'

  return (
    <details className="mini-game">
      <summary>
        Play while you wait <span className="muted tiny">· {msg}</span>
      </summary>
      <div className="mini-game-body">
        <div className="mini-game-grid" role="grid" aria-label="Tic-tac-toe">
          {board.map((v, i) => (
            <button
              key={i}
              type="button"
              className="mini-cell"
              aria-label={`Cell ${i + 1}${v ? `, ${v}` : ''}`}
              onClick={() => play(i)}
            >
              {v === 'x' ? '✕' : v === 'o' ? '◯' : ''}
            </button>
          ))}
        </div>
        <button type="button" className="btn" onClick={reset}>
          Reset
        </button>
      </div>
    </details>
  )
}

function Tracking() {
  const checklistRaw = useProject((s) => s.checklist)
  const checklistDisplay = useMemo(() => mergeChecklistForDisplay(checklistRaw), [checklistRaw])
  const checklist = useStagedChecklist(checklistDisplay)
  const progress = useProject((s) => s.progress)
  const analyzing = useProject((s) => s.analyzing)
  const trackPaused = useProject((s) => s.trackPaused)
  const pauseTrack = useProject((s) => s.pauseTrack)
  const resumeTrack = useProject((s) => s.resumeTrack)
  const cancelTrack = useProject((s) => s.cancelTrack)
  const saveCheckpoint = useProject((s) => s.saveCheckpoint)
  const seeds = useProject((s) => s.seeds)
  const error = useProject((s) => s.error)
  const active = checklist.find((s) => s.status === 'active' || s.status === 'paused')
  const pct =
    active && active.total > 0
      ? Math.round((active.current / Math.max(1, active.total)) * 100)
      : 0
  const loadingModels = progress?.phase === 'loading'
  const indeterminate =
    !loadingModels &&
    Boolean(active) &&
    active!.status === 'active' &&
    (active!.current === 0 ||
      active!.id === 'enroll' ||
      active!.id === 'refine' ||
      progress?.phase === 'detect')

  return (
    <section className="panel tracking-panel">
      <h2>Following your cast</h2>
      <p className="muted">
        {trackPaused
          ? 'Paused — resume when you’re ready.'
          : progress?.message || 'Working…'}
      </p>

      {loadingModels && progress ? (
        <ProgressBar
          value={progress.current}
          max={Math.max(1, progress.total)}
          label={progress.message}
          detail={
            progress.total > 1
              ? `${Math.round((progress.current / progress.total) * 100)}%`
              : undefined
          }
          indeterminate={progress.current === 0 || progress.total <= 1}
        />
      ) : active ? (
        <ProgressBar
          value={active.current}
          max={Math.max(1, active.total)}
          label={active.label}
          detail={indeterminate ? undefined : `${pct}%`}
          eta={progress?.eta}
          indeterminate={indeterminate}
        />
      ) : null}

      <ul className="checklist compact">
        {checklist.map((s) => (
          <li key={s.id} className={`check-step ${s.status}`}>
            <span className="check-mark" aria-hidden>
              {s.status === 'done' ? (
                <svg className="check-tick" viewBox="0 0 24 24" aria-hidden>
                  <path d="M5 12.5l4.5 4.5L19 7.5" />
                </svg>
              ) : s.status === 'active' ? (
                <span className="check-spinner" />
              ) : (
                <span className="check-dot" />
              )}
            </span>
            <span className="check-label">{s.label}</span>
          </li>
        ))}
      </ul>

      {error && <p className="error">{error}</p>}

      {analyzing && <MiniGame />}

      <div className="actions">
        {analyzing && !trackPaused && (
          <button type="button" className="btn" onClick={pauseTrack}>
            Pause
          </button>
        )}
        {trackPaused && (
          <button type="button" className="btn primary" onClick={() => void resumeTrack()}>
            Resume
          </button>
        )}
        <button type="button" className="btn" disabled={!seeds?.length} onClick={saveCheckpoint}>
          Save progress
        </button>
        <button type="button" className="btn" onClick={cancelTrack}>
          Cancel
        </button>
      </div>
    </section>
  )
}

function Checking() {
  const video = useProject((s) => s.video)!
  const labels = useProject((s) => s.labels)
  const paths = useProject((s) => s.paths)
  const frames = useProject((s) => s.frames)
  const currentTime = useProject((s) => s.currentTime)
  const setTime = useProject((s) => s.setTime)
  const selectedId = useProject((s) => s.selectedId)
  const setSelectedId = useProject((s) => s.setSelectedId)
  const filterSelected = useProject((s) => s.filterSelected)
  const setFilterSelected = useProject((s) => s.setFilterSelected)
  const checkIssues = useProject((s) => s.checkIssues)
  const checkIndex = useProject((s) => s.checkIndex)
  const advanceCheck = useProject((s) => s.advanceCheck)
  const resolveCheckIssue = useProject((s) => s.resolveCheckIssue)
  const goToReview = useProject((s) => s.goToReview)
  const backToLabel = useProject((s) => s.backToLabel)
  const drawMode = useProject((s) => s.drawMode)
  const setDrawMode = useProject((s) => s.setDrawMode)
  const scanReviewFrame = useProject((s) => s.scanReviewFrame)
  const analyzing = useProject((s) => s.analyzing)
  const reviewBoxes = useProject((s) => s.reviewBoxes)
  const reassignPersonAtTime = useProject((s) => s.reassignPersonAtTime)
  const excludePersonAtTime = useProject((s) => s.excludePersonAtTime)
  const undoCorrection = useProject((s) => s.undoCorrection)
  const correctionStack = useProject((s) => s.correctionStack)
  const lastCorrectionNote = useProject((s) => s.lastCorrectionNote)

  const [picked, setPicked] = useState<BBox | null>(null)

  const issue = checkIssues[checkIndex] ?? null
  const person = labels.find((l) => l.id === (issue?.personId ?? selectedId))
  const selected = labels.find((l) => l.id === selectedId) ?? null

  const pathList = useMemo(
    () =>
      labels.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        path: paths[l.id] ?? [],
      })),
    [labels, paths],
  )

  const frameDets = useMemo(() => detsNearTime(frames, currentTime), [frames, currentTime])

  // Fresh detections take over the overlay while reviewing; otherwise show
  // the tracked boxes on the current frame.
  const boxes = useMemo(() => {
    if (reviewBoxes.length) {
      return reviewBoxes.map((b, i) => ({
        box: b,
        color: '#f59e0b',
        label: 'Detected',
        index: 1000 + i,
      }))
    }
    return frameDets.map((d, i) => ({
      box: d.box,
      color: d.color,
      label: d.name,
      id: d.id,
      index: i,
    }))
  }, [frameDets, reviewBoxes])

  const jumpTo = (time: number, personId?: string) => {
    setTime(time)
    if (personId) setSelectedId(personId)
  }

  const assignPicked = () => {
    if (!picked || !selectedId) return
    reassignPersonAtTime(selectedId, picked)
    setPicked(null)
  }

  return (
    <section className="layout">
      <VideoStage
        src={video.objectUrl}
        width={video.width}
        height={video.height}
        duration={video.duration}
        currentTime={currentTime}
        onTime={setTime}
        paths={pathList}
        boxes={boxes}
        hideBoxesWhileMoving
        timeMin={0}
        filterId={filterSelected ? selectedId : null}
        selectedId={selectedId}
        drawMode={drawMode}
        onDrawBox={(box) => {
          if (selectedId) {
            reassignPersonAtTime(selectedId, box)
            setPicked(null)
          } else {
            setPicked(box)
          }
        }}
        onBoxClick={(index) => {
          if (index >= 1000) {
            // A freshly detected person: assign straight to the selected cast
            // member and propagate, or hold it if nobody is selected yet.
            const b = reviewBoxes[index - 1000]
            if (!b) return
            if (selectedId) {
              reassignPersonAtTime(selectedId, b)
              setPicked(null)
            } else {
              setPicked(b)
            }
            return
          }
          const det = frameDets[index]
          if (!det) return
          setSelectedId(det.id)
          setPicked(det.box)
        }}
        onPathClick={(id) => setSelectedId(id)}
      />
      <aside className="panel sidebar review-panel">
        <div className="sidebar-scroll">
          <h2>Checking</h2>
          <p className="muted tiny sidebar-hint">
            Inspect any frame and fix boxes here. Corrections follow the person into neighbouring
            frames automatically.
          </p>

          <Switch
            checked={filterSelected}
            onChange={setFilterSelected}
            label="Show only selected"
          />

          <ul className="list person-pick">
            {labels.map((l) => (
              <li
                key={l.id}
                className={`person-row${selectedId === l.id ? ' selected' : ''}`}
                style={{ ['--person' as string]: l.color }}
                onClick={() => setSelectedId(l.id)}
              >
                <PersonAvatar name={l.name} color={l.color} faceThumb={l.faceThumb} size={28} />
                <strong>{l.name}</strong>
              </li>
            ))}
          </ul>

          <div className="actions compact-actions">
            <button
              type="button"
              className={`btn${drawMode ? ' primary' : ''}`}
              disabled={!selectedId}
              onClick={() => setDrawMode(!drawMode)}
            >
              {drawMode ? 'Drawing… drag on video' : 'Draw box'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!selectedId}
              onClick={() => selectedId && excludePersonAtTime(selectedId)}
            >
              Clear here
            </button>
            <button
              type="button"
              className="btn"
              disabled={analyzing}
              onClick={() => void scanReviewFrame()}
            >
              {analyzing ? 'Finding…' : 'Detect people'}
            </button>
            <button
              type="button"
              className="btn"
              disabled={!correctionStack.length}
              onClick={undoCorrection}
            >
              Undo
            </button>
          </div>

          {picked && (
            <div className="check-card">
              <p className="muted tiny" style={{ margin: 0 }}>
                Box picked at {currentTime.toFixed(2)}s
              </p>
              <p className="check-msg">
                Assign it to <strong>{selected?.name ?? 'a person'}</strong> and propagate to
                nearby frames?
              </p>
              <div className="actions compact-actions">
                <button
                  type="button"
                  className="btn primary"
                  disabled={!selectedId}
                  onClick={assignPicked}
                >
                  Assign{selected ? ` to ${selected.name}` : ''}
                </button>
                <button type="button" className="btn" onClick={() => setPicked(null)}>
                  Cancel
                </button>
              </div>
            </div>
          )}

          {lastCorrectionNote && <p className="muted tiny">{lastCorrectionNote}</p>}

          {issue && person ? (
            <div className="check-card">
              <p className="muted tiny" style={{ margin: 0 }}>
                Soft spot {checkIndex + 1} of {checkIssues.length}
              </p>
              <div className="check-card-head">
                <PersonAvatar
                  name={person.name}
                  color={person.color}
                  faceThumb={person.faceThumb}
                  size={32}
                />
                <div>
                  <strong>{person.name}</strong>
                  <p className="muted tiny" style={{ margin: 0 }}>
                    {issue.kind === 'jump' ? 'Sudden jump' : 'Long gap'} · {issue.time.toFixed(1)}s
                  </p>
                </div>
              </div>
              <p className="check-msg">{issue.message}</p>
              <div className="actions compact-actions">
                <button
                  type="button"
                  className="btn"
                  onClick={() => jumpTo(issue.time, issue.personId)}
                >
                  Show frame
                </button>
                <button
                  type="button"
                  className="btn primary"
                  onClick={() => resolveCheckIssue('confirm')}
                >
                  Confirm fix
                </button>
                <button type="button" className="btn" onClick={() => resolveCheckIssue('skip')}>
                  Skip
                </button>
              </div>
              {checkIssues.length > 1 && (
                <button type="button" className="btn" onClick={advanceCheck}>
                  Next soft spot
                </button>
              )}
            </div>
          ) : (
            <p className="muted tiny">
              No soft spots flagged. You can still pick a person and correct boxes at any frame.
            </p>
          )}

          {checkIssues.length > 1 && (
            <ul className="list check-jump-list">
              {checkIssues.map((it, i) => {
                const p = labels.find((l) => l.id === it.personId)
                return (
                  <li key={`${it.personId}-${it.time}-${i}`}>
                    <button
                      type="button"
                      className={`check-jump${i === checkIndex ? ' selected' : ''}`}
                      onClick={() => jumpTo(it.time, it.personId)}
                    >
                      <span
                        className="dot"
                        style={{ background: p?.color ?? '#f59e0b' }}
                        aria-hidden
                      />
                      <span>{p?.name ?? it.personId}</span>
                      <span className="muted tiny">{it.time.toFixed(1)}s</span>
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
        <div className="sidebar-footer">
          <button type="button" className="btn primary" onClick={goToReview}>
            Continue to framing
          </button>
          <button type="button" className="btn" onClick={backToLabel}>
            Back to cast
          </button>
        </div>
      </aside>
    </section>
  )
}

function Review() {
  const video = useProject((s) => s.video)!
  const labels = useProject((s) => s.labels)
  const paths = useProject((s) => s.paths)
  const currentTime = useProject((s) => s.currentTime)
  const setTime = useProject((s) => s.setTime)
  const reset = useProject((s) => s.reset)
  const selectedId = useProject((s) => s.selectedId)
  const setSelectedId = useProject((s) => s.setSelectedId)
  const filterSelected = useProject((s) => s.filterSelected)
  const setFilterSelected = useProject((s) => s.setFilterSelected)
  const smoothStrength = useProject((s) => s.smoothStrength)
  const setSmoothStrength = useProject((s) => s.setSmoothStrength)
  const framing = useProject((s) => s.framing)
  const setFraming = useProject((s) => s.setFraming)
  const punchIn = useProject((s) => s.punchIn)
  const setPunchIn = useProject((s) => s.setPunchIn)
  const exportQuality = useProject((s) => s.exportQuality)
  const setExportQuality = useProject((s) => s.setExportQuality)
  const generateAllPreviews = useProject((s) => s.generateAllPreviews)
  const saveCheckpoint = useProject((s) => s.saveCheckpoint)
  const backToCheck = useProject((s) => s.backToCheck)
  const seeds = useProject((s) => s.seeds)
  const analyzing = useProject((s) => s.analyzing)

  const pathList = useMemo(
    () =>
      labels.map((l) => ({
        id: l.id,
        name: l.name,
        color: l.color,
        path: paths[l.id] ?? [],
      })),
    [labels, paths],
  )

  const crop = useMemo(() => {
    const id = selectedId ?? labels[0]?.id
    if (!id || !paths[id]?.length) return null
    return cropAtTime(paths[id], currentTime, video.width, video.height, '9:16', framing, punchIn)
  }, [selectedId, labels, paths, currentTime, video, framing, punchIn])

  return (
    <section className="layout">
      <VideoStage
        src={video.objectUrl}
        width={video.width}
        height={video.height}
        duration={video.duration}
        currentTime={currentTime}
        onTime={setTime}
        paths={pathList}
        timeMin={0}
        filterId={filterSelected ? selectedId : null}
        selectedId={selectedId}
        showCrop={crop}
        onPathClick={(id) => setSelectedId(id)}
      />
      <aside className="panel sidebar review-panel">
        <div className="sidebar-scroll">
          <h2>Frame &amp; export</h2>
          <p className="muted tiny sidebar-hint">
            Tune the crop, then generate fancams. Export uses source {video.fps.toFixed(2)} fps
            and your chosen resolution.
          </p>

          <ul className="list person-pick">
            {labels.map((l) => (
              <li
                key={l.id}
                className={`person-row${selectedId === l.id ? ' selected' : ''}`}
                style={{ ['--person' as string]: l.color }}
                onClick={() => setSelectedId(l.id)}
              >
                <PersonAvatar name={l.name} color={l.color} faceThumb={l.faceThumb} size={28} />
                <strong>{l.name}</strong>
              </li>
            ))}
          </ul>

          <Switch
            checked={filterSelected}
            onChange={setFilterSelected}
            label="Show only selected person"
          />

          <Slider
            label="Smooth"
            min={0}
            max={1}
            step={0.05}
            value={smoothStrength}
            onChange={setSmoothStrength}
            display={
              smoothStrength < 0.35
                ? 'Responsive'
                : smoothStrength > 0.7
                  ? 'Super smooth'
                  : 'Balanced'
            }
          />

          <SelectField
            label="Framing"
            value={framing}
            onChange={(e) => setFraming(e.target.value as typeof framing)}
          >
            <option value="full_body">Full body · more space</option>
            <option value="upper">Upper body</option>
            <option value="tight">Tight fit</option>
          </SelectField>

          <Slider
            label="Zoom"
            min={0.85}
            max={1.6}
            step={0.05}
            value={punchIn}
            onChange={setPunchIn}
            display={`${punchIn.toFixed(2)}×`}
          />

          <SelectField
            label="Export quality"
            value={exportQuality}
            onChange={(e) => setExportQuality(e.target.value as ExportQuality)}
          >
            {(Object.keys(EXPORT_PRESETS) as ExportQuality[]).map((q) => {
              const size = resolveExportSize(q, video.width, video.height)
              const extra =
                q === 'source'
                  ? ` · ${size.outW}×${size.outH}`
                  : size.outH > video.height
                    ? ' · upscales'
                    : ''
              return (
                <option key={q} value={q}>
                  {EXPORT_PRESETS[q].label}
                  {extra}
                </option>
              )
            })}
          </SelectField>
        </div>
        <div className="sidebar-footer">
          <button
            type="button"
            className="btn primary"
            disabled={analyzing || !labels.length}
            onClick={() => void generateAllPreviews()}
          >
            Generate all · {EXPORT_PRESETS[exportQuality].short}
          </button>
          <div className="actions compact-actions" style={{ marginTop: 0 }}>
            <button
              type="button"
              className="btn"
              disabled={!seeds?.length}
              onClick={saveCheckpoint}
            >
              Save
            </button>
            <button type="button" className="btn" onClick={backToCheck}>
              Back
            </button>
            <button type="button" className="btn" onClick={reset}>
              New clip
            </button>
          </div>
        </div>
      </aside>
    </section>
  )
}

function Previews() {
  const labels = useProject((s) => s.labels)
  const exports = useProject((s) => s.exports)
  const exportingAll = useProject((s) => s.exportingAll)
  const exportPaused = useProject((s) => s.exportPaused)
  const exportQuality = useProject((s) => s.exportQuality)
  const downloadPerson = useProject((s) => s.downloadPerson)
  const backToReview = useProject((s) => s.backToReview)
  const reset = useProject((s) => s.reset)
  const generateAllPreviews = useProject((s) => s.generateAllPreviews)
  const pauseExport = useProject((s) => s.pauseExport)
  const error = useProject((s) => s.error)
  const [selectedId, setSelectedId] = useState<string | null>(labels[0]?.id ?? null)
  const video = useProject((s) => s.video)

  const demoMode = exportQuality === 'demo'
  const entries = demoMode
    ? [
        {
          id: DEMO_EXPORT_ID,
          name: 'Tracking demo',
          color: '#111827',
          faceThumb: undefined as string | undefined,
        },
      ]
    : labels.map((l) => ({ id: l.id, name: l.name, color: l.color, faceThumb: l.faceThumb }))
  const jobs = entries.map((e) => exports[e.id]).filter(Boolean)
  const selected = selectedId ? exports[selectedId] : null
  const selectedLabel = entries.find((l) => l.id === selectedId)
  const ready = jobs.filter((j) => j.url).length
  const total = entries.length

  // Demo mode has a single job: keep it selected.
  useEffect(() => {
    if (demoMode && selectedId !== DEMO_EXPORT_ID) setSelectedId(DEMO_EXPORT_ID)
  }, [demoMode, selectedId])

  return (
    <section className="previews-page">
      <div className="panel previews-toolbar">
        <div>
          <h2>Your fancams</h2>
          <p className="muted">
            {exportingAll
              ? `Rendering ${ready}/${total} — pick anyone who’s ready to watch.`
              : exportPaused
                ? `Paused · ${ready}/${total} ready. Resume or download what’s done.`
                : ready
                  ? `${ready}/${total} ready — select a person on the left.`
                  : 'Generate vertical fancams, then preview one at a time.'}
          </p>
          {error && <p className="error">{error}</p>}
        </div>
        <div className="actions" style={{ marginTop: 0 }}>
          {exportingAll ? (
            <button type="button" className="btn" onClick={pauseExport}>
              Pause export
            </button>
          ) : (
            <button
              type="button"
              className="btn primary"
              onClick={() => void generateAllPreviews()}
            >
              {exportPaused ? 'Resume export' : ready ? 'Re-render missing' : 'Generate all'}
            </button>
          )}
          <button type="button" className="btn" disabled={exportingAll} onClick={backToReview}>
            Back
          </button>
          <button type="button" className="btn" disabled={exportingAll} onClick={reset}>
            New clip
          </button>
        </div>
      </div>

      <div className="previews-split">
        <ul className="cast-rail" aria-label="Cast">
          <li className="cast-rail-title">{demoMode ? 'Exports' : 'Cast'}</li>
          {entries.map((l) => {
            const j = exports[l.id]
            const pct = j?.url ? 1 : Math.max(0, Math.min(1, j?.progress ?? 0))
            const incomplete = Boolean(
              !j?.url && !j?.error && (exportingAll || exportPaused || (pct > 0 && pct < 1)),
            )
            const status = j?.error
              ? 'err'
              : j?.url
                ? 'ready'
                : incomplete
                  ? 'busy'
                  : 'idle'
            const statusText =
              status === 'err'
                ? 'Error'
                : status === 'ready'
                  ? 'Ready'
                  : status === 'busy'
                    ? `${Math.round(pct * 100)}%`
                    : 'Queued'
            return (
              <li key={l.id}>
                <button
                  type="button"
                  className={`cast-item${selectedId === l.id ? ' is-active' : ''}${
                    incomplete ? ' has-prog' : ''
                  }`}
                  style={{ ['--person' as string]: l.color }}
                  onClick={() => setSelectedId(l.id)}
                  aria-current={selectedId === l.id ? 'true' : undefined}
                >
                  <PersonAvatar name={l.name} color={l.color} faceThumb={l.faceThumb} size={36} />
                  <span className="cast-copy">
                    <span className="cast-name">{l.name}</span>
                    <span className="cast-meta">
                      {status === 'busy'
                        ? j?.eta
                          ? `Rendering · ${j.eta}`
                          : 'Rendering…'
                        : status === 'ready'
                          ? 'Tap to play'
                          : 'In queue'}
                    </span>
                  </span>
                  {status !== 'ready' && (
                    <span className={`cast-badge ${status === 'idle' ? '' : status}`}>
                      {statusText}
                    </span>
                  )}
                  {incomplete && (
                    <ProgressBar
                      compact
                      value={pct}
                      max={1}
                      color={l.color}
                      detail={`${Math.round(pct * 100)}%`}
                      eta={j?.eta}
                    />
                  )}
                </button>
              </li>
            )
          })}
        </ul>

        <div className="preview-stage">
          {selectedLabel ? (
            <>
              <div className="preview-head">
                <PersonAvatar
                  name={selectedLabel.name}
                  color={selectedLabel.color}
                  faceThumb={selectedLabel.faceThumb}
                  size={40}
                />
                <div>
                  <h3>{selectedLabel.name}</h3>
                  {selected?.url ? (
                    <button
                      type="button"
                      className="btn primary"
                      onClick={() => downloadPerson(selectedLabel.id)}
                    >
                      Download
                    </button>
                  ) : (
                    <p className="muted tiny">Waiting for this render…</p>
                  )}
                </div>
              </div>
              {selected?.url ? (
                <VideoStage
                  key={selected.url}
                  src={selected.url}
                  width={demoMode && video ? video.width : 1080}
                  height={demoMode && video ? video.height : 1920}
                  duration={0}
                  currentTime={0}
                  onTime={() => undefined}
                  emptyHint="Preview unavailable"
                  defaultMuted={false}
                />
              ) : selected && !selected.error ? (
                <div className="preview-empty detail">
                  <ProgressBar
                    value={Math.max(0, Math.min(1, selected.progress ?? 0))}
                    max={1}
                    label="Rendering"
                    detail={`${Math.round(Math.max(0, Math.min(1, selected.progress ?? 0)) * 100)}%`}
                    eta={selected.eta}
                    color={selectedLabel.color}
                  />
                </div>
              ) : (
                <div className="preview-empty detail">
                  {selected?.error ? selected.error : 'Still rendering…'}
                </div>
              )}
            </>
          ) : (
            <div className="preview-empty detail">Select someone from the cast.</div>
          )}
        </div>
      </div>
    </section>
  )
}
