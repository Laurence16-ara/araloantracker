import { useEffect, useMemo, useState } from 'react'
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom'
import { peso } from '../lib/loanMath.js'
import { supabase } from '../lib/supabase.js'
import { DataProvider, useData } from '../lib/data.jsx'
import { Button, Card, ErrorNote, Field, Spinner, Toaster } from './ui.jsx'
import { cx } from '../lib/utils.js'
import { ArrowUpRight, CalendarCheck, FileSignature, ListOrdered, BarChart3, Search, Settings as SettingsIcon, Users } from 'lucide-react'

export default function AdminLayout() {
  return (
    <AdminGate>
      {(email) => (
        <DataProvider>
          <Shell email={email} />
        </DataProvider>
      )}
    </AdminGate>
  )
}

// Shared sign-in for the admin pages (loans and the separate money page).
export function AdminGate({ children }) {
  const [session, setSession] = useState(undefined)
  const [isAdmin, setIsAdmin] = useState(null)

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => sub.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (!session) return setIsAdmin(null)
    supabase.rpc('is_admin').then(({ data }) => setIsAdmin(!!data))
  }, [session])

  useEffect(() => {
    if (!session) return
    let next = null
    try { next = sessionStorage.getItem('after-login'); sessionStorage.removeItem('after-login') } catch { /* private mode */ }
    // Only our own admin pages: never a protocol-relative or outside address.
    if (next && /^\/(admin|money)(\/[A-Za-z0-9/_-]*)?$/.test(next) && next !== window.location.pathname) window.location.replace(next)
  }, [session])

  if (session === undefined || (session && isAdmin === null)) return <FullSpinner />
  if (!session) return <Login />
  if (!isAdmin)
    return (
      <div className="mx-auto max-w-sm px-4 py-20 text-center">
        <h1 className="font-serif text-2xl font-semibold">No access</h1>
        <p className="mt-2 text-sm text-ink-soft">{session.user.email} is not an admin account.</p>
        <Button variant="secondary" className="mt-4" onClick={() => supabase.auth.signOut()}>Sign out</Button>
      </div>
    )
  return children(session.user.email)
}

const NAV = [
  ['/admin', 'Today', CalendarCheck, true],
  ['/admin/applications', 'Applications', FileSignature],
  ['/admin/clients', 'Clients', Users],
  ['/admin/records', 'Loans', ListOrdered],
  ['/admin/reports', 'Reports', BarChart3],
  ['/admin/settings', 'Settings', SettingsIcon],
]

function Shell({ email }) {
  const { loading, error, loans, reload } = useData()
  const loc = useLocation()
  const [searchOpen, setSearchOpen] = useState(false)
  useEffect(() => { window.scrollTo(0, 0); setSearchOpen(false) }, [loc.pathname])
  // New = sent from the apply page and not yet reviewed (no contract link prepared). Red, because it needs Ara.
  const newApps = loans.filter((l) => (l.status === 'for_release' && l.signed_via === 'application') || (l.status === 'awaiting_signature' && !l.sign_token)).length
  const pendingApps = loans.filter((l) => l.status === 'for_release' && l.signed_via !== 'application').length
  // Show the count in the browser tab too: "(2) Ara Loan Tracker"
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\)\s*/, '')
    document.title = newApps ? `(${newApps}) ${base}` : base
  }, [newApps, loc.pathname])
  // ⌘K / Ctrl+K or "/" opens search from anywhere.
  useEffect(() => {
    const onKey = (e) => {
      const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName || '')
      if ((e.key === 'k' && (e.metaKey || e.ctrlKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setSearchOpen(true) }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])

  return (
    <div className="min-h-screen">
      {/* Top bar: tabs on desktop, brand + search on phone */}
      <header className="no-print sticky top-0 z-30 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex h-14 max-w-6xl items-center gap-4 px-4 sm:px-6">
          <NavLink to="/admin" className="text-[15px] font-semibold">Ara</NavLink>
          <nav className="hidden items-center gap-1 lg:flex">
            {NAV.filter(([to]) => !to.endsWith('settings')).map(([to, label, , end]) => (
              <NavLink key={to} to={to} end={end}
                className={({ isActive }) => cx('flex h-8 items-center gap-1.5 rounded-md px-2.5 text-[13px] font-medium transition-colors', isActive ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink')}>
                {label}
                {to.endsWith('applications') && newApps > 0 && <span className="min-w-[18px] rounded-full bg-rust px-1.5 text-center text-[11px] leading-[18px] text-white" title={`${newApps} new`}>{newApps}</span>}
                {to.endsWith('applications') && !newApps && pendingApps > 0 && <span className="min-w-[18px] rounded-full bg-amber px-1.5 text-center text-[11px] leading-[18px] text-white" title={`${pendingApps} to release`}>{pendingApps}</span>}
              </NavLink>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-1.5">
            <button onClick={() => setSearchOpen(true)} aria-label="Search"
              className="flex h-9 items-center gap-2 rounded-lg border border-line bg-card px-2.5 text-[13px] text-ink-faint transition-colors hover:text-ink lg:w-64">
              <Search size={15} strokeWidth={1.8} /><span className="hidden flex-1 text-left lg:inline">Search clients or loan #</span><kbd className="hidden font-mono text-[11px] lg:inline">⌘K</kbd>
            </button>
            <a href="/money" className="hidden h-9 items-center gap-1.5 rounded-lg px-2.5 text-[13px] font-medium text-ink-soft hover:text-ink sm:flex">Money<ArrowUpRight size={13} strokeWidth={1.8} /></a>
            <a href="/money" className="flex h-9 items-center rounded-lg border border-line px-2.5 text-xs font-medium text-ink-soft sm:hidden">Money</a>
            <NavLink to="/admin/settings" aria-label="Settings" className={({ isActive }) => cx('flex h-9 w-9 items-center justify-center rounded-lg', isActive ? 'bg-ink text-paper' : 'text-ink-soft hover:text-ink')}><SettingsIcon size={17} strokeWidth={1.6} /></NavLink>
            <button onClick={() => supabase.auth.signOut()} title={`Signed in as ${email}`} className="hidden h-9 rounded-lg px-2.5 text-[13px] text-ink-faint hover:text-ink lg:block">Sign out</button>
          </div>
        </div>
      </header>

      <main className="px-4 pb-28 pt-5 sm:px-6 lg:pb-12 lg:pt-8">
        <div className="mx-auto max-w-6xl">
          {error && <div className="mb-4"><ErrorNote>Couldn't load data: {error} <button className="ml-2 underline" onClick={reload}>Retry</button></ErrorNote></div>}
          {loading ? <FullSpinner inline /> : <Outlet />}
        </div>
      </main>

      {/* Bottom tabs (phone) */}
      <nav className="no-print fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 border-t border-line bg-paper/95 pb-[env(safe-area-inset-bottom)] backdrop-blur lg:hidden">
        {NAV.filter(([to]) => !to.endsWith('applications') && !to.endsWith('settings')).map(([to, label, Icon, end]) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => cx('relative flex flex-col items-center gap-1 py-2 text-[11px] font-medium', isActive ? 'text-ink' : 'text-ink-faint')}>
            <Icon size={20} strokeWidth={1.5} />
            {label}
            {to === '/admin' && (newApps > 0 || pendingApps > 0) && <span className={cx('absolute right-[26%] top-1 min-w-[18px] rounded-full px-1.5 text-center text-[10px] font-semibold text-white', newApps > 0 ? 'bg-rust' : 'bg-amber')}>{newApps || pendingApps}</span>}
          </NavLink>
        ))}
      </nav>
      <Toaster />
      <SearchDialog open={searchOpen} onClose={() => setSearchOpen(false)} />
    </div>
  )
}

// One search box for the whole admin: people by name, other names or phone, and loans by number.
function SearchDialog({ open, onClose }) {
  const { clients, loans, loansByClient } = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [i, setI] = useState(0)
  useEffect(() => { if (open) { setQ(''); setI(0) } }, [open])
  const results = useMemo(() => {
    const t = q.trim().toLowerCase()
    if (!t) return []
    const digits = t.replace(/\D/g, '')
    const out = []
    const no = t.replace(/^#/, '')
    if (/^\d+$/.test(no)) loans.filter((l) => String(l.loan_no).startsWith(no)).slice(0, 4).forEach((l) =>
      out.push({ key: 'l' + l.id, to: `/admin/loans/${l.id}`, title: `Loan #${l.loan_no}`, sub: `${l.client?.full_name || ''} · ${peso(l.principal)}` }))
    clients.filter((c) => `${c.full_name} ${c.aliases || ''}`.toLowerCase().includes(t) || (digits.length >= 4 && (c.phone || '').replace(/\D/g, '').includes(digits)))
      .slice(0, 8).forEach((c) => {
        const ls = loansByClient[c.id] || []
        const bal = ls.filter((l) => l.status === 'active').reduce((s, l) => s + l.state.balance, 0)
        out.push({ key: 'c' + c.id, to: `/admin/clients/${c.id}`, title: c.full_name, sub: [c.phone, bal ? `${peso(bal)} owed` : null].filter(Boolean).join(' · ') })
      })
    return out
  }, [q, clients, loans, loansByClient])
  if (!open) return null
  const go = (r) => { onClose(); nav(r.to) }
  return (
    <div className="fixed inset-0 z-50 flex items-start justify-center bg-ink/30 p-4 pt-[12vh]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-card shadow-xl" role="dialog" aria-label="Search">
        <div className="flex items-center gap-2 border-b border-line px-4">
          <Search size={16} strokeWidth={1.8} className="text-ink-faint" />
          <input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setI(0) }} placeholder="Name, phone, or loan #"
            onKeyDown={(e) => {
              if (e.key === 'Escape') onClose()
              else if (e.key === 'ArrowDown') { e.preventDefault(); setI((x) => Math.min(x + 1, results.length - 1)) }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setI((x) => Math.max(x - 1, 0)) }
              else if (e.key === 'Enter' && results[i]) go(results[i])
            }}
            className="h-14 flex-1 bg-transparent text-base outline-none placeholder:text-ink-faint" />
          <button onClick={onClose} className="text-xs text-ink-faint">Esc</button>
        </div>
        {q.trim() && (
          <ul className="max-h-[50vh] overflow-y-auto py-1">
            {results.length ? results.map((r, n) => (
              <li key={r.key}>
                <button onClick={() => go(r)} onMouseEnter={() => setI(n)} className={cx('flex w-full flex-col px-4 py-2.5 text-left', n === i && 'bg-paper')}>
                  <span className="text-sm font-medium">{r.title}</span>
                  {r.sub && <span className="text-xs text-ink-faint">{r.sub}</span>}
                </button>
              </li>
            )) : <li className="px-4 py-6 text-center text-sm text-ink-faint">No matches</li>}
          </ul>
        )}
      </div>
    </div>
  )
}

function Brand() {
  return <div className="text-[15px] font-semibold">Ara</div>
}

export function FullSpinner({ inline }) {
  return <div className={cx('flex items-center justify-center text-moss', inline ? 'py-24' : 'min-h-screen')}><Spinner className="h-7 w-7" /></div>
}

function Login() {
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [err, setErr] = useState(() => {
    // Supabase sends errors back in the URL after Google sign-in
    const q = new URLSearchParams(window.location.hash.slice(1) || window.location.search)
    const d = q.get('error_description')
    if (!d) return null
    return /signups not allowed|not allowed/i.test(d) ? 'This Google account has no access.' : d.replace(/\+/g, ' ')
  })
  const [busy, setBusy] = useState(null)
  const [showEmail, setShowEmail] = useState(false)

  async function google() {
    setBusy('google'); setErr(null)
    try { sessionStorage.setItem('after-login', window.location.pathname) } catch { /* private mode */ }
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: { redirectTo: `${window.location.origin}/admin`, queryParams: { prompt: 'select_account' } },
    })
    if (error) { setErr(error.message); setBusy(null) }
  }
  async function submit(e) {
    e.preventDefault()
    setBusy('email'); setErr(null)
    const { error } = await supabase.auth.signInWithPassword({ email, password })
    setBusy(null)
    if (error) setErr(error.message === 'Invalid login credentials' ? 'Wrong email or password.' : error.message)
  }
  return (
    <div className="flex min-h-screen items-center justify-center px-4">
      <Card className="w-full max-w-sm p-6">
        <Brand />
        <h1 className="mt-6 font-serif text-2xl font-semibold">Sign in</h1>
        <button onClick={google} disabled={!!busy}
          className="mt-5 flex w-full items-center justify-center gap-3 rounded-lg border border-line bg-white px-4 py-3 text-sm font-semibold text-ink shadow-card transition hover:bg-paper disabled:opacity-60">
          {busy === 'google' ? <Spinner className="h-4 w-4" /> : <GoogleIcon />}
          Continue with Google
        </button>
        <div className="mt-3"><ErrorNote>{err}</ErrorNote></div>
        {showEmail ? (
          <form onSubmit={submit} className="mt-4 space-y-3 border-t border-line pt-4">
            <Field label="Email"><input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required /></Field>
            <Field label="Password"><input className="input" type="password" value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="current-password" required /></Field>
            <Button className="w-full" variant="secondary" loading={busy === 'email'}>Sign in with email</Button>
          </form>
        ) : (
          <button className="mt-4 w-full text-center text-xs font-semibold text-ink-faint hover:text-ink-soft" onClick={() => setShowEmail(true)}>
            Use email and password instead
          </button>
        )}
      </Card>
    </div>
  )
}

function GoogleIcon() {
  return (
    <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
      <path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.3-.1-2.4-.4-3.5z"/>
      <path fill="#FF3D00" d="M6.3 14.7l6.6 4.8C14.7 15.1 19 12 24 12c3.1 0 5.8 1.2 7.9 3.1l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/>
      <path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-7.9l-6.5 5C9.5 39.6 16.2 44 24 44z"/>
      <path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.3-.1-2.4-.4-3.5z"/>
    </svg>
  )
}
