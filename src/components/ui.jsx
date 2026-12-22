import { useEffect, useState } from 'react'
import { cx } from '../lib/utils.js'

export function Button({ variant = 'primary', size = 'md', className, loading, disabled, children, ...p }) {
  const v = {
    primary: 'bg-moss text-white hover:bg-moss-dark',
    secondary: 'bg-card text-ink border border-line hover:bg-paper',
    ghost: 'text-ink-soft hover:bg-line/50',
    danger: 'bg-card text-rust border border-rust/30 hover:bg-rust-light',
  }[variant]
  const s = { sm: 'h-8 px-3 text-[13px]', md: 'h-10 px-4 text-sm', lg: 'h-12 px-5 text-[15px]' }[size]
  return (
    <button
      className={cx('inline-flex items-center justify-center gap-2 rounded-[10px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-moss/30 disabled:opacity-50 disabled:pointer-events-none', v, s, className)}
      {...p}
      disabled={loading || disabled}
    >
      {loading && <Spinner className="h-4 w-4" />}
      {children}
    </button>
  )
}

export function Spinner({ className = 'h-5 w-5' }) {
  return <span className={cx('inline-block animate-spin rounded-full border-2 border-current border-r-transparent', className)} />
}

export function Card({ className, children, ...p }) {
  return <div className={cx('rounded-2xl border border-line bg-card', className)} {...p}>{children}</div>
}

export function Field({ label, hint, error, children, className }) {
  return (
    <label className={cx('block', className)}>
      {label && <span className="label">{label}</span>}
      {children}
      {hint && !error && <span className="mt-1 block text-xs text-ink-faint">{hint}</span>}
      {error && <span className="mt-1 block text-xs font-medium text-rust">{error}</span>}
    </label>
  )
}

const BADGE = {
  paid: ['Paid', 'bg-moss-light text-moss'],
  paid_late: ['Paid late', 'bg-moss-light text-moss'],
  active: ['Active', 'bg-amber-light text-amber'],
  partial: ['Partial', 'bg-amber-light text-amber'],
  upcoming: ['Upcoming', 'bg-line/60 text-ink-soft'],
  due_today: ['Due today', 'bg-amber-light text-amber'],
  overdue: ['Overdue', 'bg-rust-light text-rust'],
  awaiting_signature: ['Waiting for signature', 'bg-line/60 text-ink-soft'],
  for_release: ['Signed · to release', 'bg-amber-light text-amber'],
  rejected: ['Rejected', 'bg-line/60 text-ink-faint'],
  cancelled: ['Cancelled', 'bg-line/60 text-ink-faint'],
  pending: ['New · pending', 'bg-amber-light text-amber'],
  approved: ['Approved', 'bg-moss-light text-moss'],
  blocked: ['Blocked', 'bg-rust-light text-rust'],
}
export function Badge({ status, children }) {
  const [label, cls] = BADGE[status] || [status, 'bg-line text-ink-soft']
  return <span className={cx('inline-flex items-center rounded-md px-2 py-0.5 text-[12px] font-medium whitespace-nowrap', cls)}>{children || label}</span>
}

export function Stat({ label, value, sub, tone }) {
  // Only red carries meaning (something needs action). Other numbers stay ink so the red one stands out.
  const t = tone === 'rust' ? 'text-rust' : 'text-ink'
  return (
    <Card className="p-4">
      <div className="text-[13px] font-medium text-ink-soft">{label}</div>
      <div className={cx('mt-1 font-serif text-2xl font-semibold num', t)}>{value}</div>
      {sub && <div className="mt-0.5 text-xs text-ink-soft">{sub}</div>}
    </Card>
  )
}

export function PageHeader({ title, sub, actions }) {
  return (
    <div className="mb-5 flex flex-wrap items-end justify-between gap-3">
      <div>
        <h1 className="font-serif text-[28px] font-semibold leading-tight">{title}</h1>
        {sub && <p className="mt-0.5 text-sm text-ink-soft">{sub}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  )
}

export function Modal({ open, onClose, title, children, wide }) {
  useEffect(() => {
    if (!open) return
    const k = (e) => e.key === 'Escape' && onClose?.()
    window.addEventListener('keydown', k)
    return () => window.removeEventListener('keydown', k)
  }, [open, onClose])
  if (!open) return null
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 sm:items-center sm:p-4" onMouseDown={onClose}>
      <div
        className={cx('max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-card p-5 shadow-xl sm:rounded-2xl', wide ? 'sm:max-w-2xl' : 'sm:max-w-md')}
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-serif text-xl font-semibold">{title}</h2>
          <button onClick={onClose} className="rounded-lg p-1.5 text-ink-faint hover:bg-paper" aria-label="Close"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button>
        </div>
        {children}
      </div>
    </div>
  )
}

// Round initials badge for a person. tone: 'moss' (default) or 'rust'.
export function Avatar({ name = '', size = 36, tone = 'moss' }) {
  const initials = name.trim().split(/\s+/).filter(Boolean).map((w) => w[0]).filter((ch) => /[A-Za-z]/.test(ch)).slice(0, 2).join('').toUpperCase() || '?'
  const c = tone === 'rust' ? 'bg-rust-light text-rust' : 'bg-moss-light text-moss'
  return <span aria-hidden="true" className={cx('inline-flex shrink-0 items-center justify-center rounded-full font-semibold', c)} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}>{initials}</span>
}

export function Empty({ children }) {
  return <div className="px-4 py-10 text-center text-sm text-ink-faint">{children}</div>
}

export function ErrorNote({ children }) {
  if (!children) return null
  return <div className="rounded-lg border border-rust/30 bg-rust-light px-3 py-2 text-sm text-rust">{children}</div>
}

export function Segmented({ value, onChange, options, disabled = false }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-paper p-0.5">
      {options.map(([v, l]) => (
        <button
          type="button"
          key={v}
          disabled={disabled}
          onClick={() => onChange(v)}
          className={cx('rounded-md px-3 py-1.5 text-[13px] font-semibold transition disabled:cursor-not-allowed disabled:opacity-60', value === v ? 'bg-card text-ink shadow-card' : 'text-ink-soft hover:text-ink')}
        >
          {l}
        </button>
      ))}
    </div>
  )
}

// Small messages at the bottom of the screen instead of browser pop-ups.
// notify('Saved') or notify('Could not save: …', 'error') from anywhere.
export function notify(text, tone = 'info') {
  window.dispatchEvent(new CustomEvent('ara-toast', { detail: { text: String(text), tone } }))
}

export function Toaster() {
  const [items, setItems] = useState([])
  useEffect(() => {
    const on = (e) => {
      const id = Math.random().toString(36).slice(2)
      setItems((xs) => [...xs.slice(-2), { id, ...e.detail }])
      setTimeout(() => setItems((xs) => xs.filter((x) => x.id !== id)), e.detail.tone === 'error' ? 6000 : 2800)
    }
    window.addEventListener('ara-toast', on)
    return () => window.removeEventListener('ara-toast', on)
  }, [])
  return (
    <div className="no-print pointer-events-none fixed inset-x-0 bottom-20 z-[60] flex flex-col items-center gap-2 px-4 lg:bottom-6" aria-live="polite">
      {items.map((t) => (
        <div key={t.id} className={cx('pointer-events-auto max-w-sm rounded-xl px-4 py-2.5 text-sm shadow-lg', t.tone === 'error' ? 'bg-rust text-white' : 'bg-ink text-paper')}>{t.text}</div>
      ))}
    </div>
  )
}
