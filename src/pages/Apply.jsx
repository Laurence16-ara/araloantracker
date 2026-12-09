import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase.js'
import { peso, interestFor, round2 } from '../lib/loanMath.js'
import { PAYOUT_METHODS } from '../lib/payout.js'
import { compressImage, normalizePhone, validPhone, cx } from '../lib/utils.js'
import PublicShell from '../components/PublicShell.jsx'
import { Button, Card, ErrorNote, Field, Spinner } from '../components/ui.jsx'
import { IdCardArt, SelfieArt } from '../components/IdIllustrations.jsx'
import SignaturePad from '../components/SignaturePad.jsx'
import ContractView from '../components/ContractView.jsx'
import { buildContractText } from '../lib/contract.js'
import { Camera, Check } from 'lucide-react'

const ID_TYPES = [
  'PhilSys National ID', "Driver's License", 'UMID', 'SSS ID', 'Passport', 'PRC ID',
  'Postal ID', "Voter's ID", 'PhilHealth ID', 'TIN ID', 'Other government ID',
]
const STEPS = ['Loan amount', 'Your details', 'Valid ID', 'Selfie with ID', 'Where to send', 'Review']
const LAST = STEPS.length - 1

export default function Apply() {
  const [settings, setSettings] = useState(null)
  const [loadErr, setLoadErr] = useState(null)
  const [step, setStep] = useState(0)
  const [f, setF] = useState({ full_name: '', phone: '', address: '', id_type: ID_TYPES[0], principal: '', payout_method: 'gcash', payout_other: '', use_my_number: true, payout_account: '' })
  const [idFile, setIdFile] = useState(null)
  const [selfieFile, setSelfieFile] = useState(null)
  const [holdingId, setHoldingId] = useState(false)
  const [signature, setSignature] = useState(null)
  const [consent, setConsent] = useState(false)
  const [captchaToken, setCaptchaToken] = useState('')
  const [errors, setErrors] = useState({})
  const [submitting, setSubmitting] = useState(false)
  const [submitErr, setSubmitErr] = useState(null)
  const [done, setDone] = useState(null)
  const captchaRef = useRef(null)
  const captchaWidget = useRef(null)

  useEffect(() => {
    supabase.rpc('public_settings').then(({ data, error }) => (error ? setLoadErr(error.message) : setSettings(data)))
  }, [])

  useEffect(() => {
    if (!import.meta.env.VITE_TURNSTILE_SITE_KEY || document.querySelector('script[data-turnstile]')) return
    const script = document.createElement('script')
    script.src = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit'
    script.async = true
    script.defer = true
    script.dataset.turnstile = 'true'
    document.head.appendChild(script)
    return undefined
  }, [])

  useEffect(() => {
    if (step !== LAST || !import.meta.env.VITE_TURNSTILE_SITE_KEY) return
    let cancelled = false
    const render = () => {
      if (cancelled || !captchaRef.current || !window.turnstile || captchaWidget.current) return
      captchaWidget.current = window.turnstile.render(captchaRef.current, {
        sitekey: import.meta.env.VITE_TURNSTILE_SITE_KEY,
        callback: (token) => setCaptchaToken(token),
        'expired-callback': () => setCaptchaToken(''),
        'error-callback': () => setCaptchaToken(''),
      })
    }
    render()
    const timer = window.setInterval(render, 300)
    return () => {
      cancelled = true
      window.clearInterval(timer)
      if (captchaWidget.current) window.turnstile?.remove?.(captchaWidget.current)
      captchaWidget.current = null
    }
  }, [step])

  const set = (k) => (e) => setF((s) => ({ ...s, [k]: e.target.value }))
  const amount = Number(f.principal) || 0
  const loan = useMemo(() => {
    const rate = settings?.default_rate ?? 20
    return { principal: amount, interest_rate: rate, interest: interestFor(amount, rate), schedule: null, release_date: null }
  }, [amount, settings])

  // The agreement the applicant reads and signs on the last step (the server checks it matches the lender's template).
  const contractText = useMemo(
    () => (settings ? buildContractText({ loan, client: { full_name: f.full_name.trim(), address: f.address.trim(), phone: normalizePhone(f.phone) }, settings }) : ''),
    [loan, settings, f.full_name, f.address, f.phone],
  )

  const phoneWallet = f.payout_method === 'gcash' || f.payout_method === 'maya'
  const payoutNumber = f.use_my_number ? normalizePhone(f.phone) : String(f.payout_account).replace(/\D/g, '')

  function validate(s) {
    const e = {}
    if (s === 0) {
      if (amount < settings.min_amount || amount > settings.max_amount)
        e.principal = `Amount must be between ${peso(settings.min_amount)} and ${peso(settings.max_amount)}.`
    }
    if (s === 1) {
      if (f.full_name.trim().split(/\s+/).length < 2) e.full_name = 'Please enter your full name (first and last name).'
      if (!validPhone(f.phone)) e.phone = 'Enter an 11-digit mobile number, e.g. 09171234567.'
      if (f.address.trim().length < 8) e.address = 'Please enter your complete address.'
    }
    if (s === 2 && !idFile) e.id = 'Please upload a photo of your valid ID.'
    if (s === 3 && !selfieFile) e.selfie = 'Please upload a selfie holding your ID.'
    else if (s === 3 && !holdingId) e.holding = 'Please check your photo and tick the box. If your ID is not in the selfie, retake it.'
    if (s === 4) {
      if (f.payout_method === 'other' && f.payout_other.trim().length < 2) e.payout_other = 'Please type the name of your bank or e-wallet.'
      if (!f.use_my_number) {
        if (phoneWallet && !validPhone(f.payout_account)) e.payout_account = 'Enter the 11-digit number of your account, e.g. 09171234567.'
        else if (!phoneWallet && !/^\d{10,20}$/.test(payoutNumber)) e.payout_account = 'Enter your account number (numbers only).'
      }
    }
    if (s === LAST && !signature) e.signature = 'Please sign in the box.'
    if (s === LAST && !consent) e.consent = 'Please read and agree to the privacy notice.'
    setErrors(e)
    return !Object.keys(e).length
  }
  const next = () => {
    if (!validate(step)) return
    setStep((s) => s + 1)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  /** Turns a Supabase function error into something the applicant (and we) can act on. */
  async function friendlyFunctionError(error) {
    // The function answered with an error: show its message.
    try {
      const body = await error.context?.json?.()
      if (body?.error) return body.error
    } catch {
      /* not JSON */
    }
    if (error.name === 'FunctionsFetchError')
      return "We couldn't reach our application service right now. Please try again in a few minutes, or message us to apply."
    if (error.name === 'FunctionsRelayError') return 'Our application service is busy. Please try again in a moment.'
    return error.message || 'Something went wrong. Please try again.'
  }

  async function submit() {
    if (!validate(LAST)) return
    if (!captchaToken) return setSubmitErr('Please complete the security check.')
    setSubmitting(true)
    setSubmitErr(null)
    try {
      const payload = new FormData()
      payload.append('captchaToken', captchaToken)
      payload.append('application', JSON.stringify({ full_name: f.full_name, address: f.address, id_type: f.id_type, phone: normalizePhone(f.phone), principal: amount, payout_method: f.payout_method, payout_other: f.payout_method === 'other' ? f.payout_other.trim() : null, payout_account: payoutNumber, signature, contract_text: contractText, privacy_consent: true }))
      payload.append('idPhoto', await compressImage(idFile), 'id.jpg')
      payload.append('selfie', await compressImage(selfieFile), 'selfie.jpg')
      const { data, error } = await supabase.functions.invoke('submit-application', { body: payload })
      if (error) throw new Error(await friendlyFunctionError(error))
      setDone(data)
      if (captchaWidget.current) window.turnstile?.reset?.(captchaWidget.current)
      window.scrollTo({ top: 0 })
    } catch (e) {
      setSubmitErr(e.message || 'Something went wrong. Please try again.')
    } finally {
      setCaptchaToken('')
      if (captchaWidget.current) window.turnstile?.reset?.(captchaWidget.current)
      setSubmitting(false)
    }
  }

  if (loadErr) return <PublicShell><ErrorNote>Could not load the form. Please refresh the page.</ErrorNote></PublicShell>
  if (!settings) return <PublicShell><div className="flex justify-center py-20 text-moss"><Spinner /></div></PublicShell>
  if (!settings.apply_open)
    return (
      <PublicShell lender={settings.lender_name}>
        <Card className="p-6 text-center">
          <h1 className="font-serif text-2xl font-semibold">Applications are closed</h1>
          <p className="mt-2 text-ink-soft">We're not accepting new applications right now. Please message us for details.</p>
        </Card>
      </PublicShell>
    )
  if (done)
    return (
      <PublicShell lender={settings.lender_name}>
        <Card className="p-6 text-center sm:p-10">
          <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-moss-light text-moss"><Check size={28} strokeWidth={2} /></div>
          <h1 className="font-serif text-2xl font-semibold">Application sent</h1>
          <p className="mt-2 text-ink-soft">
            Thank you, {f.full_name.split(' ')[0]}. We'll review your application, prepare the final payment schedule and release date, then send you a contract link to read and sign before release.
          </p>
          <div className="mt-5 inline-block rounded-lg bg-paper px-4 py-2 text-sm">
            Reference no. <span className="font-semibold num">#{done.loan_no}</span>
          </div>
        </Card>
      </PublicShell>
    )

  const total = round2(loan.principal + loan.interest)
  return (
    <PublicShell lender={settings.lender_name}>
      <div className="mb-6">
        <div className="mb-2 flex items-baseline justify-between text-[13px]">
          <span className="font-medium text-ink">{STEPS[step]}</span>
          <span className="text-ink-soft">Step {step + 1} of {STEPS.length}</span>
        </div>
        <div className="flex gap-1">
          {STEPS.map((x, i) => <div key={x} className={cx('h-1 flex-1 rounded-full transition-colors', i <= step ? 'bg-moss' : 'bg-line')} />)}
        </div>
        {step === 0 && <p className="mt-3 text-[13px] text-ink-soft">For new clients. Takes about 5 minutes, so have your valid ID ready.</p>}
      </div>

      {step === 0 && (
        <div className="space-y-6">
          <StepTitle sub={`Loans run for one month. ${settings.lender_name || 'We'} set${settings.lender_name ? 's' : ''} the payment dates with you after reviewing your application.`}>How much do you need?</StepTitle>
          <div className="grid grid-cols-2 gap-2.5">
            {[2000, 5000, 10000, 20000].filter((v) => v >= settings.min_amount && v <= settings.max_amount).map((v) => (
              <button key={v} type="button" onClick={() => setF((s) => ({ ...s, principal: String(v) }))}
                className={cx('h-14 rounded-xl text-[17px] font-semibold transition-colors num', amount === v ? 'border-2 border-moss bg-moss-light text-moss' : 'border border-line bg-card text-ink hover:border-ink-faint')}>
                {peso(v)}
              </button>
            ))}
          </div>
          <Field label="Or type an amount" hint={`From ${peso(settings.min_amount)} to ${peso(settings.max_amount)}`} error={errors.principal}>
            <div className="relative">
              <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-semibold text-ink-soft">₱</span>
              <input className="input h-14 pl-9 !text-[17px] font-semibold num" inputMode="numeric" value={f.principal}
                onChange={(e) => setF((s) => ({ ...s, principal: e.target.value.replace(/\D/g, '') }))} placeholder="0" />
            </div>
          </Field>
          {amount > 0 && (
            <Card className="space-y-2 p-4 text-sm">
              <Row k="You receive" v={peso(loan.principal)} />
              <Row k={`Interest, ${loan.interest_rate}% for 1 month`} v={peso(loan.interest)} />
              <div className="flex items-baseline justify-between border-t border-line pt-3">
                <span className="font-semibold">You pay back</span>
                <span className="font-serif text-2xl font-semibold num">{peso(total)}</span>
              </div>
            </Card>
          )}
        </div>
      )}

      {step === 1 && (
        <div className="space-y-5">
          <StepTitle>Tell us about yourself</StepTitle>
          <Field label="Full name" hint="As shown on your valid ID" error={errors.full_name}>
            <input className="input !py-3" value={f.full_name} onChange={set('full_name')} autoComplete="name" placeholder="Juan Dela Cruz" />
          </Field>
          <Field label="Mobile number" error={errors.phone}>
            <input className="input !py-3 num" value={f.phone} onChange={set('phone')} inputMode="tel" placeholder="09XXXXXXXXX" autoComplete="tel" />
          </Field>
          <Field label="Complete address" error={errors.address}>
            <textarea className="input !py-3" rows={3} value={f.address} onChange={set('address')} placeholder="House no., street, barangay, city" />
          </Field>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-5">
          <StepTitle sub="Take a clear photo of the front of your ID, like this:">Upload your valid ID</StepTitle>
          <IdCardArt className="mx-auto w-full max-w-[260px]" />
          <Tips items={['All 4 corners visible', 'Clear and readable, no glare', 'Not expired']} />
          <Field label="Type of ID">
            <select className="input !py-3" value={f.id_type} onChange={set('id_type')}>
              {ID_TYPES.map((t) => <option key={t}>{t}</option>)}
            </select>
          </Field>
          <PhotoInput file={idFile} onFile={setIdFile} error={errors.id} />
        </div>
      )}

      {step === 3 && (
        <div className="space-y-5">
          <StepTitle sub="Hold your ID beside your face, like this:">Take a selfie with your ID</StepTitle>
          <SelfieArt className="mx-auto w-full max-w-[260px]" />
          <Tips items={['Hold your ID beside your face', 'Your whole face is visible', 'Same ID as the last step', 'Good lighting, no sunglasses']} />
          <div className="rounded-xl border border-rust/30 bg-rust/5 px-4 py-3 text-sm">
            <b className="text-rust">Your ID must be in the selfie.</b> A selfie without your ID, or with an ID we can't read, means your application will not be approved.
          </div>
          <PhotoInput file={selfieFile} onFile={(file) => { setSelfieFile(file); setHoldingId(false) }} error={errors.selfie} />
          {selfieFile && (
            <div>
              <label className={cx('flex cursor-pointer items-start gap-3 rounded-xl border-2 bg-white px-4 py-3 text-sm', errors.holding ? 'border-rust/50' : holdingId ? 'border-moss' : 'border-line')}>
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-moss" checked={holdingId} onChange={(e) => setHoldingId(e.target.checked)} />
                <span>In this photo, <b>I am holding my ID beside my face</b> and both my face and the ID are clear.</span>
              </label>
              {errors.holding && <p className="mt-1 text-xs font-medium text-rust">{errors.holding}</p>}
            </div>
          )}
          <p className="text-xs text-ink-faint">Your photos are stored privately and only seen by the lender for verification.</p>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-5">
          <StepTitle>Where should we send your loan?</StepTitle>
          <div className="grid grid-cols-2 gap-2">
            {PAYOUT_METHODS.map(([k, label]) => (
              <button key={k} type="button"
                onClick={() => setF((x) => ({ ...x, payout_method: k, use_my_number: k === 'other' ? false : x.use_my_number }))}
                className={cx('h-14 rounded-xl px-4 text-left text-[15px] font-semibold transition-colors', f.payout_method === k ? 'border-2 border-moss bg-moss-light text-moss' : 'border border-line bg-card text-ink')}>
                {label}
              </button>
            ))}
          </div>
          {f.payout_method === 'other' && (
            <Field label="Bank or e-wallet name" error={errors.payout_other}>
              <input className="input !py-3" value={f.payout_other} onChange={set('payout_other')} placeholder="e.g. BPI, BDO, GoTyme, ShopeePay" />
            </Field>
          )}
          <label className="flex items-center gap-3 text-sm">
            <input type="checkbox" className="h-5 w-5 accent-moss" checked={f.use_my_number}
              onChange={(e) => setF((x) => ({ ...x, use_my_number: e.target.checked }))} />
            <span>Use my mobile number <b className="num">{normalizePhone(f.phone)}</b></span>
          </label>
          {!f.use_my_number && (
            <Field label="Account number" error={errors.payout_account}>
              <input className="input !py-3 num" inputMode="numeric" value={f.payout_account} onChange={set('payout_account')}
                placeholder={phoneWallet ? '09XXXXXXXXX' : 'Account number'} />
            </Field>
          )}
        </div>
      )}

      {step === LAST && (
        <div className="space-y-4">
          <Card className="space-y-3 p-5">
            <StepTitle>Review your application</StepTitle>
            <Row k="Requested amount" v={peso(amount)} />
            <Row k="Estimated interest (1 month)" v={peso(loan.interest)} />
            <Row k="Payout method" v={PAYOUT_METHODS.find(([key]) => key === f.payout_method)?.[1] || f.payout_method} />
          </Card>
          <Card className="space-y-3 p-5">
            <StepTitle>Loan agreement</StepTitle>
            <p className="text-sm text-ink-soft">Please read the agreement. If approved, the lender sets the payment schedule and release date, then sends your loan.</p>
            <div className="max-h-[60vh] overflow-y-auto rounded-xl">
              <ContractView text={contractText} lenderName={settings.lender_name} borrowerName={f.full_name.trim()} signature={signature} signedName={f.full_name.trim()} />
            </div>
            <div className="border-t border-line pt-3">
              <span className="label">Your signature</span>
              <p className="mb-2 text-sm text-ink-soft">By signing, I confirm that my details are true and I agree to this loan agreement.</p>
              <SignaturePad onChange={(v) => { setSignature(v); setErrors((e) => ({ ...e, signature: undefined })) }} />
              {errors.signature && <p className="mt-1 text-sm text-red-700">{errors.signature}</p>}
            </div>
            <div className="border-t border-line pt-3">
              <details className="rounded-xl border border-line bg-card px-4 py-3 text-sm text-ink-soft">
                <summary className="cursor-pointer font-medium text-ink">Privacy notice</summary>
                <div className="mt-2 space-y-2">
                  <p>{settings.lender_name || 'The lender'} collects your name, address, mobile number, valid ID, selfie with ID, signature and payout account only to check who you are, decide on your loan, send the money, and collect payments.</p>
                  <p>Your photos and details are stored privately and can be seen only by the lender. They are not shared or sold. Photos from applications that are not approved are deleted after 60 days; records of approved loans are kept while the loan is open and as long as the law requires after.</p>
                  <p>You can ask to see, correct, or delete your information by messaging the lender, as provided by the Data Privacy Act of 2012 (RA 10173).</p>
                </div>
              </details>
              <label className={cx('mt-3 flex cursor-pointer items-start gap-3 rounded-xl border-2 bg-white px-4 py-3 text-sm', errors.consent ? 'border-rust/50' : consent ? 'border-moss' : 'border-line')}>
                <input type="checkbox" className="mt-0.5 h-5 w-5 shrink-0 accent-moss" checked={consent} onChange={(e) => { setConsent(e.target.checked); setErrors((x) => ({ ...x, consent: undefined })) }} />
                <span>I have read the privacy notice and agree to the collection and use of my information as described.</span>
              </label>
              {errors.consent && <p className="mt-1 text-sm text-red-700">{errors.consent}</p>}
            </div>
            <div className="pt-2">{!import.meta.env.VITE_TURNSTILE_SITE_KEY ? <ErrorNote>Application security check is not configured yet.</ErrorNote> : <div ref={captchaRef} />}</div>
            <ErrorNote>{submitErr}</ErrorNote>
          </Card>
        </div>
      )}

      <div className="sticky bottom-0 -mx-4 mt-8 flex gap-3 border-t border-line bg-paper/95 px-4 pb-[max(16px,env(safe-area-inset-bottom))] pt-3 backdrop-blur sm:static sm:mx-0 sm:border-0 sm:bg-transparent sm:px-0 sm:pt-0">
        {step > 0 && (
          <Button variant="secondary" size="lg" className="!h-14" onClick={() => setStep((s) => s - 1)} disabled={submitting}>Back</Button>
        )}
        {step < LAST ? (
          <Button size="lg" className="!h-14 flex-1 !text-base" onClick={next}>Continue</Button>
        ) : (
          <Button size="lg" className="!h-14 flex-1 !text-base" onClick={submit} loading={submitting}>Submit application</Button>
        )}
      </div>
    </PublicShell>
  )
}

function Row({ k, v, bold }) {
  return (
    <div className={cx('flex justify-between py-0.5', bold && 'text-base font-semibold')}>
      <span className={bold ? '' : 'text-ink-soft'}>{k}</span>
      <span className="num">{v}</span>
    </div>
  )
}

function StepTitle({ children, sub }) {
  return (
    <div>
      <h1 className="font-serif text-[28px] font-semibold leading-tight">{children}</h1>
      {sub && <p className="mt-2 text-[15px] leading-relaxed text-ink-soft">{sub}</p>}
    </div>
  )
}

function Tips({ items }) {
  return (
    <ul className="space-y-1 text-sm text-ink-soft">
      {items.map((t) => <li key={t} className="flex items-center gap-2"><Check size={16} strokeWidth={2} className="shrink-0 text-moss" />{t}</li>)}
    </ul>
  )
}

function PhotoInput({ file, onFile, error }) {
  const [preview, setPreview] = useState(null)
  useEffect(() => {
    if (!file) return setPreview(null)
    const u = URL.createObjectURL(file)
    setPreview(u)
    return () => URL.revokeObjectURL(u)
  }, [file])
  return (
    <div>
      <label className={cx('flex cursor-pointer flex-col items-center gap-3 rounded-2xl border-2 border-dashed bg-card p-5 text-center', error ? 'border-rust/50' : 'border-line')}>
        {preview && <img src={preview} alt="" className="max-h-56 rounded-lg object-contain" />}
        <span className={cx('inline-flex h-12 items-center gap-2 rounded-[10px] px-5 text-[15px] font-semibold', preview ? 'text-moss' : 'bg-moss text-white')}>
          <Camera size={18} strokeWidth={1.8} />{file ? 'Change photo' : 'Take or upload photo'}
        </span>
        <input type="file" accept="image/*" className="hidden" onChange={(e) => e.target.files[0] && onFile(e.target.files[0])} />
      </label>
      {error && <p className="mt-1 text-xs font-medium text-rust">{error}</p>}
    </div>
  )
}
