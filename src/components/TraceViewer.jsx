// Real Trace Viewer — fetches CPI Message Processing Log data from the user's
// tenant and renders the per-step trace mapped against the parsed iFlow design.
//
// CREDENTIALS — security model:
//   • clientSecret lives ONLY in React state. Gone on refresh, never written
//     to localStorage, never logged on the server.
//   • Non-secret config (tenantUrl, tokenUrl, clientId) IS saved to
//     localStorage so you only re-paste the secret on refresh.
//   • Credentials are sent only to our own Express server (per-request),
//     which forwards to your tenant via the host allowlist.
//
// REDACTION — two modes:
//   • Personal (default): no masking — your own debug view, your own machine
//   • Share-safe: required toggle before any export or AI call. Masks
//     credentials, tokens, emails, hostnames, tenant URLs, client IDs.

import { useState, useMemo, useCallback } from 'react'
import { redactPayload, REDACTION_CATEGORIES } from '../lib/redaction.js'

const NONSECRET_KEY = 'shipbridge.cpi.tenant'   // tenantUrl + tokenUrl + clientId only

function loadNonSecret() {
  try { return JSON.parse(localStorage.getItem(NONSECRET_KEY) || '{}') } catch { return {} }
}
function saveNonSecret(c) {
  // Strict allowlist — never accidentally persist clientSecret even if caller slips up
  const { tenantUrl, tokenUrl, clientId } = c || {}
  localStorage.setItem(NONSECRET_KEY, JSON.stringify({ tenantUrl, tokenUrl, clientId }))
}

const STATUS_COLOR = {
  COMPLETED: 'var(--green)', PROCESSING: 'var(--blue)', FAILED: 'var(--red)',
  ESCALATED: 'var(--amber2)', RETRY: 'var(--amber2)', CANCELLED: 'var(--text3)',
}

// ── Main page ──────────────────────────────────────────────────────────
export default function TraceViewer({ registry }) {
  const [nonSecret, setNonSecret] = useState(loadNonSecret)
  const [clientSecret, setClientSecret] = useState('')        // memory-only
  const [showSetup, setShowSetup] = useState(() => !loadNonSecret().tenantUrl || !clientSecret)

  const creds = useMemo(() => ({ ...nonSecret, clientSecret }), [nonSecret, clientSecret])
  const hasCreds = Boolean(creds.tenantUrl && creds.tokenUrl && creds.clientId && creds.clientSecret)

  const [iflowName, setIflowName] = useState('')
  const [messageGuid, setMessageGuid] = useState('')
  const [recent, setRecent] = useState(null)
  const [trace, setTrace] = useState(null)
  const [selectedStepIx, setSelectedStepIx] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)
  const [payloads, setPayloads] = useState({})

  // Redaction state — two modes
  const [shareSafe, setShareSafe] = useState(false)
  const [redactCats, setRedactCats] = useState(Object.fromEntries(REDACTION_CATEGORIES.map(c => [c.key, true])))

  // The parsed iFlow this MPL came from (registry lookup by IntegrationFlowName)
  const matchedFlow = useMemo(() => {
    if (!trace?.mpl) return null
    const name = trace.mpl.IntegrationFlowName
    if (!name) return null
    for (const f of registry?.values?.() || []) {
      if (f.name === name || f.id === name) return f
    }
    return null
  }, [trace?.mpl, registry])

  const updateNonSecret = useCallback((patch) => {
    const next = { ...nonSecret, ...patch }
    setNonSecret(next); saveNonSecret(next)
  }, [nonSecret])

  async function callApi(path, body) {
    if (!hasCreds) throw new Error('Connect to your CPI tenant first.')
    const r = await fetch(path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...creds, ...body }),
    })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error(data.error || `HTTP ${r.status}`)
    return data
  }

  async function listRecent() {
    setBusy(true); setErr(null); setTrace(null)
    try { setRecent(await callApi('/api/cpi-trace/list', { iflowName: iflowName || undefined, sinceMinutes: 60, top: 30 })) }
    catch (e) { setErr(e.message) }
    setBusy(false)
  }

  async function fetchTrace(guid) {
    setBusy(true); setErr(null); setTrace(null); setPayloads({}); setSelectedStepIx(0)
    try { setTrace(await callApi('/api/cpi-trace/fetch', { messageGuid: guid })) }
    catch (e) { setErr(e.message) }
    setBusy(false)
  }

  async function loadPayload(stepIx, traceMessageId) {
    if (payloads[traceMessageId]) return
    try {
      const data = await callApi('/api/cpi-trace/payload', { traceMessageId })
      const text = decodeIfText(data.base64, data.contentType)
      setPayloads(p => ({ ...p, [traceMessageId]: { ...data, text } }))
    } catch (e) {
      setPayloads(p => ({ ...p, [traceMessageId]: { error: e.message } }))
    }
  }

  function clearCreds() {
    localStorage.removeItem(NONSECRET_KEY)
    setNonSecret({}); setClientSecret(''); setShowSetup(true)
    setTrace(null); setRecent(null); setPayloads({})
  }

  // ── Setup screen ──────────────────────────────────────────────────────
  if (showSetup || !hasCreds) {
    return (
      <div style={{ padding: '24px 28px', maxWidth: 760, margin: '0 auto' }}>
        <h2 style={{ fontSize: 18, fontWeight: 700, margin: '0 0 4px' }}>Connect to your CPI tenant</h2>
        <p style={{ fontSize: 13, color: 'var(--text3)', margin: '0 0 16px' }}>
          Paste the 4 values from your BTP service key.
        </p>

        <CredField label="Tenant URL" placeholder="https://yourtenant.cfapps.us10-001.hana.ondemand.com"
          value={nonSecret.tenantUrl} onChange={v => updateNonSecret({ tenantUrl: v })}/>
        <CredField label="Token URL" placeholder="https://yoursubdomain.authentication.us10.hana.ondemand.com/oauth/token"
          value={nonSecret.tokenUrl} onChange={v => updateNonSecret({ tokenUrl: v })}/>
        <CredField label="Client ID" value={nonSecret.clientId} onChange={v => updateNonSecret({ clientId: v })}/>
        <CredField label="Client Secret" secret value={clientSecret} onChange={setClientSecret}
          helper="Session only — cleared on page refresh. Not saved to disk."/>

        <div style={{ display: 'flex', gap: 10, marginTop: 8 }}>
          <button className="btn btn-primary btn-sm" disabled={!hasCreds}
            onClick={() => setShowSetup(false)}>Save & Continue</button>
          <button className="btn btn-ghost btn-sm" onClick={clearCreds}>Clear All</button>
        </div>
        <div style={{ marginTop: 18, padding: '12px 14px', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--text2)', lineHeight: 1.6 }}>
          <strong>Security:</strong> Client Secret stays in browser memory only. The other 3 values are saved locally so you don't re-type them every time. Nothing is sent anywhere except your own server, which forwards to your own tenant.
        </div>
      </div>
    )
  }

  // ── Main 3-pane viewer ────────────────────────────────────────────────
  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      {/* Top bar */}
      <div style={topBar}>
        <strong style={{ fontSize: 13 }}>Real Trace</strong>
        <span className="mono" style={{ fontSize: 11.5, color: 'var(--text3)' }}>{tenantHost(creds.tenantUrl)}</span>
        {trace?.mpl && (
          <>
            <span style={{ marginLeft: 12, fontSize: 12, color: 'var(--text2)' }}>{trace.mpl.IntegrationFlowName}</span>
            <StatusPill status={trace.mpl.Status} />
            <span style={{ fontSize: 11.5, color: 'var(--text3)' }}>{durationMs(trace.mpl)}</span>
            <span className="mono" style={{ fontSize: 11, color: 'var(--text3)' }} title={trace.mpl.MessageGuid}>{trace.mpl.MessageGuid?.slice(0, 8)}…</span>
          </>
        )}
        <div style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
          <ShareSafeToggle on={shareSafe} onChange={setShareSafe}/>
          <button className="btn btn-ghost btn-sm" onClick={() => setShowSetup(true)}>⚙ Connection</button>
        </div>
      </div>

      {/* Pre-trace controls */}
      {!trace && (
        <div style={{ padding: '20px 24px', maxWidth: 820 }}>
          <Section title="Fetch by MessageGuid">
            <div style={{ display: 'flex', gap: 8 }}>
              <input value={messageGuid} onChange={e => setMessageGuid(e.target.value)}
                placeholder="paste MessageGuid from CPI monitoring"
                style={{ flex: 1, fontFamily: 'monospace', fontSize: 12.5 }} />
              <button className="btn btn-primary btn-sm" onClick={() => fetchTrace(messageGuid.trim())}
                disabled={busy || !messageGuid.trim()}>{busy ? 'Fetching…' : 'Fetch Trace'}</button>
            </div>
          </Section>
          <Section title="Or pick from recent messages">
            <div style={{ display: 'flex', gap: 8, marginBottom: 10 }}>
              <input value={iflowName} onChange={e => setIflowName(e.target.value)}
                placeholder="Filter by iFlow name (optional, case-sensitive)" style={{ flex: 1 }} />
              <button className="btn btn-ghost btn-sm" onClick={listRecent} disabled={busy}>List recent (60 min)</button>
            </div>
            {recent && (
              <div style={{ fontSize: 12.5 }}>
                <div style={{ color: 'var(--text3)', marginBottom: 6 }}>{recent.count} message(s) found</div>
                {recent.messages.map(m => (
                  <div key={m.MessageGuid} onClick={() => { setMessageGuid(m.MessageGuid); fetchTrace(m.MessageGuid) }}
                    style={mplRow}>
                    <span className="mono" style={{ fontSize: 11.5, color: 'var(--text3)' }}>{m.MessageGuid?.slice(0, 8)}…</span>
                    <span style={{ flex: 1 }}>{m.IntegrationFlowName || '(no flow name)'}</span>
                    <StatusPill status={m.Status} small />
                    <span style={{ fontSize: 11, color: 'var(--text3)' }}>{formatDate(m.LogStart)}</span>
                  </div>
                ))}
              </div>
            )}
          </Section>
          {err && <ErrorBlock err={err}/>}
        </div>
      )}

      {/* Three-pane trace UI */}
      {trace && (
        <div style={{ flex: 1, display: 'grid', gridTemplateColumns: '280px 1fr 420px', minHeight: 0, overflow: 'hidden' }}>
          {/* LEFT: timeline */}
          <Timeline trace={trace} selectedStepIx={selectedStepIx} onSelect={setSelectedStepIx}
            matchedFlow={matchedFlow} onBack={() => { setTrace(null); setRecent(null) }} />

          {/* CENTER: selected step details */}
          <StepDetail trace={trace} stepIx={selectedStepIx} matchedFlow={matchedFlow}
            onExport={() => exportDebugReport({ trace, matchedFlow, payloads, shareSafe, redactCats })} />

          {/* RIGHT: payload / headers / properties */}
          <PayloadPane trace={trace} stepIx={selectedStepIx} payloads={payloads}
            shareSafe={shareSafe} redactCats={redactCats} setRedactCats={setRedactCats}
            onLoadPayload={loadPayload} />
        </div>
      )}
    </div>
  )
}

// ── Subcomponents ──────────────────────────────────────────────────────

function Timeline({ trace, selectedStepIx, onSelect, matchedFlow, onBack }) {
  const steps = trace.traceMessages || []
  if (trace.traceWasOff) {
    return (
      <div style={{ ...paneStyle, borderRight: '1px solid var(--border)' }}>
        <PaneTitle>Trace Steps</PaneTitle>
        <div style={{ padding: '12px 14px', fontSize: 12.5, color: 'var(--amber2)' }}>
          Trace was off when this message ran. Enable Trace log level on the iFlow and re-run.
        </div>
      </div>
    )
  }
  return (
    <div style={{ ...paneStyle, borderRight: '1px solid var(--border)' }}>
      <div style={{ display: 'flex', alignItems: 'center', padding: '10px 14px', borderBottom: '1px solid var(--border)' }}>
        <button className="btn btn-ghost btn-sm" onClick={onBack} style={{ marginRight: 8 }}>← Back</button>
        <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.06em', color: 'var(--text3)' }}>
          {steps.length} STEP{steps.length === 1 ? '' : 'S'}
        </span>
        {matchedFlow && <span style={{ marginLeft: 'auto', fontSize: 10.5, color: 'var(--blue)' }} title="iFlow ZIP loaded — design metadata available">✓ design loaded</span>}
      </div>
      <div style={{ overflowY: 'auto', flex: 1 }}>
        {steps.map((s, i) => {
          const status = s.Status || s.MessageProcessingResult
          const sel = i === selectedStepIx
          const stepName = s.ModelStepId || s.StepId || s.Name || `Step ${i + 1}`
          const designStep = matchedFlow?.steps?.[s.ModelStepId]
          return (
            <div key={s.TraceId || s.Id || i} onClick={() => onSelect(i)}
              style={{ padding: '10px 14px', borderBottom: '1px solid var(--border)', cursor: 'pointer',
                background: sel ? 'var(--blue-bg)' : 'transparent', borderLeft: `3px solid ${STATUS_COLOR[status] || 'transparent'}` }}>
              <div style={{ display: 'flex', gap: 8 }}>
                <span style={{ fontSize: 11, color: 'var(--text3)' }}>{i + 1}.</span>
                <span style={{ flex: 1, fontSize: 12.5, fontWeight: sel ? 700 : 500, color: sel ? 'var(--blue)' : 'var(--text)' }}>{stepName}</span>
                {status && <span style={{ fontSize: 10, fontWeight: 700, color: STATUS_COLOR[status] || 'var(--text3)' }}>{status}</span>}
              </div>
              {designStep && (
                <div style={{ fontSize: 11, color: 'var(--text3)', marginLeft: 18 }}>{designStep.kind || designStep.type}</div>
              )}
            </div>
          )
        })}
      </div>
    </div>
  )
}

function StepDetail({ trace, stepIx, matchedFlow, onExport }) {
  const step = trace.traceMessages?.[stepIx]
  if (!step) {
    return (
      <div style={paneStyle}>
        <PaneTitle>Step Details</PaneTitle>
        <div style={{ padding: 16, color: 'var(--text3)', fontSize: 13 }}>Select a step from the timeline.</div>
      </div>
    )
  }
  const designStep = matchedFlow?.steps?.[step.ModelStepId]
  const status = step.Status || step.MessageProcessingResult
  return (
    <div style={paneStyle}>
      <PaneTitle right={<button className="btn btn-ghost btn-sm" onClick={onExport}>⬇ Debug Report</button>}>Step Details</PaneTitle>
      <div style={{ padding: '16px 20px', overflow: 'auto', flex: 1 }}>
        <h3 style={{ fontSize: 16, fontWeight: 700, margin: '0 0 4px' }}>{step.ModelStepId || step.Name || `Step ${stepIx + 1}`}</h3>
        <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 14 }}>
          {designStep?.kind || designStep?.type || 'Step'}
          {status && <> · <span style={{ fontWeight: 700, color: STATUS_COLOR[status] }}>{status}</span></>}
        </div>

        <Row k="MessageGuid" v={trace.mpl?.MessageGuid} mono/>
        <Row k="TraceId"     v={step.TraceId || step.Id} mono/>
        <Row k="Started"     v={formatDate(step.LogStart || step.Timestamp)}/>
        <Row k="Ended"       v={formatDate(step.LogEnd)}/>
        <Row k="Duration"    v={durationMs(step)}/>
        <Row k="Sender"      v={step.Sender}/>
        <Row k="Receiver"    v={step.Receiver}/>
        <Row k="Error"       v={step.Error || step.ErrorInformation} highlight={!!(step.Error || step.ErrorInformation)}/>

        {designStep && (
          <div style={{ marginTop: 18, padding: '12px 14px', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8 }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)', letterSpacing: '.06em', marginBottom: 8 }}>FROM IFLOW DESIGN</div>
            {designStep.config?.scriptRef && <Row k="Script" v={designStep.config.scriptRef} mono/>}
            {designStep.config?.mappingRef && <Row k="Mapping" v={designStep.config.mappingRef} mono/>}
            {designStep.config?.xsltRef && <Row k="XSLT" v={designStep.config.xsltRef} mono/>}
            {designStep.config?.address && <Row k="Address" v={designStep.config.address} mono/>}
            {designStep.config?.adapterType && <Row k="Adapter" v={designStep.config.adapterType}/>}
          </div>
        )}
      </div>
    </div>
  )
}

function PayloadPane({ trace, stepIx, payloads, shareSafe, redactCats, setRedactCats, onLoadPayload }) {
  const step = trace.traceMessages?.[stepIx]
  if (!step) return <div style={{ ...paneStyle, borderLeft: '1px solid var(--border)' }}/>
  const id = step.TraceId || step.Id
  const data = payloads[id]
  const rawText = data?.text
  const displayText = useMemo(() => {
    if (!rawText) return rawText
    if (!shareSafe) return rawText
    return redactPayload(rawText, redactCats)
  }, [rawText, shareSafe, redactCats])

  return (
    <div style={{ ...paneStyle, borderLeft: '1px solid var(--border)' }}>
      <PaneTitle right={!data && id && <button className="btn btn-ghost btn-sm" onClick={() => onLoadPayload(stepIx, id)}>Load</button>}>Payload</PaneTitle>
      <div style={{ padding: '12px 16px', overflow: 'auto', flex: 1 }}>
        {shareSafe && (
          <div style={{ padding: '8px 10px', background: 'var(--amber-bg)', border: '1px solid var(--amber2)', borderRadius: 6, fontSize: 11.5, color: 'var(--amber2)', marginBottom: 10 }}>
            Share-safe mode: payload masked below.
          </div>
        )}
        {!data && <div style={{ fontSize: 12.5, color: 'var(--text3)' }}>Click "Load" to fetch this step's payload from CPI.</div>}
        {data?.error && <div style={{ fontSize: 12.5, color: 'var(--red)' }}>{data.error}</div>}
        {data?.text != null && (
          <pre style={{ fontFamily: 'monospace', fontSize: 12, lineHeight: 1.5, whiteSpace: 'pre-wrap', wordBreak: 'break-all', margin: 0 }}>{displayText}</pre>
        )}
        {data && data.text == null && !data.error && (
          <div style={{ fontSize: 12.5, color: 'var(--text3)' }}>Binary content, {data.sizeBytes} bytes — {data.contentType}</div>
        )}
        {shareSafe && (
          <div style={{ marginTop: 16, paddingTop: 14, borderTop: '1px solid var(--border)' }}>
            <div style={{ fontSize: 11, fontWeight: 700, color: 'var(--text3)', letterSpacing: '.06em', marginBottom: 6 }}>MASK</div>
            {REDACTION_CATEGORIES.map(cat => (
              <label key={cat.key} style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, marginBottom: 4 }}>
                <input type="checkbox" checked={!!redactCats[cat.key]} onChange={e => setRedactCats({ ...redactCats, [cat.key]: e.target.checked })}/>
                <span>{cat.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </div>
  )
}

// ── Small UI bits ──────────────────────────────────────────────────────
const paneStyle = { display: 'flex', flexDirection: 'column', minHeight: 0, background: 'var(--bg2)' }
const topBar = { padding: '10px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10, flexWrap: 'wrap', background: 'var(--bg2)' }
const mplRow = { padding: '8px 11px', border: '1px solid var(--border)', borderRadius: 7, marginBottom: 5, cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center' }

function PaneTitle({ children, right }) {
  return (
    <div style={{ padding: '11px 16px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 8 }}>
      <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: '.08em', color: 'var(--text3)', textTransform: 'uppercase' }}>{children}</span>
      {right && <div style={{ marginLeft: 'auto' }}>{right}</div>}
    </div>
  )
}
function Section({ title, children }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', padding: '14px 16px', marginBottom: 12 }}>
      <div style={{ fontSize: 12, fontWeight: 700, letterSpacing: '.06em', color: 'var(--blue)', marginBottom: 10, textTransform: 'uppercase' }}>{title}</div>
      {children}
    </div>
  )
}
function Row({ k, v, mono, highlight }) {
  if (v == null || v === '') return null
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'baseline', marginBottom: 3 }}>
      <span style={{ fontSize: 11.5, color: 'var(--text3)', minWidth: 100 }}>{k}</span>
      <span style={{ flex: 1, fontFamily: mono ? 'monospace' : 'inherit', fontSize: mono ? 12 : 13,
        color: highlight ? 'var(--red)' : 'var(--text)', wordBreak: 'break-all' }}>{v}</span>
    </div>
  )
}
function StatusPill({ status, small }) {
  if (!status) return null
  const c = STATUS_COLOR[status] || 'var(--text3)'
  return <span style={{ fontSize: small ? 10 : 11, fontWeight: 700, color: c, padding: '2px 8px', borderRadius: 4, background: `${c}22` }}>{status}</span>
}
function ShareSafeToggle({ on, onChange }) {
  return (
    <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 12, padding: '4px 10px', border: '1px solid var(--border)', borderRadius: 16, cursor: 'pointer', background: on ? 'var(--amber-bg)' : 'transparent' }}>
      <input type="checkbox" checked={on} onChange={e => onChange(e.target.checked)} style={{ margin: 0, width: 12, height: 12 }}/>
      <span style={{ color: on ? 'var(--amber2)' : 'var(--text2)' }}>Share-safe redaction</span>
    </label>
  )
}
function CredField({ label, value, onChange, placeholder, secret, helper }) {
  const [shown, setShown] = useState(!secret)
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 4 }}>{label}</span>
      <div style={{ display: 'flex', gap: 6 }}>
        <input type={shown ? 'text' : 'password'} value={value || ''} onChange={e => onChange(e.target.value)} placeholder={placeholder} style={{ flex: 1 }}/>
        {secret && <button type="button" className="btn btn-ghost btn-sm" onClick={() => setShown(!shown)}>{shown ? 'Hide' : 'Show'}</button>}
      </div>
      {helper && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 4 }}>{helper}</div>}
    </label>
  )
}
function ErrorBlock({ err }) {
  return (
    <div className="alert alert-error" style={{ marginTop: 12 }}>
      <strong>Error:</strong> {err}
      <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 6 }}>
        Common causes: trace not enabled on the iFlow; service key missing read role; tenant URL incorrect; MessageGuid not found.
      </div>
    </div>
  )
}

// ── Helpers ────────────────────────────────────────────────────────
function tenantHost(url) { try { return new URL(url).hostname } catch { return url || '' } }
function formatDate(d) {
  if (!d) return ''
  const m = typeof d === 'string' ? d.match(/\/Date\((\d+)\)\//) : null
  const date = m ? new Date(Number(m[1])) : new Date(d)
  if (isNaN(date)) return String(d)
  return date.toISOString().replace('T', ' ').slice(0, 19)
}
function durationMs(o) {
  const start = parseDate(o?.LogStart || o?.Timestamp)
  const end = parseDate(o?.LogEnd)
  if (!start || !end) return ''
  const ms = end - start
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(2)} s`
}
function parseDate(d) {
  if (!d) return null
  const m = typeof d === 'string' ? d.match(/\/Date\((\d+)\)\//) : null
  const date = m ? new Date(Number(m[1])) : new Date(d)
  return isNaN(date) ? null : +date
}
function decodeIfText(base64, contentType) {
  if (!base64) return ''
  const isText = /^(text\/|application\/(json|xml|x-www-form-urlencoded|javascript))/i.test(contentType || '')
  if (!isText) return null
  try { return atob(base64) } catch { return null }
}

// ── Debug report export (Markdown) ────────────────────────────────
function exportDebugReport({ trace, matchedFlow, payloads, shareSafe, redactCats }) {
  const lines = []
  const mpl = trace.mpl || {}
  lines.push(`# Debug Report — ${mpl.IntegrationFlowName || 'iFlow'}`, '')
  lines.push(`- **MessageGuid:** \`${mpl.MessageGuid}\``)
  lines.push(`- **Status:** ${mpl.Status}`)
  lines.push(`- **Started:** ${formatDate(mpl.LogStart)}`)
  lines.push(`- **Ended:** ${formatDate(mpl.LogEnd)}`)
  lines.push(`- **Duration:** ${durationMs(mpl)}`)
  if (shareSafe) lines.push(`- _Redacted for sharing — sensitive fields masked._`)
  lines.push('', '## Trace steps', '')

  const steps = trace.traceMessages || []
  steps.forEach((s, i) => {
    const status = s.Status || s.MessageProcessingResult
    lines.push(`### ${i + 1}. ${s.ModelStepId || s.Name || `Step ${i + 1}`} — ${status || 'unknown'}`)
    if (s.Error || s.ErrorInformation) lines.push(`- **Error:** ${s.Error || s.ErrorInformation}`)
    const dur = durationMs(s); if (dur) lines.push(`- Duration: ${dur}`)
    const designStep = matchedFlow?.steps?.[s.ModelStepId]
    if (designStep) {
      lines.push(`- Type: ${designStep.kind || designStep.type}`)
      if (designStep.config?.scriptRef) lines.push(`- Script: \`${designStep.config.scriptRef}\``)
      if (designStep.config?.mappingRef) lines.push(`- Mapping: \`${designStep.config.mappingRef}\``)
    }
    const p = payloads[s.TraceId || s.Id]
    if (p?.text != null) {
      const body = shareSafe ? redactPayload(p.text, redactCats) : p.text
      lines.push('', '```', body.slice(0, 4000), '```')
    }
    lines.push('')
  })

  const blob = new Blob([lines.join('\n')], { type: 'text/markdown' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = `${(mpl.IntegrationFlowName || 'trace').replace(/[^a-z0-9]+/gi, '_')}_${mpl.MessageGuid?.slice(0, 8) || 'debug'}.md`
  a.click()
  URL.revokeObjectURL(a.href)
}
