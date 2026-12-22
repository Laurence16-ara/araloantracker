import { useMemo, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { supabase } from '../../lib/supabase.js'
import { useData } from '../../lib/data.jsx'
import { Check, ChevronLeft, Copy, MessageCircle, Pencil, RefreshCw, Undo2, X } from 'lucide-react'
import { peso, fmtDate, diffDays, loanSummaryText } from '../../lib/loanMath.js'
import { undoQuickPay, reminderText, scheduleName, copyText } from '../../lib/quickpay.js'
import { payoutLabel } from '../../lib/payout.js'
import { cx } from '../../lib/utils.js'
import { Avatar, Badge, Button, Card, Empty, ErrorNote, Modal, notify } from '../../components/ui.jsx'
import PayForm from '../../components/PayForm.jsx'
import { ClientModal, NewLoanModal, KycPhotos, CopyKycSummaryButton } from '../../components/admin.jsx'

export default function ClientDetail() {
  const { id } = useParams()
  const { clientsById, clients, loansByClient, settings, reload } = useData()
  const nav = useNavigate()
  const c = clientsById[id]
  const [edit, setEdit] = useState(false)
  const [newLoan, setNewLoan] = useState(false)
  const [merge, setMerge] = useState(false)
  const [busy, setBusy] = useState(false)
  const [undo, setUndo] = useState(null)
  const [payFor, setPayFor] = useState(null) // id of the loan being paid; null when the form is closed
  const [flash, setFlash] = useState(null)

  const loans = useMemo(() => (loansByClient[id] || []).slice().sort((a, b) => (b.release_date || '9').localeCompare(a.release_date || '9')), [loansByClient, id])
  if (!c) return <Empty>Client not found. <Link className="underline" to="/admin/clients">Back</Link></Empty>

  const real = loans.filter((l) => ['active', 'paid'].includes(l.status))
  const active = real.filter((l) => l.status === 'active')
  const pending = loans.filter((l) => ['awaiting_signature', 'for_release'].includes(l.status))
  const past = real.filter((l) => l.status === 'paid')
  const tracked = past.filter((l) => l.source !== 'import')
  const onTime = tracked.filter((l) => l.state.installments.every((i) => i.status === 'paid')).length
  const referrer = c.referred_by && clientsById[c.referred_by]
  const referrals = clients.filter((x) => x.referred_by === c.id)
  const newest = active[0]
  // Paid and Remind go to the loan that needs it most: the latest one overdue, else the one due soonest.
  const nextDue = (l) => l.state.installments.find((i) => i.remaining > 0)?.due || '9'
  const current = active.slice().sort((a, b) => b.state.daysOverdue - a.state.daysOverdue || nextDue(a).localeCompare(nextDue(b)))[0]
  const next = current?.state.installments.find((i) => i.remaining > 0)
  const firstDate = real.map((l) => l.release_date).filter(Boolean).sort()[0]
  const blocked = c.status === 'blocked'

  const say = (m) => { setFlash(m); setTimeout(() => setFlash(null), 2200) }
  const setStatus = async (status) => {
    await supabase.from('clients').update({ status }).eq('id', c.id)
    reload()
  }
  const remove = async () => {
    if (loans.length) return notify('This client has loans. Merge them into another client instead, or delete the loans first.')
    if (!confirm(`Delete ${c.full_name}?`)) return
    const { error } = await supabase.from('clients').delete().eq('id', c.id)
    if (error) return notify(error.message, 'error')
    await reload()
    nav('/admin/clients')
  }
  const dueNow = (l) => (l.state.isOverdue ? l.state.overdueAmount : l.state.installments.find((i) => i.remaining > 0)?.remaining || 0)
  const paying = payFor && active.find((l) => l.id === payFor)
  async function undoPay() {
    setBusy(true)
    try { await undoQuickPay(loans.find((l) => l.id === undo.loanId), undo.pid); setUndo(null); await reload() } catch (e) { notify(e.message, 'error') }
    setBusy(false)
  }
  async function remind() {
    await copyText(reminderText(current, current.state.installments.find((i) => i.status === 'overdue') || next))
    say('Reminder copied')
  }

  const sub = [
    real.length ? `${plural(real.length, 'loan')} since ${fmtDate(firstDate, { month: 'short', year: 'numeric' })}` : 'No loans yet',
    tracked.length ? (onTime === tracked.length ? 'always on time' : `${onTime} of ${tracked.length} on time`) : null,
  ].filter(Boolean).join(' · ')

  return (
    <>
      <Link to="/admin/clients" className="mb-4 inline-flex h-8 items-center gap-1 text-sm font-medium text-ink-soft hover:text-ink"><ChevronLeft size={18} strokeWidth={1.8} />Clients</Link>

      <div className="mb-5 flex items-center gap-4">
        <Avatar name={c.full_name} size={56} tone={active.some((l) => l.state.isOverdue) ? 'rust' : 'moss'} />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h1 className="font-serif text-[26px] font-semibold leading-tight">{c.full_name}</h1>
            {c.status !== 'approved' && <Badge status={c.status} />}
          </div>
          <div className="mt-0.5 text-[13px] text-ink-soft">{sub}</div>
          {c.aliases && <div className="text-xs text-ink-faint">Also: {c.aliases}</div>}
        </div>
        <Button variant="secondary" size="sm" onClick={() => setEdit(true)} aria-label="Edit client"><Pencil size={14} strokeWidth={1.8} /><span className="hidden sm:inline">Edit</span></Button>
      </div>

      <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div className="space-y-5">
          <div className="grid grid-cols-4 gap-2">
            {undo ? (
              <Action onClick={undoPay} disabled={busy} primary icon={<Undo2 size={20} strokeWidth={1.8} />} label="Undo" />
            ) : (
              <Action onClick={() => setPayFor(payFor ? null : current.id)} disabled={busy || !current || !next} primary icon={paying ? <X size={20} strokeWidth={1.8} /> : <Check size={20} strokeWidth={1.8} />} label={paying ? 'Cancel' : 'Paid'} />
            )}
            <Action onClick={remind} disabled={!current || !next} icon={<MessageCircle size={20} strokeWidth={1.6} />} label={flash ? 'Copied' : 'Remind'} />
            <Action onClick={() => setNewLoan(true)} disabled={blocked} icon={<RefreshCw size={20} strokeWidth={1.6} />} label="Reloan" />
            {newest ? (
              <CopyKycSummaryButton client={c} summary={loanSummaryText(newest, settings?.penalty_rate ?? 3)}
                render={({ onClick, busy: b, msg }) => <Action onClick={onClick} disabled={b} icon={<Copy size={20} strokeWidth={1.6} />} label={msg || 'Summary'} />} />
            ) : <Action disabled icon={<Copy size={20} strokeWidth={1.6} />} label="Summary" />}
          </div>
          {undo && <p className="-mt-2 text-center text-xs text-ink-faint">{peso(undo.amount)} recorded on loan #{undo.loanNo}</p>}
          {paying && (
            <Card className="space-y-3 p-4">
              {active.length > 1 ? (
                <label className="block">
                  <span className="mb-1 block text-xs font-medium text-ink-soft">Payment for</span>
                  <select className="input h-11" value={paying.id} onChange={(e) => setPayFor(e.target.value)}>
                    {active.map((l) => <option key={l.id} value={l.id}>{`Loan #${l.loan_no} · ${peso(l.state.balance)} left${l.state.isOverdue ? ' · late' : ''}`}</option>)}
                  </select>
                </label>
              ) : <div className="text-[13px] text-ink-soft">Payment for loan #{paying.loan_no}</div>}
              <PayForm key={paying.id} loan={paying} amount={dueNow(paying)}
                onSaved={({ id: pid, amount }) => { setUndo({ pid, loanId: paying.id, loanNo: paying.loan_no, amount }); setPayFor(null) }} />
            </Card>
          )}

          {active.map((l) => <CurrentLoan key={l.id} loan={l} />)}

          {pending.length > 0 && (
            <Card className="divide-y divide-line overflow-hidden">
              {pending.map((l) => (
                <Link key={l.id} to={`/admin/loans/${l.id}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm hover:bg-paper">
                  <span className="font-medium num">{peso(l.principal)} · loan #{l.loan_no}</span><Badge status={l.status} />
                </Link>
              ))}
            </Card>
          )}

          <section>
            <h2 className="mb-2 px-1 text-[15px] font-semibold">History</h2>
            <Card className="divide-y divide-line overflow-hidden">
              {past.length ? past.map((l) => <HistoryRow key={l.id} loan={l} />) : <Empty>No finished loans yet</Empty>}
            </Card>
          </section>

          {real.length > 0 && (
            <div className="flex flex-wrap justify-between gap-2 px-1 text-[13px] text-ink-soft">
              <span>Borrowed <b className="font-semibold text-ink num">{peso(real.reduce((s, l) => s + Number(l.principal), 0))}</b></span>
              <span>Interest earned <b className="font-semibold text-ink num">{peso(past.reduce((s, l) => s + Number(l.interest), 0))}</b></span>
            </div>
          )}
        </div>

        <Card className="space-y-4 p-4">
          <dl className="space-y-3 text-sm">
            <Info k="Mobile" v={c.phone} />
            <Info k="Address" v={c.address} />
            <Info k="Facebook" v={c.facebook} />
            <Info k="Referred by" v={referrer ? <Link className="underline" to={`/admin/clients/${referrer.id}`}>{referrer.full_name}</Link> : c.referred_by_text} />
            {referrals.length > 0 && <Info k="Referred" v={referrals.map((r, i) => <span key={r.id}>{i > 0 && ', '}<Link className="underline" to={`/admin/clients/${r.id}`}>{r.full_name}</Link></span>)} />}
            <Info k="Notes" v={c.notes} />
          </dl>
          <div><div className="label">Selfie with ID and valid ID {c.id_type && `· ${c.id_type}`}</div><KycPhotos client={c} /></div>
          <div className="flex flex-wrap gap-2 border-t border-line pt-3">
            {blocked
              ? <Button size="sm" variant="secondary" onClick={() => setStatus('approved')}>Unblock</Button>
              : <Button size="sm" variant="danger" onClick={() => confirm(`Block ${c.full_name} from new loans?`) && setStatus('blocked')}>Block</Button>}
            <Button size="sm" variant="secondary" onClick={() => setMerge(true)}>Merge into…</Button>
            <Button size="sm" variant="ghost" onClick={remove}>Delete</Button>
          </div>
        </Card>
      </div>

      <ClientModal open={edit} onClose={() => setEdit(false)} client={c} />
      <NewLoanModal open={newLoan} onClose={() => setNewLoan(false)} clientId={c.id} />
      <MergeModal open={merge} onClose={() => setMerge(false)} source={c} />
    </>
  )
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

function Action({ onClick, disabled, icon, label, primary }) {
  return (
    <button type="button" onClick={onClick} disabled={disabled}
      className={cx('flex h-[68px] flex-col items-center justify-center gap-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-40',
        primary ? 'bg-moss text-white hover:bg-moss-dark' : 'border border-line bg-card text-ink hover:bg-paper')}>
      {icon}{label}
    </button>
  )
}

// The loan that is running now: balance, and one bar per payment.
function CurrentLoan({ loan }) {
  const { today } = useData()
  const s = loan.state
  const status = s.isOverdue ? ['Late', 'bg-rust-light text-rust'] : s.installments.some((i) => i.status === 'due_today') ? ['Due today', 'bg-amber-light text-amber'] : ['On track', 'bg-moss-light text-moss']
  const firstOpen = s.installments.find((i) => i.remaining > 0)
  return (
    <Card className="space-y-4 p-4">
      <div className="flex items-baseline justify-between gap-3">
        <span className="text-[13px] text-ink-soft">Loan #{loan.loan_no} · {scheduleName(loan)}</span>
        <span className={cx('rounded-md px-2 py-0.5 text-xs font-semibold', status[1])}>{status[0]}</span>
      </div>
      <div>
        <div className="text-[13px] text-ink-soft">Balance</div>
        <div className="font-serif text-[32px] font-semibold leading-tight num">{peso(s.balance)} <span className="font-sans text-sm font-medium text-ink-faint">of {peso(s.total)}</span></div>
      </div>
      <div className="grid gap-1.5" style={{ gridTemplateColumns: `repeat(${s.installments.length}, minmax(0, 1fr))` }}>
        {s.installments.map((i) => {
          const done = i.remaining <= 0
          const isNext = i === firstOpen
          const days = diffDays(i.due, today)
          const bar = done ? 'bg-moss' : i.status === 'overdue' ? 'bg-rust' : isNext ? 'bg-amber' : 'bg-line'
          const label = done ? 'Paid' : i.status === 'overdue' ? 'Late' : days === 0 ? 'Today' : days === 1 ? 'Tomorrow' : peso(i.remaining)
          const tone = done ? '' : i.status === 'overdue' ? 'text-rust' : isNext && days <= 1 ? 'text-amber' : ''
          return (
            <div key={i.n} className="min-w-0 space-y-1.5">
              <div className={cx('h-1.5 rounded-full', bar)} />
              <div className="text-[11px] text-ink-soft">{fmtDate(i.due, { month: 'short', day: 'numeric' })}</div>
              <div className={cx('truncate text-xs font-semibold num', tone)}>{label}</div>
            </div>
          )
        })}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3 text-[13px]">
        <span className="text-ink-soft">{payoutLabel(loan) ? `Sent to ${payoutLabel(loan)}` : `Released ${fmtDate(loan.release_date)}`}</span>
        <Link to={`/admin/loans/${loan.id}`} className="font-semibold text-moss">Open loan</Link>
      </div>
    </Card>
  )
}

function HistoryRow({ loan }) {
  const s = loan.state
  const late = Math.max(0, ...s.installments.map((i) => i.daysLate || 0))
  const note = loan.source === 'import' ? ['From old sheet', 'text-ink-faint'] : late > 0 ? [`${plural(late, 'day')} late`, 'text-ink-soft'] : ['Paid on time', 'text-moss']
  return (
    <Link to={`/admin/loans/${loan.id}`} className="flex items-center justify-between gap-3 px-4 py-3 transition-colors hover:bg-paper">
      <div className="min-w-0">
        <div className="text-sm font-medium num">{peso(loan.principal)} · {scheduleName(loan)}</div>
        <div className="text-xs text-ink-faint">{fmtDate(loan.release_date, { month: 'short', day: 'numeric' })} – {fmtDate(loan.paid_at || s.dueDate, { month: 'short', day: 'numeric', year: 'numeric' })}</div>
      </div>
      <span className={cx('shrink-0 text-xs font-semibold', note[1])}>{note[0]}</span>
    </Link>
  )
}

function Info({ k, v }) {
  if (!v) return null
  return <div><dt className="text-xs text-ink-faint">{k}</dt><dd className="mt-0.5 font-medium">{v}</dd></div>
}

// Move all loans of `source` into another client, keep the names as aliases, delete `source`.
function MergeModal({ open, onClose, source }) {
  const { clients, reload } = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [target, setTarget] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const list = clients.filter((x) => x.id !== source.id && (!q || `${x.full_name} ${x.aliases || ''}`.toLowerCase().includes(q.toLowerCase()))).slice(0, 8)

  async function doMerge() {
    setBusy(true); setErr(null)
    try {
      const names = new Set([...(target.aliases || '').split(',').map((s) => s.trim()).filter(Boolean), source.full_name, ...(source.aliases || '').split(',').map((s) => s.trim()).filter(Boolean)])
      names.delete(target.full_name)
      const patch = { aliases: [...names].join(', ') || null }
      for (const k of ['phone', 'address', 'facebook', 'id_type', 'id_photo_path', 'selfie_path', 'referred_by', 'notes']) if (!target[k] && source[k]) patch[k] = source[k]
      let r = await supabase.from('loans').update({ client_id: target.id }).eq('client_id', source.id)
      if (r.error) throw r.error
      r = await supabase.from('clients').update({ referred_by: target.id }).eq('referred_by', source.id)
      if (r.error) throw r.error
      r = await supabase.from('clients').update(patch).eq('id', target.id)
      if (r.error) throw r.error
      r = await supabase.from('clients').delete().eq('id', source.id)
      if (r.error) throw r.error
      await reload()
      onClose()
      nav(`/admin/clients/${target.id}`)
    } catch (e) {
      setErr(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <Modal open={open} onClose={onClose} title={`Merge ${source.full_name}`}>
      <p className="mb-3 text-sm text-ink-soft">Use this when the same person is listed twice. All loans move to the client you pick, and "{source.full_name}" is kept as another name.</p>
      {target ? (
        <div className="space-y-3">
          <div className="rounded-lg bg-paper p-3 text-sm">Move all loans of <b>{source.full_name}</b> into <b>{target.full_name}</b>?</div>
          <ErrorNote>{err}</ErrorNote>
          <div className="flex justify-end gap-2"><Button variant="secondary" onClick={() => setTarget(null)}>Back</Button><Button onClick={doMerge} loading={busy}>Merge</Button></div>
        </div>
      ) : (
        <>
          <input className="input" placeholder="Search the client to keep…" value={q} onChange={(e) => setQ(e.target.value)} autoFocus />
          <div className="mt-1 rounded-lg border border-line">
            {list.map((x) => (
              <button key={x.id} onClick={() => setTarget(x)} className="block w-full border-b border-line px-3 py-2 text-left text-sm last:border-0 hover:bg-paper">
                <span className="font-semibold">{x.full_name}</span>{x.aliases && <span className="text-xs text-ink-faint"> · {x.aliases}</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </Modal>
  )
}
