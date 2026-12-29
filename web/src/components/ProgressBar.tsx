type Props = {
  value: number
  max?: number
  label?: string
  detail?: string
  eta?: string | null
  color?: string
  indeterminate?: boolean
  compact?: boolean
}

export function ProgressBar({
  value,
  max = 1,
  label,
  detail,
  eta,
  color = '#111827',
  indeterminate = false,
  compact = false,
}: Props) {
  const pct = max > 0 ? Math.max(0, Math.min(1, value / max)) : 0
  // `eta` is already a display string like "MM:SS left" or "--:-- left"
  const right = [detail, eta || null].filter(Boolean).join(' · ')
  return (
    <div className={`prog${compact ? ' compact' : ''}`}>
      {(label || right) && (
        <div className="prog-meta">
          {label && <span className="prog-label">{label}</span>}
          {right && <span className="prog-detail">{right}</span>}
        </div>
      )}
      <div
        className={`prog-track${indeterminate ? ' indeterminate' : ''}`}
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={indeterminate ? undefined : Math.round(pct * 100)}
        aria-label={label || 'Progress'}
      >
        <div
          className="prog-fill"
          style={{
            width: indeterminate ? undefined : `${pct * 100}%`,
            background: color,
          }}
        />
      </div>
    </div>
  )
}
