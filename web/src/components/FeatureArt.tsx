/**
 * Home feature illustrations: four minimal scenes on one shared grid.
 * Flat line art, one accent, subtle breathing/pulse animations only
 * (transform and opacity, disabled under prefers-reduced-motion).
 */

import type { ReactNode } from 'react'

const INK = '#111827'
const LINE = '#e5e7eb'
const MUTE = '#d1d5db'
const PAPER = '#ffffff'
const ACCENT = '#3b6ea8'

const W = 320
const H = 180

function Frame({ children }: { children: ReactNode }) {
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="feat-svg" focusable="false">
      {children}
    </svg>
  )
}

/** Full-body performer, feet at (0, 0). Parts are animated by CSS classes. */
function Figure({ fill = MUTE }: { fill?: string }) {
  return (
    <g className="dancer" fill={fill}>
      <g className="df-head">
        <circle cx="0" cy="-41" r="4" />
        <path d="M0 -37v2" stroke={fill} strokeWidth="2" strokeLinecap="round" />
      </g>
      <path className="df-body" d="M-4.5 -35h9l-1 13h-7z" />
      <g className="df-arm df-arm-l" stroke={fill} strokeWidth="2.2" strokeLinecap="round" fill="none">
        <path d="M-4 -34l-3.2 10" />
      </g>
      <g className="df-arm df-arm-r" stroke={fill} strokeWidth="2.2" strokeLinecap="round" fill="none">
        <path d="M4 -34l3.2 10" />
      </g>
      <g className="df-leg df-leg-l" stroke={fill} strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M-2 -22l-1 22" />
      </g>
      <g className="df-leg df-leg-r" stroke={fill} strokeWidth="2.6" strokeLinecap="round" fill="none">
        <path d="M2 -22l1 22" />
      </g>
    </g>
  )
}

/** Corner-bracket box around a figure. */
function Brackets({
  w,
  h,
  color,
}: {
  w: number
  h: number
  color: string
}) {
  const l = -w / 2
  const r = w / 2
  const t = -h
  const b = 4
  const c = 6
  return (
    <g stroke={color} strokeWidth="1.4" fill="none" strokeLinecap="round" opacity="0.6">
      <path d={`M${l} ${t + c}V${t}H${l + c}`} />
      <path d={`M${r - c} ${t}H${r}V${t + c}`} />
      <path d={`M${l} ${b - c}V${b}H${l + c}`} />
      <path d={`M${r - c} ${b}H${r}V${b - c}`} />
    </g>
  )
}

function PrivacyArt() {
  return (
    <Frame>
      {/* device frame */}
      <rect x="64" y="38" width="192" height="104" rx="10" fill={PAPER} stroke={INK} strokeWidth="1.4" />
      <path d="M64 56h192" stroke={LINE} />
      <circle cx="75" cy="47" r="2" fill={MUTE} />
      <circle cx="83" cy="47" r="2" fill={MUTE} />

      {/* lock, centred in the screen area */}
      <g transform="translate(160 98)">
        <g className="fx-breathe">
          <path
            d="M-9 -6v-5a9 9 0 0 1 18 0v5"
            fill="none"
            stroke={INK}
            strokeWidth="2.4"
            strokeLinecap="round"
          />
          <rect x="-14" y="-6" width="28" height="22" rx="4" fill={PAPER} stroke={INK} strokeWidth="2" />
          <circle cx="0" cy="3" r="2.4" fill={ACCENT} />
          <path d="M0 5v4" stroke={ACCENT} strokeWidth="2" strokeLinecap="round" />
        </g>
      </g>

      {/* local analysis progress, with a realistic uneven cadence */}
      <g transform="translate(130 124)">
        <rect x="0" y="0" width="60" height="4" rx="2" fill={LINE} />
        <rect className="fx-privacy-progress" x="0" y="0" width="60" height="4" rx="2" fill={ACCENT} />
      </g>

      {/* base */}
      <path d="M50 142h220l-8 7H58z" fill={PAPER} stroke={INK} strokeWidth="1.4" strokeLinejoin="round" />
    </Frame>
  )
}

function IdentitiesArt() {
  // Three performers run a synced group choreography: formations shift on a
  // shared 16s loop while each dancer keeps the same beat. The tracking box
  // follows the same path a hair behind, with a tiny wobble, so it reads as a
  // tracker that is slightly imperfect instead of welded to the body.
  const cast = [
    { label: 'A', color: '#6b8fb8', fill: '#a8a29e', cast: 'fx-cast-a', dance: 'fx-dance-a' },
    { label: 'B', color: '#b8849b', fill: '#b8b2ac', cast: 'fx-cast-b', dance: 'fx-dance-b' },
    { label: 'C', color: '#7fa89c', fill: '#c4beb6', cast: 'fx-cast-c', dance: 'fx-dance-c' },
  ]
  return (
    <Frame>
      {/* stage floor with a slight perspective */}
      <path d="M18 108h284L282 160H38z" fill="#fafaf9" />
      <path d="M18 108h284" stroke={LINE} strokeWidth="1.4" />
      <path d="M38 160h244" stroke={LINE} strokeWidth="1.4" />
      {/* back curtain hint */}
      <path d="M18 108V54c0-6 4-10 10-10h264c6 0 10 4 10 10v54" fill="none" stroke={LINE} strokeWidth="1.4" />
      <path d="M18 54h284" stroke={LINE} strokeDasharray="2 6" />

      {cast.map((p) => (
        <g key={p.label} className={`fx-cast ${p.cast}`}>
          {/* the body dances on the beat */}
          <g className={`dancer ${p.dance}`}>
            <Figure fill={p.fill} />
          </g>
          {/* the tracker trails the body slightly and drifts within a pixel */}
          <g className="fx-track">
            <g className="fx-track-wobble">
              <Brackets w={26} h={50} color={p.color} />
            </g>
            <g transform="translate(0 -58)">
              <rect x="-8" y="-8" width="16" height="13" rx="3" fill={p.color} opacity="0.85" />
              <text
                x="0"
                y="2.5"
                fontSize="8"
                fontWeight="600"
                fill="#fff"
                textAnchor="middle"
                fontFamily="system-ui"
              >
                {p.label}
              </text>
            </g>
          </g>
        </g>
      ))}
    </Frame>
  )
}

function ExportArt() {
  // A single centered portrait fancam, built from a wide source, with a
  // crop window that eases across it. No decorative badge or side labels.
  return (
    <Frame>
      {/* wide source, kept small and behind the main output */}
      <g transform="translate(100 58)" opacity="0.72">
        <rect width="120" height="48" rx="5" fill={PAPER} stroke={LINE} strokeWidth="1.3" />
        <circle cx="34" cy="34" r="4" fill={MUTE} />
        <path d="M34 38c-4 0-6 2.5-6 5.5V48h12v-4.5c0-3-2-5.5-6-5.5z" fill={MUTE} />
        <circle cx="60" cy="34" r="4" fill={MUTE} />
        <path d="M60 38c-4 0-6 2.5-6 5.5V48h12v-4.5c0-3-2-5.5-6-5.5z" fill={MUTE} />
        <circle cx="86" cy="34" r="4" fill={MUTE} />
        <path d="M86 38c-4 0-6 2.5-6 5.5V48h12v-4.5c0-3-2-5.5-6-5.5z" fill={MUTE} />
        <g className="fx-crop-out">
          <rect x="48" y="4" width="24" height="40" fill="none" stroke={ACCENT} strokeWidth="1.6" rx="3" />
        </g>
      </g>

      {/* the main result: centered in the 320×180 illustration */}
      <g transform="translate(136 34)">
        <rect width="48" height="92" rx="6" fill={PAPER} stroke={INK} strokeWidth="1.5" />
        <rect x="6" y="6" width="36" height="80" rx="4" fill="#f9fafb" stroke={LINE} />
        <circle className="fx-export-head" cx="24" cy="40" r="8" fill={MUTE} />
        <path
          className="fx-export-body"
          d="M24 49c-6.5 0-11 5-11 11v14h22V60c0-6-4.5-11-11-11z"
          fill={MUTE}
        />
        <path d="M14 80h20" stroke={LINE} strokeWidth="2" strokeLinecap="round" />
      </g>
    </Frame>
  )
}

function SpeedArt() {
  return (
    <Frame>
      {/* chip */}
      <g transform="translate(120 66)">
        <rect width="80" height="64" rx="8" fill={PAPER} stroke={INK} strokeWidth="1.4" />
        <rect x="14" y="14" width="52" height="36" rx="3" fill="#f9fafb" stroke={LINE} />
        <path className="fx-bolt" d="M43 20l-9 14h7l-2 10 9-14h-6z" fill={ACCENT} />
        <g stroke={INK} strokeWidth="1.6" strokeLinecap="round">
          <path d="M16 -6v6M32 -6v6M48 -6v6M64 -6v6" />
          <path d="M16 64v6M32 64v6M48 64v6M64 64v6" />
          <path d="M-6 16h6M-6 32h6M-6 48h6" />
          <path d="M80 16h6M80 32h6M80 48h6" />
        </g>
      </g>

      {/* speed ticks */}
      <g className="fx-ticks" stroke={MUTE} strokeWidth="2" strokeLinecap="round">
        <path d="M216 72h20" />
        <path d="M222 88h26" />
        <path d="M216 104h16" />
      </g>
    </Frame>
  )
}

export function FeatureArt({ kind }: { kind: 'privacy' | 'tracking' | 'export' | 'speed' }) {
  if (kind === 'privacy') return <PrivacyArt />
  if (kind === 'tracking') return <IdentitiesArt />
  if (kind === 'export') return <ExportArt />
  return <SpeedArt />
}
