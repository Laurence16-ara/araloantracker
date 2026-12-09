import { useMemo, useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cx } from '../../lib/utils.js'
import { Link, useNavigate } from 'react-router-dom'
import { useData } from '../../lib/data.jsx'
import { peso, fmtDate, diffDays, monthKey, monthLabel, interestShare, COUNTS_AS_LENT } from '../../lib/loanMath.js'
import { Button, Card, Empty, PageHeader, Stat } from '../../components/ui.jsx'
import { NewLoanModal } from '../../components/admin.jsx'

export default function Dashboard() {
  const { loans, today } = useData()
  const [newLoan, setNewLoan] = useState(false)
  const nav = useNavigate()

  const d = useMemo(() => {
    const month = monthKey(today)
    const active = loans.filter((l) => l.status === 'active')
    const overdue = active.filter((l) => l.state.isOverdue).sort((a, b) => b.state.daysOverdue - a.state.daysOverdue)
    const dueSoon = []
    active.forEach((l) =>
      l.state.installments.forEach((i) => {
        const days = diffDays(i.due, today)
        if (['upcoming', 'partial', 'due_today'].includes(i.status) && days >= 0 && days <= 7) dueSoon.push({ loan: l, inst: i, days })
      }),
    )
    dueSoon.sort((a, b) => a.days - b.days)
    const thisMonth = loans.filter((l) => COUNTS_AS_LENT.includes(l.status) && monthKey(l.release_date) === month)
    let collected = 0, collectedInterest = 0, penalties = 0
    loans.forEach((l) => l.payments.forEach((p) => {
      if (monthKey(p.paid_on) !== month) return
      collected += Number(p.amount); collectedInterest += interestShare(l, p.amount); penalties += Number(p.penalty)
    }))
    return {
      month,
      outstanding: active.reduce((s, l) => s + l.state.balance, 0),
      activeCount: active.length,
      overdue,
      overdueAmt: overdue.reduce((s, l) => s + l.state.overdueAmount, 0),
      dueSoon,
      dueWeekAmt: dueSoon.reduce((s, x) => s + x.inst.remaining, 0),
      lent: thisMonth.reduce((s, l) => s + Number(l.principal), 0),
      booked: thisMonth.reduce((s, l) => s + Number(l.interest), 0),
      lentCount: thisMonth.length,
      collected, collectedInterest, penalties,
      toRelease: loans.filter((l) => l.status === 'for_release' && l.signed_via !== 'application').length,
      awaiting: loans.filter((l) => l.status === 'awaiting_signature' && l.sign_token).length,
      newApps: loans.filter((l) => (l.status === 'for_release' && l.signed_via === 'application') || (l.status === 'awaiting_signature' && !l.sign_token)).length,
    }
  }, [loans, today])

  const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`
  const needs = [
    d.newApps > 0 && { dot: 'bg-rust', text: `${plural(d.newApps, 'new application')} to review` },
    d.toRelease > 0 && { dot: 'bg-amber', text: `${plural(d.toRelease, 'signed loan')} waiting for release` },
    d.awaiting > 0 && { dot: 'bg-ink-faint', text: `${d.awaiting} waiting for client signature` },
  ].filter(Boolean)

  return (
    <>
      <PageHeader
        title="Dashboard"
        sub={fmtDate(today, { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' })}
        actions={<Button onClick={() => setNewLoan(true)}>New loan</Button>}
      />

      {needs.length > 0 && (
        <Link to="/admin/applications" className="mb-4 flex items-center gap-4 rounded-xl border border-line bg-card px-4 py-3 shadow-card transition-colors hover:bg-paper">
          <ul className="flex flex-1 flex-col gap-1.5 text-sm sm:flex-row sm:flex-wrap sm:gap-x-6">
            {needs.map((n) => (
              <li key={n.text} className="flex items-center gap-2"><span className={cx('h-2 w-2 shrink-0 rounded-full', n.dot)} />{n.text}</li>
            ))}
          </ul>
          <span className="flex shrink-0 items-center gap-0.5 text-sm font-medium text-moss">Applications<ChevronRight size={16} strokeWidth={1.5} /></span>
        </Link>
      )}

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Money out now" value={peso(d.outstanding)} sub={plural(d.activeCount, 'unpaid loan')} />
        <Stat label="Overdue" value={peso(d.overdueAmt)} sub={plural(d.overdue.length, 'loan')} tone={d.overdue.length ? 'rust' : undefined} />
        <Stat label="Due in 7 days" value={peso(d.dueWeekAmt)} sub={plural(d.dueSoon.length, 'payment')} />
        <Stat label={`Interest in ${monthLabel(d.month)}`} value={peso(d.booked)} sub={`${peso(d.collectedInterest)} collected`} />
      </div>

      <div className="mt-3 flex flex-wrap items-baseline gap-x-8 gap-y-2 rounded-xl border border-line px-4 py-3 text-sm">
        <span className="text-ink-faint">This month</span>
        <span><span className="text-ink-soft">Lent</span> <b className="font-semibold num">{peso(d.lent)}</b> <span className="text-ink-faint">· {plural(d.lentCount, 'loan')}</span></span>
        <span><span className="text-ink-soft">Collected</span> <b className="font-semibold num">{peso(d.collected)}</b></span>
        <span><span className="text-ink-soft">Penalties</span> <b className="font-semibold num">{peso(d.penalties)}</b></span>
      </div>

      <div className="mt-6 grid items-start gap-5 lg:grid-cols-2 [&>*]:min-w-0">
        <Card>
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <h2 className="font-semibold">Due in the next 7 days</h2>
            {d.dueSoon.length > 0 && <span className="text-sm font-semibold num">{peso(d.dueWeekAmt)}</span>}
          </div>
          {d.dueSoon.length ? (
            <ul>
              {d.dueSoon.map(({ loan, inst, days }) => {
                const total = loan.state.installments.length
                return (
                  <li key={loan.id + inst.n} onClick={() => nav(`/admin/loans/${loan.id}`)} className="flex h-16 cursor-pointer items-center gap-4 border-b border-line px-4 transition-colors last:border-0 hover:bg-paper">
                    <DayCell iso={inst.due} days={days} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-semibold">{loan.client?.full_name}</div>
                      <div className="mt-0.5 flex items-center gap-2 text-xs text-ink-faint">
                        {days === 0 ? <span className="font-medium text-amber">Due today</span> : days === 1 ? 'Tomorrow' : `In ${days} days`}
                        {total > 1 && <Ticks n={inst.n} total={total} />}
                      </div>
                    </div>
                    <div className="text-right font-semibold num">{peso(inst.remaining)}</div>
                  </li>
                )
              })}
            </ul>
          ) : <Empty>Nothing due this week</Empty>}
        </Card>

        <Card>
          <div className="flex items-baseline justify-between border-b border-line px-4 py-3">
            <h2 className="font-semibold">Overdue</h2>
            <span className="text-xs text-ink-faint">Longest late first</span>
          </div>
          {d.overdue.length ? (
            <ul>
              {d.overdue.map((l) => (
                <li key={l.id} onClick={() => nav(`/admin/loans/${l.id}`)} className="flex h-16 cursor-pointer items-center justify-between gap-4 border-b border-line px-4 transition-colors last:border-0 hover:bg-paper">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">{l.client?.full_name}</div>
                    <div className="mt-0.5 text-xs text-ink-faint">{plural(l.state.daysOverdue, 'day')} late · released {fmtDate(l.release_date)}</div>
                  </div>
                  <div className="text-right font-semibold text-rust num">{peso(l.state.balance)}</div>
                </li>
              ))}
            </ul>
          ) : <Empty>No overdue loans</Empty>}
        </Card>
      </div>

      <NewLoanModal open={newLoan} onClose={() => setNewLoan(false)} />
    </>
  )
}

// Ledger date column: day number over the weekday.
function DayCell({ iso, days }) {
  const dt = new Date(iso + 'T00:00:00Z')
  return (
    <div className={cx('flex w-10 shrink-0 flex-col items-center rounded-lg py-1', days === 0 ? 'bg-amber-light text-amber' : 'text-ink-soft')}>
      <span className="font-serif text-lg font-semibold leading-none num">{dt.getUTCDate()}</span>
      <span className="mt-0.5 text-[11px] leading-none">{dt.toLocaleDateString('en-US', { weekday: 'short', timeZone: 'UTC' })}</span>
    </div>
  )
}

// Which payment this is: ●●○○ = payment 2 of 4.
function Ticks({ n, total }) {
  return (
    <span className="flex items-center gap-1" title={`Payment ${n} of ${total}`} aria-label={`Payment ${n} of ${total}`}>
      {Array.from({ length: total }, (_, i) => (
        <span key={i} className={cx('h-1.5 w-1.5 rounded-full', i < n ? 'bg-moss' : 'bg-line')} />
      ))}
    </span>
  )
}
