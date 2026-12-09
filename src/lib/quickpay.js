// One-tap payments from the Today screen and the client page.
import { supabase } from './supabase.js'
import { fmtDate, peso, round2, todayPH, SCHEDULES } from './loanMath.js'

// Records `amount` as paid today (method bank) and closes the loan when it is covered.
// Returns the new payment's id so it can be undone.
export async function quickPay(loan, amount) {
  const amt = round2(Number(amount))
  if (!(amt > 0)) throw new Error('Nothing left to pay on this one.')
  const today = todayPH()
  const { data, error } = await supabase.from('payments')
    .insert({ loan_id: loan.id, amount: amt, penalty: 0, paid_on: today, method: 'bank', note: null })
    .select('id').single()
  if (error) throw error
  if (round2(loan.state.paid + amt) >= loan.state.total && loan.status === 'active') {
    const r = await supabase.from('loans').update({ status: 'paid', paid_at: today }).eq('id', loan.id)
    if (r.error) throw r.error
  }
  return data?.id
}

// Removes a payment made by quickPay and reopens the loan if it was closed by it.
export async function undoQuickPay(loan, paymentId) {
  const { error } = await supabase.from('payments').delete().eq('id', paymentId)
  if (error) throw error
  if (loan.status === 'paid') {
    const r = await supabase.from('loans').update({ status: 'active', paid_at: null }).eq('id', loan.id)
    if (r.error) throw r.error
  }
}

// Friendly reminder Ara can paste into Messenger.
export function reminderText(loan, inst) {
  const first = (loan.client?.full_name || '').split(' ')[0] || 'Hi'
  const md = { month: 'short', day: 'numeric' }
  const total = loan.state.installments.length
  const which = total > 1 ? ` (payment ${inst.n} of ${total})` : ''
  if (inst.status === 'overdue') {
    return `Hi ${first}, just a reminder that your payment of ${peso(inst.remaining)}${which} was due on ${fmtDate(inst.due, md)}. Please send it as soon as you can. Thank you!`
  }
  const when = inst.status === 'due_today' ? 'today' : `on ${fmtDate(inst.due, md)}`
  return `Hi ${first}, just a reminder that your payment of ${peso(inst.remaining)}${which} is due ${when}. Thank you!`
}

export const scheduleName = (loan) => (SCHEDULES[loan.schedule]?.label || '').toLowerCase()

export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true } catch { window.prompt('Copy this text', text); return false }
}
