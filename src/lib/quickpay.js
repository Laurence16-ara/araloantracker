// One-tap payments from the Today screen and the client page.
import { supabase } from './supabase.js'
import { fmtDate, peso, round2, todayPH, SCHEDULES } from './loanMath.js'

// Records `amount` as paid today (method bank). The database marks the loan paid when it is covered.
// Returns the new payment's id so it can be undone.
export async function quickPay(loan, amount, { paidOn, penalty = 0, method = 'bank', note = null } = {}) {
  const amt = round2(Number(amount))
  const pen = round2(Number(penalty) || 0)
  if (!(amt > 0) && !(pen > 0)) throw new Error('Enter the amount received.')
  const { data, error } = await supabase.from('payments')
    .insert({ loan_id: loan.id, amount: amt > 0 ? amt : 0, penalty: pen, paid_on: paidOn || todayPH(), method, note })
    .select('id').single()
  if (error) throw error
  return data?.id
}

// Removes a payment made by quickPay. The database reopens the loan if it is no longer covered.
export async function undoQuickPay(loan, paymentId) {
  const { error } = await supabase.from('payments').delete().eq('id', paymentId)
  if (error) throw error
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
