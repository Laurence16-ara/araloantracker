// The payment form used on Today and on the client page: filled with what's due, so a normal payment is
// just Save. Change the amount for a partial, late or bigger payment.
import { useRef, useState } from 'react'
import { useData } from '../lib/data.jsx'
import { peso, round2 } from '../lib/loanMath.js'
import { quickPay } from '../lib/quickpay.js'
import { cx } from '../lib/utils.js'
import { Button, notify } from './ui.jsx'

const num = (v) => v.replace(/[^\d.]/g, '')

// amount: what is due now. onSaved gets { id, amount } of the new payment, before the lists refresh.
export default function PayForm({ loan, amount, onSaved, className }) {
  const { reload, today } = useData()
  const [busy, setBusy] = useState(false)
  const saving = useRef(false)
  const [f, setF] = useState({ amount: String(round2(amount)), penalty: '', date: today })
  const amt = Number(f.amount) || 0
  const after = round2(loan.state.balance - amt)
  const short = round2(amount - amt)

  async function save() {
    // A second tap can land before the button is redrawn as disabled, so check here too.
    if (saving.current) return
    saving.current = true
    setBusy(true)
    try {
      const id = await quickPay(loan, amt, { paidOn: f.date, penalty: f.penalty })
      onSaved({ id, amount: amt })
      await reload()
    } catch (e) { notify(e.message, 'error') }
    saving.current = false
    setBusy(false)
  }

  return (
    <form onSubmit={(e) => { e.preventDefault(); save() }} className={cx('space-y-3', className)}>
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
  )
}
