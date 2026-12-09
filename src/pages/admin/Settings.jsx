import { useEffect, useState } from 'react'
import { supabase } from '../../lib/supabase.js'
import { useData } from '../../lib/data.jsx'
import { exportBackup } from '../../lib/exports.js'
import { DEFAULT_TEMPLATE, buildContractText } from '../../lib/contract.js'
import { Button, Card, ErrorNote, Field, Modal, PageHeader, notify } from '../../components/ui.jsx'
import ContractView from '../../components/ContractView.jsx'
import SignaturePad from '../../components/SignaturePad.jsx'

const PLACEHOLDERS = ['agreement_date', 'lender_name', 'lender_address', 'borrower_name', 'borrower_address', 'borrower_phone', 'principal', 'release_date', 'due_date', 'total', 'payment_terms', 'interest', 'interest_rate', 'penalty_rate', 'penalty_example']

export default function Settings() {
  const data = useData()
  const { settings, reload } = data
  const [f, setF] = useState(settings)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState(null)
  const [err, setErr] = useState(null)
  const [preview, setPreview] = useState(false)
  const [copied, setCopied] = useState(false)
  useEffect(() => { setF({ ...settings, contract_template: settings.contract_template || DEFAULT_TEMPLATE }) }, [settings])
  const set = (k) => (e) => setF({ ...f, [k]: e.target.type === 'checkbox' ? e.target.checked : e.target.value })
  const applyLink = `${window.location.origin}/apply`

  async function save() {
    setBusy(true); setErr(null); setMsg(null)
    const { error } = await supabase.from('settings').update({
      lender_name: f.lender_name, lender_address: f.lender_address,
      default_rate: Number(f.default_rate), penalty_rate: Number(f.penalty_rate),
      min_amount: Number(f.min_amount), max_amount: Number(f.max_amount), apply_open: f.apply_open,
      contract_template: f.contract_template.trim() === DEFAULT_TEMPLATE.trim() ? null : f.contract_template,
      updated_at: new Date().toISOString(),
    }).eq('id', 1)
    setBusy(false)
    if (error) return setErr(error.message)
    setMsg('Saved.')
    reload()
  }

  const sampleText = buildContractText({
    loan: { principal: 10000, interest: 2000, interest_rate: f.default_rate, schedule: 'weekly', release_date: data.today },
    client: { full_name: 'Juan Dela Cruz', address: 'Santa Rosa, Laguna', phone: '09171234567' },
    settings: f,
  })

  return (
    <>
      <PageHeader title="Settings" />
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="space-y-5">
        <Card className="space-y-4 p-5">
          <h2 className="font-semibold">Lender & rates</h2>
          <Field label="Lender name"><input className="input" value={f.lender_name || ''} onChange={set('lender_name')} /></Field>
          <Field label="Lender address"><input className="input" value={f.lender_address || ''} onChange={set('lender_address')} /></Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Default interest (% per month)"><input className="input num" value={f.default_rate ?? ''} onChange={set('default_rate')} /></Field>
            <Field label="Late penalty (% per day of overdue installment)"><input className="input num" value={f.penalty_rate ?? ''} onChange={set('penalty_rate')} /></Field>
            <Field label="Online min amount"><input className="input num" value={f.min_amount ?? ''} onChange={set('min_amount')} /></Field>
            <Field label="Online max amount"><input className="input num" value={f.max_amount ?? ''} onChange={set('max_amount')} /></Field>
          </div>
        </Card>
        <LenderSignature current={settings.lender_signature} name={settings.lender_name} onSaved={reload} />
        </div>

        <div className="space-y-5">
          <Card className="space-y-3 p-5">
            <h2 className="font-semibold">Online application page</h2>
            <label className="flex items-center gap-3 text-sm">
              <input type="checkbox" className="h-5 w-5 accent-moss" checked={!!f.apply_open} onChange={set('apply_open')} />
              <span>Accept new applications</span>
            </label>
            <div className="break-all rounded-lg bg-paper px-3 py-2 text-sm">{applyLink}</div>
            <Button size="sm" variant="secondary" onClick={async () => { await navigator.clipboard.writeText(applyLink).catch(() => {}); setCopied(true); setTimeout(() => setCopied(false), 1500) }}>
              {copied ? 'Copied ✓' : 'Copy link'}
            </Button>
          </Card>
          <Backups data={data} />
          <PhotoCleanup />
        </div>

        <Card className="space-y-3 p-5 lg:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="font-semibold">Contract text</h2>
            <div className="flex gap-2">
              <Button size="sm" variant="secondary" onClick={() => setPreview(true)}>Preview</Button>
              <Button size="sm" variant="ghost" onClick={() => confirm('Reset the contract to the original text?') && setF({ ...f, contract_template: DEFAULT_TEMPLATE })}>Reset</Button>
            </div>
          </div>
          <p className="text-xs text-ink-faint">
            <b>**text**</b> = bold. Blank line = new paragraph. These are filled in automatically:{' '}
            {PLACEHOLDERS.map((p) => <code key={p} className="mr-1 rounded bg-paper px-1">{`{{${p}}}`}</code>)}
          </p>
          <textarea className="input font-mono !text-[13px] leading-relaxed" rows={22} value={f.contract_template || ''} onChange={set('contract_template')} />
          <p className="text-xs text-ink-faint">Changes only apply to new contracts. Contracts already signed keep their original text.</p>
        </Card>
      </div>

      <div className="sticky bottom-20 mt-5 flex items-center justify-end gap-3 lg:bottom-4">
        {msg && <span className="text-sm font-semibold text-moss">{msg}</span>}
        <ErrorNote>{err}</ErrorNote>
        <Button size="lg" onClick={save} loading={busy}>Save settings</Button>
      </div>

      <Modal open={preview} onClose={() => setPreview(false)} title="Contract preview (sample loan)" wide>
        <ContractView text={sampleText} lenderName={f.lender_name} lenderSignature={settings.lender_signature} borrowerName="Juan Dela Cruz" />
      </Modal>
    </>
  )
}

function LenderSignature({ current, name, onSaved }) {
  const [editing, setEditing] = useState(!current)
  const [sig, setSig] = useState(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  async function save(value) {
    setBusy(true); setErr(null)
    const { error } = await supabase.from('settings').update({ lender_signature: value, updated_at: new Date().toISOString() }).eq('id', 1)
    setBusy(false)
    if (error) return setErr(error.message)
    setEditing(false); setSig(null)
    onSaved()
  }
  return (
    <Card className="space-y-3 p-5">
      <div>
        <h2 className="font-semibold">Lender signature</h2>
        <p className="text-sm text-ink-soft">Sign once. It appears on the lender line of every contract{name ? `, above "${name}"` : ''}.</p>
      </div>
      {!editing && current ? (
        <>
          <div className="flex h-24 items-center justify-center rounded-xl border border-line bg-white p-2">
            <img src={current} alt="Lender signature" className="max-h-20 max-w-full" />
          </div>
          <div className="flex gap-2">
            <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>Sign again</Button>
            <Button size="sm" variant="ghost" loading={busy} onClick={() => confirm('Remove the lender signature from contracts?') && save(null)}>Remove</Button>
          </div>
        </>
      ) : (
        <>
          <SignaturePad onChange={setSig} />
          <div className="flex gap-2">
            <Button size="sm" disabled={!sig} loading={busy} onClick={() => save(sig)}>Save signature</Button>
            {current && <Button size="sm" variant="secondary" onClick={() => setEditing(false)}>Cancel</Button>}
          </div>
        </>
      )}
      <ErrorNote>{err}</ErrorNote>
    </Card>
  )
}

// Backups: an automatic snapshot is saved every night (kept 14 days). Downloading one now and then
// keeps a copy outside Supabase, which protects against losing the whole project.
function Backups({ data }) {
  const [snaps, setSnaps] = useState(null)
  const [busy, setBusy] = useState(null)
  const [err, setErr] = useState(null)
  const load = async () => {
    const { data: rows, error } = await supabase.rpc('list_snapshots')
    if (error) { setErr(error.message); setSnaps([]) } else { setErr(null); setSnaps(rows || []) }
  }
  useEffect(() => { load() }, [])
  async function download(id, at) {
    setBusy(id)
    const { data: d, error } = await supabase.rpc('get_snapshot', { p_id: id })
    setBusy(null)
    if (error) return notify(error.message, 'error')
    const blob = new Blob([JSON.stringify(d, null, 1)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob); a.download = `Ara backup ${String(at).slice(0, 10)}.json`; a.click()
    setTimeout(() => URL.revokeObjectURL(a.href), 5000)
    try { localStorage.setItem('ara-last-backup', new Date().toISOString()) } catch { /* private mode */ }
  }
  async function takeNow() {
    setBusy('now')
    const { error } = await supabase.rpc('take_snapshot')
    setBusy(null)
    if (error) return notify(error.message, 'error')
    notify('Snapshot saved')
    load()
  }
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Backups</h2>
      <p className="text-sm text-ink-soft">A full snapshot is saved automatically every night at 2 AM and kept for 14 days. Download one every week or two and keep it in Google Drive, so a copy exists outside Supabase.</p>
      {err && <p className="text-sm text-rust">Snapshots aren&apos;t set up yet: {err}</p>}
      {snaps && snaps.length > 0 && (
        <ul className="divide-y divide-line rounded-xl border border-line text-sm">
          {snaps.slice(0, 5).map((x) => (
            <li key={x.id} className="flex items-center justify-between px-3 py-2">
              <span>{new Date(x.taken_at).toLocaleString('en-PH', { timeZone: 'Asia/Manila', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })} <span className="num text-xs text-ink-faint">{x.size_kb} kB</span></span>
              <Button size="sm" variant="ghost" onClick={() => download(x.id, x.taken_at)} loading={busy === x.id}>Download</Button>
            </li>
          ))}
        </ul>
      )}
      <div className="flex flex-wrap gap-2">
        <Button size="sm" variant="secondary" onClick={takeNow} loading={busy === 'now'}>Save a snapshot now</Button>
        <Button size="sm" variant="secondary" onClick={() => exportBackup(data)}>Download as Excel</Button>
      </div>
    </Card>
  )
}

// Privacy notice promise: photos from applications that were not approved are deleted after 60 days.
function PhotoCleanup() {
  const { clients, loansByClient, reload } = useData()
  const [busy, setBusy] = useState(false)
  const cutoff = new Date(Date.now() - 60 * 864e5).toISOString()
  const stale = clients.filter((c) => (c.id_photo_path || c.selfie_path) && c.created_at < cutoff
    && (c.status === 'rejected' || (c.status === 'pending' && !(loansByClient[c.id] || []).some((l) => ['active', 'paid', 'for_release', 'awaiting_signature'].includes(l.status)))))
  async function run() {
    if (!confirm(`Delete the ID and selfie photos of ${stale.length} application${stale.length === 1 ? '' : 's'} not approved within 60 days? This cannot be undone.`)) return
    setBusy(true)
    const paths = stale.flatMap((c) => [c.id_photo_path, c.selfie_path]).filter(Boolean)
    const { error } = await supabase.storage.from('kyc').remove(paths)
    if (!error) {
      const r = await supabase.from('clients').update({ id_photo_path: null, selfie_path: null }).in('id', stale.map((c) => c.id))
      if (r.error) notify(r.error.message, 'error'); else notify('Old photos deleted')
    } else notify(error.message, 'error')
    setBusy(false)
    reload()
  }
  return (
    <Card className="space-y-3 p-5">
      <h2 className="font-semibold">Old application photos</h2>
      <p className="text-sm text-ink-soft">The privacy notice on the apply page promises that photos from applications that weren&apos;t approved are deleted after 60 days.</p>
      {stale.length
        ? <Button size="sm" variant="secondary" onClick={run} loading={busy}>Delete {stale.length} old photo set{stale.length === 1 ? '' : 's'}</Button>
        : <p className="text-sm text-ink-faint">Nothing to delete right now.</p>}
    </Card>
  )
}
