import { useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useData } from '../../lib/data.jsx'
import { peso, fmtDate } from '../../lib/loanMath.js'
import { Avatar, Badge, Button, Card, Empty, PageHeader, Segmented } from '../../components/ui.jsx'
import { Plus } from 'lucide-react'
import { ClientModal } from '../../components/admin.jsx'

export default function Clients() {
  const { clients, loansByClient } = useData()
  const nav = useNavigate()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('all')
  const [add, setAdd] = useState(false)

  const rows = useMemo(() => clients.map((c) => {
    const ls = (loansByClient[c.id] || []).filter((l) => ['active', 'paid'].includes(l.status))
    const active = ls.filter((l) => l.status === 'active')
    return {
      c,
      count: ls.length,
      borrowed: ls.reduce((s, l) => s + Number(l.principal), 0),
      balance: active.reduce((s, l) => s + l.state.balance, 0),
      overdue: active.some((l) => l.state.isOverdue),
      last: ls.map((l) => l.release_date).sort().pop(),
    }
  }), [clients, loansByClient])

  const shown = rows
    .filter((r) => filter === 'all' || (filter === 'unpaid' && r.balance > 0) || (filter === 'overdue' && r.overdue) || (filter === 'blocked' && r.c.status === 'blocked'))
    .filter((r) => r.c.status !== 'rejected' || filter === 'all')
    .filter((r) => !q || `${r.c.full_name} ${r.c.aliases || ''} ${r.c.phone || ''}`.toLowerCase().includes(q.toLowerCase()))
    .sort((a, b) => (b.last || '').localeCompare(a.last || '') || a.c.full_name.localeCompare(b.c.full_name))

  return (
    <>
      <PageHeader title="Clients" sub={`${clients.length} clients`} actions={<Button onClick={() => setAdd(true)}><Plus size={16} strokeWidth={2} />Client</Button>} />
      <Card>
        <div className="flex flex-wrap items-center gap-3 border-b border-line p-3">
          <input className="input sm:max-w-xs" placeholder="Search name, other names, phone…" value={q} onChange={(e) => setQ(e.target.value)} />
          <Segmented value={filter} onChange={setFilter} options={[['all', 'All'], ['unpaid', 'Has balance'], ['overdue', 'Overdue'], ['blocked', 'Blocked']]} />
        </div>
        {shown.length ? (<>
          {/* Phone: one row per person */}
          <ul className="divide-y divide-line sm:hidden">
            {shown.map(({ c, count, balance, overdue, last }) => (
              <li key={c.id}>
                <button onClick={() => nav(`/admin/clients/${c.id}`)} className="flex w-full items-center gap-3 px-4 py-3 text-left active:bg-paper">
                  <Avatar name={c.full_name} tone={overdue ? 'rust' : 'moss'} />
                  <span className="min-w-0 flex-1">
                    <span className="flex items-center gap-2"><span className="truncate text-sm font-semibold">{c.full_name}</span>{c.status !== 'approved' && <Badge status={c.status} />}</span>
                    <span className="block truncate text-xs text-ink-faint">{count ? `${count} loan${count === 1 ? '' : 's'}${last ? ` · last ${fmtDate(last, { month: 'short', day: 'numeric', year: 'numeric' })}` : ''}` : 'No loans yet'}</span>
                  </span>
                  {balance > 0 && <span className={`text-sm font-semibold num ${overdue ? 'text-rust' : ''}`}>{peso(balance)}</span>}
                </button>
              </li>
            ))}
          </ul>
          <div className="hidden overflow-x-auto sm:block">
            <table className="tbl w-full">
              <thead><tr><th>Name</th><th>Mobile</th><th className="!text-right">Loans</th><th className="!text-right">Borrowed</th><th className="!text-right">Balance</th><th>Last loan</th></tr></thead>
              <tbody>
                {shown.map(({ c, count, borrowed, balance, overdue, last }) => (
                  <tr key={c.id} className="click" onClick={() => nav(`/admin/clients/${c.id}`)}>
                    <td className="font-semibold">
                      {c.full_name}{' '}
                      {c.status !== 'approved' && <Badge status={c.status} />}
                      {c.aliases && <div className="max-w-[260px] truncate text-[11px] font-normal text-ink-faint">aka {c.aliases}</div>}
                    </td>
                    <td className="text-ink-soft num">{c.phone || '—'}</td>
                    <td className="text-right num">{count}</td>
                    <td className="text-right num">{peso(borrowed)}</td>
                    <td className={`text-right font-semibold num ${overdue ? 'text-rust' : ''}`}>{balance ? peso(balance) : '—'}</td>
                    <td className="text-ink-soft num">{last ? fmtDate(last) : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>) : <Empty>No clients found</Empty>}
      </Card>
      <ClientModal open={add} onClose={(id) => { setAdd(false); if (id) nav(`/admin/clients/${id}`) }} />
    </>
  )
}
