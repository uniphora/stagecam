type Props = {
  name: string
  color: string
  faceThumb?: string | null
  size?: number
  className?: string
}

export function PersonAvatar({ name, color, faceThumb, size = 36, className }: Props) {
  const initial = (name.trim().slice(0, 1) || '?').toUpperCase()
  return (
    <span
      className={`person-avatar${className ? ` ${className}` : ''}`}
      style={{
        width: size,
        height: size,
        background: faceThumb ? '#1c1917' : color,
        ['--person' as string]: color,
      }}
      aria-hidden
    >
      {faceThumb ? (
        <img src={faceThumb} alt="" draggable={false} />
      ) : (
        <span className="person-avatar-initial">{initial}</span>
      )}
    </span>
  )
}
