// Today: Ara's home screen. Who pays today, who's late, what's coming, with one-tap Paid.
import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Check, ChevronRight, MessageCircle, Plus, Undo2 } from 'lucide-react'
import { useData } from '../../lib/data.jsx'
import { peso, fmtDate, diffDays, monthKey, interestShare, round2, COUNTS_AS_LENT } from '../../lib/loanMath.js'
import { quickPay, undoQuickPay, reminderText, scheduleName, copyText } from '../../lib/quickpay.js'
import { Button, Card, Empty, notify } from '../../components/ui.jsx'
import { NewLoanModal, signMessage } from '../../components/admin.jsx'
import { cx } from '../../lib/utils.js'

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`

export default function Dashboard() {
  const { loans, today } = useData()
  const [newLoan, setNewLoan] = useState(false)

  const d = useMemo(() => {
    const month = monthKey(today)
    const active = loans.filter((l) => l.status === 'active')
    const dueToday = [], soon = []
    loans.filter((l) => l.status === 'active' || (l.status === 'paid' && l.paid_at === today)).forEach((l) =>
      l.state.installments.forEach((i) => {
        const days = diffDays(i.due, today)
        if (days === 0) dueToday.push({ loan: l, inst: i })
        else if (l.status === 'active' && days > 0 && days <= 7 && i.remaining > 0) soon.push({ loan: l, inst: i, days })
      }),
    )
    soon.sort((a, b) => a.days - b.days)
    const late = active.filter((l) => l.state.isOverdue).sort((a, b) => b.state.daysOverdue - a.state.daysOverdue)
    let collectedToday = 0, collected = 0, collectedInterest = 0
    loans.forEach((l) => l.payments.forEach((p) => {
      if (p.paid_on === today) collectedToday += Number(p.amount)
      if (monthKey(p.paid_on) !== month) return
      collected += Number(p.amount); collectedInterest += interestShare(l, p.amount)
    }))
    const stillToday = dueToday.reduce((s, x) => s + x.inst.remaining, 0)
    const thisMonth = loans.filter((l) => COUNTS_AS_LENT.includes(l.status) && monthKey(l.release_date) === month)
    return {
      dueToday, soon, late, collectedToday,
      expectedToday: collectedToday + stillToday,
      doneToday: dueToday.filter((x) => x.inst.remaining <= 0).length,
      lateAmt: late.reduce((s, l) => s + l.state.overdueAmount, 0),
      outstanding: active.reduce((s, l) => s + l.state.balance, 0),
      activeCount: active.length,
      lent: thisMonth.reduce((s, l) => s + Number(l.principal), 0),
      lentCount: thisMonth.length,
      collected, collectedInterest,
      newApps: loans.filter((l) => (l.status === 'for_release' && l.signed_via === 'application') || (l.status === 'awaiting_signature' && !l.sign_token)).length,
      toRelease: loans.filter((l) => l.status === 'for_release' && l.signed_via !== 'application').length,
      awaiting: loans.filter((l) => l.status === 'awaiting_signature' && l.sign_token).length,
      // Loans not released yet, newest first: shown at the top so a just-created loan's link is right there.
      pipeline: loans.filter((l) => ['awaiting_signature', 'for_release'].includes(l.status))
        .sort((a, b) => (b.created_at || '').localeCompare(a.created_at || '')),
    }
  }, [loans, today])

  const pct = d.expectedToday ? Math.round((d.collectedToday / d.expectedToday) * 100) : 0

  const lateInsts = d.late.map((l) => ({ loan: l, inst: l.state.installments.find((x) => x.status === 'overdue') }))
  const reminders = (rows) => rows.filter(({ inst }) => inst && inst.remaining > 0)

  return (
    <>
      {/* Concept B: a dated inbox of what needs doing, amounts in mono. */}
      <div className="mb-4 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h1 className="text-[22px] font-semibold leading-tight">{fmtDate(today, { weekday: 'long', month: 'short', day: 'numeric' })}</h1>
          <div className="mt-1 text-[13px] text-ink-soft"><span className="num text-ink">{peso(d.collectedToday)}</span> of <span className="num">{peso(d.expectedToday)}</span> collected today</div>
        </div>
        <Button onClick={() => setNewLoan(true)} className="shrink-0"><Plus size={16} strokeWidth={2} />Loan</Button>
      </div>
      {d.expectedToday > 0 && (
        <div className="mb-6 h-1 overflow-hidden rounded bg-line"><div className="h-1 rounded bg-moss transition-[width] duration-300 ease-out" style={{ width: `${pct}%` }} /></div>
      )}

      {d.pipeline.length > 0 && (
        <div className="mb-6">
          <Section title="Not released yet" count={d.pipeline.length} action={<Link to="/admin/applications" className="text-xs font-medium text-moss">Applications</Link>}>
            {d.pipeline.map((l) => <PipelineRow key={l.id} loan={l} />)}
          </Section>
        </div>
      )}

      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)] [&>*]:min-w-0">
        <div className="space-y-6">
          <Section title="Due today" count={d.dueToday.length} action={<CopyAll rows={reminders(d.dueToday)} />}>
            {d.dueToday.length
              ? d.dueToday.map(({ loan, inst }) => <PayRow key={loan.id + inst.n} loan={loan} inst={inst} amount={inst.remaining > 0 ? inst.remaining : inst.amount} meta={metaFor(loan, inst)} />)
              : <Empty>No payments due today</Empty>}
          </Section>

          {d.late.length > 0 && (
            <Section title="Late" tone="rust" count={d.late.length} action={<CopyAll rows={reminders(lateInsts)} />}>
              {lateInsts.map(({ loan: l, inst }) => <PayRow key={l.id} loan={l} inst={inst} amount={l.state.overdueAmount} late meta={`${plural(l.state.daysOverdue, 'day')} late`} />)}
            </Section>
          )}
        </div>

        <div className="space-y-6">
          <Section title="Next 7 days" count={d.soon.length} action={d.soon.length ? <span className="num text-xs text-ink-faint">{peso(d.soon.reduce((s, x) => s + x.inst.remaining, 0))}</span> : null}>
            {d.soon.length
              ? d.soon.map(({ loan, inst, days }) => <PayRow key={loan.id + inst.n} loan={loan} inst={inst} amount={inst.remaining} compact
                  meta={`${days === 1 ? 'Tomorrow' : fmtDate(inst.due, { weekday: 'short', month: 'short', day: 'numeric' })} · ${metaFor(loan, inst)}`} />)
              : <Empty>Nothing due this week</Empty>}
          </Section>

          <Section title="This month" action={<Link to="/admin/reports" className="text-xs font-medium text-moss">Reports</Link>}>
            <dl className="grid grid-cols-2 gap-x-4 gap-y-3 p-4 text-sm">
              <Fig k="Money out now" v={peso(d.outstanding)} s={plural(d.activeCount, 'unpaid loan')} />
              <Fig k="Lent" v={peso(d.lent)} s={plural(d.lentCount, 'loan')} />
              <Fig k="Collected" v={peso(d.collected)} />
              <Fig k="Interest collected" v={peso(d.collectedInterest)} />
            </dl>
          </Section>
        </div>
      </div>

      <NewLoanModal open={newLoan} onClose={() => setNewLoan(false)} />
    </>
  )
}

// A loan waiting for the client's signature or for release, with the next thing to do.
function PipelineRow({ loan }) {
  const [copied, setCopied] = useState(false)
  const c = loan.client
  const isNew = (loan.status === 'for_release' && loan.signed_via === 'application') || (loan.status === 'awaiting_signature' && !loan.sign_token)
  const waiting = loan.status === 'awaiting_signature' && loan.sign_token
  const expired = waiting && loan.sign_expires_at && new Date(loan.sign_expires_at) < new Date()
  const status = isNew ? ['New application', 'text-rust'] : waiting ? [expired ? 'Link expired' : 'Waiting for signature', expired ? 'text-rust' : 'text-ink-faint'] : ['Signed, ready to release', 'text-amber']
  async function copy() {
    await copyText(signMessage(loan, c))
    setCopied(true); setTimeout(() => setCopied(false), 2000)
  }
  return (
    <div className="flex min-h-[64px] items-center gap-3 px-4 py-2.5">
      <Link to={`/admin/loans/${loan.id}`} className="min-w-0 flex-1">
        <div className="truncate text-sm font-semibold">{c?.full_name}</div>
        <div className={cx('mt-0.5 truncate text-xs', status[1])}>{status[0]}</div>
      </Link>
      <span className="text-[15px] font-semibold num">{peso(loan.principal)}</span>
      {waiting && !expired ? (
        <button onClick={copy} className="h-11 shrink-0 rounded-[10px] border border-line bg-card px-3 text-[13px] font-medium text-ink transition-colors hover:border-moss hover:text-moss">{copied ? 'Copied' : 'Copy link'}</button>
      ) : (
        <Link to={waiting ? `/admin/loans/${loan.id}` : '/admin/applications'} className="flex h-11 shrink-0 items-center rounded-[10px] bg-ink px-3 text-[13px] font-medium text-paper">{waiting ? 'New link' : isNew ? 'Review' : 'Release'}</Link>
      )}
    </div>
  )
}

// Copies one reminder per person, separated by a blank line, ready to paste into Messenger one by one.
function CopyAll({ rows }) {
  const [done, setDone] = useState(false)
  if (rows.length < 2) return null
  return (
    <button onClick={async () => { await copyText(rows.map(({ loan, inst }) => `${loan.client?.full_name}:\n${reminderText(loan, inst)}`).join('\n\n')); setDone(true); setTimeout(() => setDone(false), 2000) }}
      className="text-xs font-medium text-moss">{done ? 'Copied' : 'Copy all reminders'}</button>
  )
}

function metaFor(loan, inst) {
  const total = loan.state.installments.length
  return total > 1 ? `Payment ${inst.n} of ${total} · ${scheduleName(loan)}` : 'Full payment'
}

function Section({ title, count, tone, action, children }) {
  return (
    <section>
      <div className="mb-2 flex items-baseline justify-between px-1">
        <h2 className={cx('text-[13px] font-semibold', tone === 'rust' && 'text-rust')}>{title}{count > 0 && <span className="ml-1.5 font-normal text-ink-faint">{count}</span>}</h2>
        {action}
      </div>
      <Card className="divide-y divide-line overflow-hidden">{children}</Card>
    </section>
  )
}

function Fig({ k, v, s }) {
  return (
    <div>
      <dt className="text-[13px] text-ink-soft">{k}</dt>
      <dd className="font-semibold num">{v}</dd>
      {s && <dd className="text-xs text-ink-faint">{s}</dd>}
    </div>
  )
}

// One person who owes a payment. Paid records it in one tap, with Undo for a slip of the finger.
export function PayRow({ loan, inst, amount, meta, late, compact }) {
  const { reload, today } = useData()
  const [busy, setBusy] = useState(false)
  const [undoId, setUndoId] = useState(null)
  const [msg, setMsg] = useState(null)
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ amount: '', penalty: '', date: '' })
  const paid = !undoId && inst && inst.remaining <= 0 && !late
  const flash = (m) => { setMsg(m); setTimeout(() => setMsg(null), 2200) }

  // Paid opens a small form right under the row, filled with what's due: Save for a normal payment,
  // or change the amount for a partial / late / bigger payment.
  function start() {
    setF({ amount: String(round2(amount)), penalty: '', date: today })
    setOpen(true)
  }
  const amt = Number(f.amount) || 0
  const balance = loan.state.balance
  const after = round2(balance - amt)
  const short = round2(amount - amt)
  async function save() {
    setBusy(true)
    try {
      setUndoId(await quickPay(loan, amt, { paidOn: f.date, penalty: f.penalty }))
      setOpen(false)
      await reload()
    } catch (e) { notify(e.message, 'error') }
    setBusy(false)
  }
  async function undo() {
    setBusy(true)
    try { await undoQuickPay(loan, undoId); setUndoId(null); await reload() } catch (e) { notify(e.message, 'error') }
    setBusy(false)
  }
  async function remind() {
    await copyText(reminderText(loan, inst))
    flash('Copied')
  }
  const num = (v) => v.replace(/[^\d.]/g, '')

  return (
    <div>
      <div className={cx('flex items-center gap-3 px-4', compact ? 'min-h-[60px] py-2' : 'min-h-[68px] py-3')}>
        <Link to={`/admin/clients/${loan.client_id}`} className="flex min-w-0 flex-1 items-center gap-3">
          <div className="min-w-0">
            <div className="truncate text-sm font-semibold">{loan.client?.full_name}</div>
            <div className={cx('mt-0.5 truncate text-xs', late ? 'text-rust' : 'text-ink-faint')}>{meta}</div>
          </div>
        </Link>
        <Link to={`/admin/loans/${loan.id}`} className={cx('text-right text-[15px] font-semibold num', paid || undoId ? 'text-ink-faint' : late ? 'text-rust' : 'text-ink')}>{peso(amount)}</Link>
        <div className="flex shrink-0 items-center gap-1.5">
          {!paid && !undoId && !open && inst && (
            <button onClick={remind} aria-label={`Copy a reminder for ${loan.client?.full_name}`} title="Copy reminder message"
              className={cx('h-11 w-11 items-center justify-center rounded-[10px] border border-line bg-card text-ink-soft transition-colors hover:text-ink', compact ? 'hidden sm:flex' : 'flex')}>
              {msg ? <Check size={16} strokeWidth={2} /> : <MessageCircle size={17} strokeWidth={1.6} />}
            </button>
          )}
          {undoId ? (
            <button onClick={undo} disabled={busy} className="flex h-11 items-center gap-1 rounded-[10px] border border-moss/20 bg-moss-light px-3 text-[13px] font-semibold text-moss transition-colors disabled:opacity-60">
              <Undo2 size={14} strokeWidth={2} />Undo
            </button>
          ) : paid ? (
            <span className="flex h-11 items-center gap-1 rounded-[10px] bg-moss-light px-3 text-[13px] font-semibold text-moss"><Check size={14} strokeWidth={2.2} />Paid</span>
          ) : open ? (
            <button onClick={() => setOpen(false)} className="h-11 rounded-[10px] border border-line bg-card px-3 text-[13px] font-medium text-ink-soft">Cancel</button>
          ) : (
            <button onClick={start} disabled={busy || !(amount > 0)} className="h-11 rounded-[10px] bg-moss px-4 text-[13px] font-medium text-white transition-colors hover:bg-moss-dark disabled:opacity-60">Paid</button>
          )}
        </div>
      </div>

      {open && (
        <form onSubmit={(e) => { e.preventDefault(); save() }} className="space-y-3 border-t border-dashed border-line bg-paper px-4 pb-4 pt-3">
          <div className="grid grid-cols-2 gap-2.5">
            <label className="col-span-2 block">
              <span className="mb-1 block text-xs font-medium text-ink-soft">Amount received</span>
              <div className="relative">
                <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 font-semibold text-ink-faint">₱</span>
                <input autoFocus inputMode="decimal" value={f.amount} onChange={(e) => setF({ ...f, amount: num(e.target.value) })} onFocus={(e) => e.target.select()}
                  className="input h-12 pl-7 !text-lg font-semibold num" />
              </div>
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-soft">Late fee collected</span>
              <input inputMode="decimal" placeholder="₱0" value={f.penalty} onChange={(e) => setF({ ...f, penalty: num(e.target.value) })} className="input h-11 num" />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-ink-soft">Date paid</span>
              <input type="date" value={f.date} max={today} onChange={(e) => setF({ ...f, date: e.target.value })} className="input h-11" />
            </label>
          </div>
          {amt > 0 && (
            <p className={cx('text-xs', short > 0 ? 'text-amber' : 'text-ink-soft')}>
              {short > 0 ? `Short by ${peso(short)}; that stays due on this payment. ` : amt > amount ? `${peso(round2(amt - amount))} more than due goes to the next payment. ` : ''}
              {after > 0 ? `Balance after: ${peso(after)}` : 'This pays off the loan.'}
            </p>
          )}
          <Button type="submit" className="!h-12 w-full" loading={busy} disabled={!(amt > 0) && !(Number(f.penalty) > 0)}>Save payment</Button>
        </form>
      )}
    </div>
  )
}
