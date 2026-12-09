import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import { supabase, fetchAll } from './supabase.js'
import { loanState, todayPH } from './loanMath.js'

const DataCtx = createContext(null)

// Lists leave out signature images (tens of kB each); they load only where a contract is shown.
const LOAN_COLS = 'id,loan_no,client_id,principal,interest_rate,interest,schedule,release_date,status,paid_at,penalty_waived,sign_token,sign_expires_at,lender_name_snapshot,signed_name,signed_at,contract_text,source,note,created_at,payout_method,payout_other,payout_account,signed_via'
const CLIENT_COLS = 'id,full_name,aliases,phone,address,facebook,referred_by,referred_by_text,id_type,id_photo_path,selfie_path,status,source,notes,created_at'

const imageCache = new Map()
// The signature images of one signed loan: { signature, lender_signature_snapshot }, cached for the session.
export function useLoanImages(loan) {
  const id = loan?.signed_at ? loan.id : null
  const [imgs, setImgs] = useState(() => (id && imageCache.get(id)) || null)
  useEffect(() => {
    if (!id) return
    if (imageCache.has(id)) { setImgs(imageCache.get(id)); return }
    let live = true
    supabase.from('loans').select('signature,lender_signature_snapshot').eq('id', id).single().then(({ data }) => {
      if (!data) return
      imageCache.set(id, data)
      if (live) setImgs(data)
    })
    return () => { live = false }
  }, [id])
  return imgs
}

export function DataProvider({ children }) {
  const [raw, setRaw] = useState({ settings: null, clients: [], loans: [], payments: [] })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState(null)

  const reload = useCallback(async () => {
    try {
      const [settingsRes, clients, loans, payments] = await Promise.all([
        supabase.from('settings').select('*').eq('id', 1).single(),
        fetchAll('clients', CLIENT_COLS),
        fetchAll('loans', LOAN_COLS, 'loan_no'),
        fetchAll('payments', '*', 'paid_on'),
      ])
      if (settingsRes.error) throw settingsRes.error
      setRaw({ settings: settingsRes.data, clients, loans, payments })
      setError(null)
    } catch (e) {
      setError(e.message || String(e))
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    reload()
  }, [reload])

  // Pick up new applications without a page reload: when the tab is opened again, and every 2 minutes.
  useEffect(() => {
    const onVisible = () => { if (document.visibilityState === 'visible') reload() }
    document.addEventListener('visibilitychange', onVisible)
    const timer = setInterval(() => { if (document.visibilityState === 'visible') reload() }, 120000)
    return () => { document.removeEventListener('visibilitychange', onVisible); clearInterval(timer) }
  }, [reload])

  const derived = useMemo(() => {
    const today = todayPH()
    const penaltyRate = raw.settings?.penalty_rate ?? 3
    const clientsById = Object.fromEntries(raw.clients.map((c) => [c.id, c]))
    const paysByLoan = {}
    raw.payments.forEach((p) => (paysByLoan[p.loan_id] ||= []).push(p))
    const loans = raw.loans.map((l) => {
      const payments = paysByLoan[l.id] || []
      return { ...l, client: clientsById[l.client_id], payments, state: loanState(l, payments, today, penaltyRate) }
    })
    const loansByClient = {}
    loans.forEach((l) => (loansByClient[l.client_id] ||= []).push(l))
    return { today, clientsById, loans, loansByClient, loansById: Object.fromEntries(loans.map((l) => [l.id, l])) }
  }, [raw])

  const value = { ...raw, ...derived, loading, error, reload }
  return <DataCtx.Provider value={value}>{children}</DataCtx.Provider>
}

export const useData = () => useContext(DataCtx)
