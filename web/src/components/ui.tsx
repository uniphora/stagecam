import type { InputHTMLAttributes, ReactNode, SelectHTMLAttributes } from 'react'

type SwitchProps = {
  checked: boolean
  onChange: (checked: boolean) => void
  label: string
  id?: string
  disabled?: boolean
}

export function Switch({ checked, onChange, label, id, disabled }: SwitchProps) {
  const sid = id ?? `sw-${label.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <label className={`switch${disabled ? ' disabled' : ''}`} htmlFor={sid}>
      <input
        id={sid}
        type="checkbox"
        role="switch"
        checked={checked}
        disabled={disabled}
        onChange={(e) => onChange(e.target.checked)}
      />
      <span className="switch-track" aria-hidden>
        <span className="switch-thumb" />
      </span>
      <span className="switch-label">{label}</span>
    </label>
  )
}

type SliderProps = {
  label: string
  value: number
  min: number
  max: number
  step?: number
  onChange: (v: number) => void
  display?: string
  id?: string
}

export function Slider({ label, value, min, max, step = 0.01, onChange, display, id }: SliderProps) {
  const sid = id ?? `sl-${label.replace(/\s+/g, '-').toLowerCase()}`
  const pct = ((value - min) / Math.max(1e-9, max - min)) * 100
  return (
    <label className="field slider-field" htmlFor={sid}>
      <span className="field-head">
        <span>{label}</span>
        {display != null && <span className="field-value">{display}</span>}
      </span>
      <input
        id={sid}
        className="slider"
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ ['--pct' as string]: `${pct}%` }}
        onChange={(e) => onChange(Number(e.target.value))}
      />
    </label>
  )
}

type SelectProps = SelectHTMLAttributes<HTMLSelectElement> & {
  label: string
  children: ReactNode
}

export function SelectField({ label, id, children, className, ...rest }: SelectProps) {
  const sid = id ?? `sel-${label.replace(/\s+/g, '-').toLowerCase()}`
  return (
    <label className="field" htmlFor={sid}>
      <span className="field-head">
        <span>{label}</span>
      </span>
      <div className="select-wrap">
        <select id={sid} className={`select${className ? ` ${className}` : ''}`} {...rest}>
          {children}
        </select>
      </div>
    </label>
  )
}

type TextInputProps = InputHTMLAttributes<HTMLInputElement> & {
  label?: string
}

export function TextInput({ label, id, className, ...rest }: TextInputProps) {
  const sid = id ?? (label ? `ti-${label.replace(/\s+/g, '-').toLowerCase()}` : undefined)
  if (!label) {
    return <input id={sid} className={`text-input${className ? ` ${className}` : ''}`} {...rest} />
  }
  return (
    <label className="field" htmlFor={sid}>
      <span className="field-head">
        <span>{label}</span>
      </span>
      <input id={sid} className={`text-input${className ? ` ${className}` : ''}`} {...rest} />
    </label>
  )
}
