// Documentation / Spec Builder
//
// TWO PATHS both supported:
//   A. Default Motiveminds template  — 16 predefined tokens with a curated form
//   B. Upload-your-own template      — user uploads .docx with {{TOKEN}} placeholders,
//                                       app scans it, generates form dynamically
//
// Both paths use the same server engine: template substitution via JSZip.
// The user's real client .docx is the master — logo, fonts, header, page layout
// are preserved exactly because we're modifying the real file, not rebuilding.

import { useState, useEffect, useMemo } from 'react'
import { extractAllAdapters } from '../lib/specAdapters.js'
import { resolveProcessDirect } from '../lib/specProcessDirect.js'

// ── Curated field metadata for the DEFAULT template ──────────────────────
// Order + labels + rendering hints for the 16 tokens in motiveminds_template.docx
const DEFAULT_FIELDS = [
  { section: 'Header', label: 'Interface Name', key: 'INTERFACE_NAME', placeholder: 'Accounts Replication from SCV2 to Datasphere' },
  { section: 'Version History', label: 'Version', key: 'VERSION', width: 100, placeholder: 'V1' },
  { section: 'Version History', label: 'Change Description', key: 'CHANGE_DESC', placeholder: 'New Document' },
  { section: 'Version History', label: 'Sections', key: 'SECTIONS', width: 120, placeholder: 'All' },
  { section: 'Version History', label: 'Revision Date', key: 'REV_DATE', width: 140, placeholder: 'DD-MM-YYYY' },
  { section: 'Version History', label: 'Author', key: 'AUTHOR', placeholder: 'Your name' },
  { section: 'Version History', label: 'iFlow Version', key: 'IFLOW_VERSION', width: 120, placeholder: '1.0.0' },
  { section: 'Business Context', label: 'Business Context', key: 'BUSINESS_CONTEXT', multiline: true,
    help: 'The variable part of: "This Interface is used to <YOUR TEXT> via Cloud integration (CI)."',
    placeholder: 'replicate Accounts from SAP SCV2 to SAP Datasphere' },
  { section: 'Business Context', label: 'GO-Live Date', key: 'GO_LIVE', placeholder: 'e.g. December 8th, 2026' },
  { section: 'Solution Design', label: 'Package Name', key: 'PACKAGE_NAME', placeholder: 'SCV2 Integrations with Datasphere' },
  { section: 'Solution Design', label: 'Flow Name', key: 'FLOW_NAME', placeholder: 'Same as Interface Name unless different' },
  { section: 'Solution Design', label: 'Sender Connectivity', key: 'CONNECTIVITY_SENDER', multiline: true,
    placeholder: 'How the sender is configured — auth, adapter, etc.' },
  { section: 'Solution Design', label: 'Receiver Connectivity', key: 'CONNECTIVITY_RECEIVER', multiline: true,
    placeholder: 'How the receiver is configured' },
  { section: 'Solution Design', label: 'Input Format', key: 'INPUT_FORMAT', width: 160, placeholder: 'JSON / XML / CSV' },
  { section: 'Solution Design', label: 'Output Format', key: 'OUTPUT_FORMAT', width: 160, placeholder: 'JSON / XML / CSV' },
  { section: 'Implementation', label: 'Implementation Step 1', key: 'IMPL_BULLET_1', multiline: true },
  { section: 'Implementation', label: 'Implementation Step 2', key: 'IMPL_BULLET_2', multiline: true },
  { section: 'Implementation', label: 'Implementation Step 3', key: 'IMPL_BULLET_3', multiline: true },
  { section: 'Implementation', label: 'Implementation Step 4', key: 'IMPL_BULLET_4', multiline: true },
  { section: 'Implementation', label: 'Exception Subprocess', key: 'EXCEPTION_TEXT', multiline: true,
    help: 'What happens on failure — mail alerts, retry logic, etc.' },
]

const TABS = [
  { id: 'spec',     label: 'Spec Document' },
  { id: 'overview', label: 'iFlow Overview' },
  { id: 'adapters', label: 'Adapter Details' },
  { id: 'pd',       label: 'ProcessDirect Flow' },
]

// ── Main page ────────────────────────────────────────────────────────────
export default function Documentation({ registry, onUpload }) {
  const flows = [...(registry?.values?.() || [])]
  const [selId, setSelId] = useState(flows[0]?.id || '')
  const flow = registry?.get?.(selId) || flows[0]
  const [tab, setTab] = useState('spec')

  const adapters = useMemo(() => flow ? extractAllAdapters(flow) : { all: [], senders: [], receivers: [], other: [] }, [flow])
  const pd       = useMemo(() => flow ? resolveProcessDirect(flow, flows) : { calls: [], inbound: [] }, [flow, flows])

  return (
    <div style={{ flex: 1, display: 'flex', flexDirection: 'column', minHeight: 0 }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '14px 24px', borderBottom: '1px solid var(--border)', flexWrap: 'wrap' }}>
        <h1 style={{ fontSize: 19, fontWeight: 750, margin: 0, flex: 1 }}>Documentation</h1>
        {flows.length > 0 && (
          <select value={selId} onChange={e => setSelId(e.target.value)} style={{ minWidth: 180 }}>
            {flows.map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
          </select>
        )}
        <input id="docs-zip-add" type="file" accept=".zip" multiple style={{ display: 'none' }} onChange={e => { onUpload?.(e.target.files); e.target.value = '' }} />
        <button className="btn btn-ghost btn-sm" onClick={() => document.getElementById('docs-zip-add').click()}>
          {flows.length ? '+ iFlow' : 'Upload iFlow'}
        </button>
      </div>

      <div style={{ display: 'flex', borderBottom: '1px solid var(--border)', padding: '0 16px' }}>
        {TABS.map(t => {
          const disabled = t.id !== 'spec' && !flow
          return (
            <button key={t.id} onClick={() => !disabled && setTab(t.id)} disabled={disabled} style={{
              padding: '10px 14px', border: 'none', background: 'transparent', cursor: disabled ? 'not-allowed' : 'pointer',
              fontFamily: 'inherit', fontSize: 13, fontWeight: tab === t.id ? 700 : 500,
              color: disabled ? 'var(--text3)' : tab === t.id ? 'var(--blue)' : 'var(--text2)',
              borderBottom: tab === t.id ? '2px solid var(--blue)' : '2px solid transparent', marginBottom: -1,
              opacity: disabled ? 0.5 : 1,
            }}>{t.label}</button>
          )
        })}
      </div>

      <div style={{ flex: 1, overflow: 'auto' }}>
        {tab === 'spec'     && <SpecBuilder flow={flow} adapters={adapters} />}
        {tab === 'overview' && flow && <Overview flow={flow} adapters={adapters} pd={pd} />}
        {tab === 'adapters' && flow && <Adapters adapters={adapters} />}
        {tab === 'pd'       && flow && <PdView flow={flow} pd={pd} />}
      </div>
    </div>
  )
}

// ── Spec Builder — the main event ────────────────────────────────────────
function SpecBuilder({ flow, adapters }) {
  const [mode, setMode] = useState('default')     // 'default' | 'upload'
  const [tokens, setTokens] = useState([])         // tokens from the active template
  const [values, setValues] = useState({})
  const [templateBase64, setTemplateBase64] = useState(null)
  const [templateName, setTemplateName] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState(null)

  // Auto-populate a few fields from the loaded iFlow when it's available.
  useEffect(() => {
    if (!flow) return
    setValues(v => ({
      ...v,
      INTERFACE_NAME: v.INTERFACE_NAME || flow.name || '',
      FLOW_NAME: v.FLOW_NAME || flow.name || '',
      IFLOW_VERSION: v.IFLOW_VERSION || '1.0.0',
      REV_DATE: v.REV_DATE || new Date().toISOString().slice(0, 10).split('-').reverse().join('-'),
      VERSION: v.VERSION || 'V1',
      CHANGE_DESC: v.CHANGE_DESC || 'New Document',
      SECTIONS: v.SECTIONS || 'All',
    }))
  }, [flow])

  // Load default template tokens on mount.
  useEffect(() => {
    if (mode !== 'default') return
    fetch('/api/spec-template').then(r => r.json()).then(data => {
      setTokens(data.tokens || [])
    }).catch(() => setErr('Could not load default template'))
  }, [mode])

  async function handleTemplateUpload(file) {
    if (!file) return
    setBusy(true); setErr(null)
    try {
      const buf = await file.arrayBuffer()
      const base64 = btoa(String.fromCharCode(...new Uint8Array(buf)))
      const r = await fetch('/api/spec-scan-template', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ base64 }),
      })
      const data = await r.json()
      if (!r.ok) throw new Error(data.error || 'Scan failed')
      setTokens(data.tokens || [])
      setTemplateBase64(base64)
      setTemplateName(file.name)
      if (!data.tokens?.length) {
        setErr('No {{TOKEN}} placeholders found in this template. Add tokens like {{INTERFACE_NAME}} where variable content should appear.')
      }
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  async function exportDocx() {
    setBusy(true); setErr(null)
    try {
      const body = { values, filename: values.INTERFACE_NAME || 'spec' }
      if (mode === 'upload' && templateBase64) body.templateBase64 = templateBase64
      const r = await fetch('/api/spec-docx', {
        method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
      })
      if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.error || 'Generation failed') }
      const blob = await r.blob()
      const a = document.createElement('a')
      a.href = URL.createObjectURL(blob)
      a.download = `${(values.INTERFACE_NAME || 'spec').replace(/[^a-z0-9]+/gi, '_')}.docx`
      a.click(); URL.revokeObjectURL(a.href)
    } catch (e) { setErr(e.message) }
    setBusy(false)
  }

  return (
    <div style={{ padding: '20px 24px', maxWidth: 1000 }}>
      {/* Mode picker */}
      <div style={{ display: 'flex', gap: 10, marginBottom: 18 }}>
        <ModeCard active={mode === 'default'} title="Default Template" desc="Motiveminds standard format — 16 curated fields" onClick={() => setMode('default')} />
        <ModeCard active={mode === 'upload'} title="Upload Your Own" desc="Any .docx with {{TOKEN}} placeholders — auto-generates the form" onClick={() => setMode('upload')} />
      </div>

      {/* Upload zone (only in upload mode) */}
      {mode === 'upload' && (
        <div style={{ marginBottom: 18 }}>
          <input id="tpl-upload" type="file" accept=".docx" style={{ display: 'none' }}
            onChange={e => { handleTemplateUpload(e.target.files?.[0]); e.target.value = '' }} />
          <div onClick={() => document.getElementById('tpl-upload').click()}
            style={{ border: '1.5px dashed var(--border2)', borderRadius: 10, padding: '18px 22px', textAlign: 'center', cursor: 'pointer', background: 'var(--bg2)' }}>
            {templateName ? (
              <div style={{ fontSize: 13.5, color: 'var(--text2)' }}>
                <strong>{templateName}</strong> — <span style={{ color: 'var(--blue)' }}>{tokens.length} token{tokens.length === 1 ? '' : 's'} found</span>
                <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 4 }}>Click to change template</div>
              </div>
            ) : (
              <>
                <div style={{ fontSize: 26, opacity: .4, marginBottom: 4 }}>⬆</div>
                <div style={{ fontSize: 13.5, fontWeight: 600 }}>Upload a .docx template</div>
                <div style={{ fontSize: 11.5, color: 'var(--text3)', marginTop: 4 }}>
                  Add tokens like <code style={{ background: 'var(--bg3)', padding: '1px 4px', borderRadius: 3 }}>{'{{INTERFACE_NAME}}'}</code> in your template where variable content should go
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* Form — render whatever tokens the active template has */}
      {mode === 'default'
        ? <DefaultForm values={values} setValues={setValues} adapters={adapters} />
        : templateName && tokens.length > 0
          ? <UploadedForm tokens={tokens} values={values} setValues={setValues} />
          : null}

      {/* Actions */}
      {(mode === 'default' || (templateName && tokens.length > 0)) && (
        <div style={{ marginTop: 20, display: 'flex', gap: 10, alignItems: 'center' }}>
          <button className="btn btn-primary" onClick={exportDocx} disabled={busy}>
            {busy ? 'Generating…' : '⬇ Export .docx'}
          </button>
          <div style={{ fontSize: 11.5, color: 'var(--text3)' }}>
            {mode === 'default' ? 'Motiveminds format' : `Using ${templateName}`}
          </div>
        </div>
      )}

      {err && <div className="alert alert-error" style={{ marginTop: 14 }}>{err}</div>}
    </div>
  )
}

function ModeCard({ active, title, desc, onClick }) {
  return (
    <div onClick={onClick} style={{
      flex: 1, padding: '14px 18px', border: `1.5px solid ${active ? 'var(--blue)' : 'var(--border)'}`,
      borderRadius: 10, background: active ? 'var(--blue-bg)' : 'var(--bg2)', cursor: 'pointer',
    }}>
      <div style={{ fontSize: 14, fontWeight: 700, color: active ? 'var(--blue)' : 'var(--text)', marginBottom: 3 }}>{title}</div>
      <div style={{ fontSize: 12, color: 'var(--text3)' }}>{desc}</div>
    </div>
  )
}

// ── Default form — curated with sections and helper text ────────────────
function DefaultForm({ values, setValues, adapters }) {
  const sections = [...new Set(DEFAULT_FIELDS.map(f => f.section))]
  return (
    <>
      {sections.map(section => (
        <SectionCard key={section} title={section}>
          {DEFAULT_FIELDS.filter(f => f.section === section).map(f => (
            <Field key={f.key} field={f} value={values[f.key] || ''}
              onChange={v => setValues(vs => ({ ...vs, [f.key]: v }))} />
          ))}
          {section === 'Solution Design' && adapters?.all?.length > 0 && (
            <div style={{ marginTop: 8, padding: '10px 12px', background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12, color: 'var(--text3)' }}>
              <strong style={{ color: 'var(--text2)' }}>Auto-detected from loaded iFlow:</strong><br/>
              Senders: {adapters.senders.map(a => a.type).join(', ') || '—'}<br/>
              Receivers: {adapters.receivers.map(a => a.type).join(', ') || '—'}
            </div>
          )}
        </SectionCard>
      ))}
    </>
  )
}

// ── Uploaded template form — one input per detected token ───────────────
function UploadedForm({ tokens, values, setValues }) {
  return (
    <SectionCard title={`Fields (${tokens.length})`}>
      {tokens.map(token => (
        <Field key={token} field={{ label: humanizeToken(token), key: token, multiline: token.includes('DESCRIPTION') || token.includes('TEXT') || token.includes('BULLET') }}
          value={values[token] || ''}
          onChange={v => setValues(vs => ({ ...vs, [token]: v }))} />
      ))}
    </SectionCard>
  )
}

function humanizeToken(t) {
  return t.split('_').map(w => w.charAt(0) + w.slice(1).toLowerCase()).join(' ')
}

// ── Small UI bits ────────────────────────────────────────────────────
function SectionCard({ title, children }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg2)', padding: '18px 20px', marginBottom: 14 }}>
      <h2 style={{ fontSize: 14, fontWeight: 700, margin: '0 0 12px', color: 'var(--blue)', textTransform: 'uppercase', letterSpacing: '.05em' }}>{title}</h2>
      {children}
    </div>
  )
}

function Field({ field, value, onChange }) {
  return (
    <label style={{ display: 'block', marginBottom: 12 }}>
      <span style={{ display: 'block', fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 4 }}>{field.label}</span>
      {field.multiline
        ? <textarea value={value} onChange={e => onChange(e.target.value)} rows={3} placeholder={field.placeholder} style={{ width: '100%', resize: 'vertical', fontSize: 13, fontFamily: 'inherit' }} />
        : <input value={value} onChange={e => onChange(e.target.value)} placeholder={field.placeholder} style={{ width: field.width ? `${field.width}px` : '100%', maxWidth: '100%' }} />}
      {field.help && <div style={{ fontSize: 11, color: 'var(--text3)', marginTop: 3 }}>{field.help}</div>}
    </label>
  )
}

// ── Overview / Adapters / PD tabs (kept from Layer A) ──────────────────
function Overview({ flow, adapters, pd }) {
  const steps = Object.values(flow.steps || {})
  const stat = (n, l) => (
    <div style={{ flex: 1, minWidth: 110, padding: '12px 14px', border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', textAlign: 'center' }}>
      <div style={{ fontSize: 22, fontWeight: 800 }}>{n}</div>
      <div style={{ fontSize: 11, color: 'var(--text3)' }}>{l}</div>
    </div>
  )
  return (
    <div style={{ padding: '20px 24px', maxWidth: 1000 }}>
      <h2 style={{ fontSize: 17, fontWeight: 700, margin: '0 0 4px' }}>{flow.name}</h2>
      <p style={{ fontSize: 12.5, color: 'var(--text3)', margin: '0 0 16px' }}>Auto-extracted from <span className="mono">{flow.zipName || flow.id}</span></p>
      <div style={{ display: 'flex', gap: 10, marginBottom: 16, flexWrap: 'wrap' }}>
        {stat(steps.length, 'Steps')}
        {stat(adapters.senders.length, 'Senders')}
        {stat(adapters.receivers.length, 'Receivers')}
        {stat(pd.calls.length, 'PD calls')}
        {stat(pd.inbound.length, 'PD exposed')}
      </div>
      <div style={{ padding: '12px 14px', background: 'var(--bg2)', border: '1px solid var(--border)', borderRadius: 8, fontSize: 12.5, color: 'var(--text3)' }}>
        Use the <b>Spec Document</b> tab to fill in details and export a Word document.
      </div>
    </div>
  )
}
function Adapters({ adapters }) {
  const [openId, setOpenId] = useState(adapters.all[0]?.id || null)
  const all = adapters.all
  if (!all.length) return <div style={{ padding: 40, color: 'var(--text3)', fontSize: 13 }}>No adapters found.</div>
  return (
    <div style={{ display: 'flex', minHeight: 0, height: '100%' }}>
      <div style={{ width: 280, flexShrink: 0, borderRight: '1px solid var(--border)', overflowY: 'auto', padding: '12px 8px' }}>
        {all.map(a => (
          <button key={a.id} onClick={() => setOpenId(a.id)} style={{
            width: '100%', textAlign: 'left', padding: '8px 11px', border: 'none', borderRadius: 7, marginBottom: 2,
            background: openId === a.id ? 'var(--blue-bg)' : 'transparent', cursor: 'pointer', fontFamily: 'inherit',
          }}>
            <div style={{ fontSize: 13, fontWeight: openId === a.id ? 700 : 500, color: openId === a.id ? 'var(--blue)' : 'var(--text)' }}>{a.type}</div>
            <div style={{ fontSize: 11, color: 'var(--text3)', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{a.direction} · {a.address || '(no address)'}</div>
          </button>
        ))}
      </div>
      <div style={{ flex: 1, overflowY: 'auto', padding: '20px 24px' }}>
        {openId && all.find(a => a.id === openId) && (() => {
          const adapter = all.find(a => a.id === openId)
          return (
            <>
              <h2 style={{ fontSize: 18, fontWeight: 700 }}>{adapter.type}</h2>
              <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>{adapter.direction}</div>
              <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
                <tbody>
                  {adapter.fields.map((f, i) => (
                    <tr key={f.key} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
                      <td style={{ padding: '6px 4px', color: 'var(--text2)', width: '35%', verticalAlign: 'top' }}>{f.label}</td>
                      <td className="mono" style={{ padding: '6px 4px', wordBreak: 'break-all' }}>{f.value}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )
        })()}
      </div>
    </div>
  )
}
function PdView({ flow, pd }) {
  return (
    <div style={{ padding: '20px 24px', maxWidth: 900 }}>
      <div style={{ border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', padding: '14px 16px', marginBottom: 12 }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--blue)', textTransform: 'uppercase', marginBottom: 8 }}>Exposed PD Endpoints</div>
        {pd.inbound.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text3)' }}>No ProcessDirect endpoints exposed.</div>
          : <ul style={{ margin: 0, paddingLeft: 18 }}>{pd.inbound.map((i, k) => <li key={k} className="mono" style={{ fontSize: 12.5, color: 'var(--blue)', marginBottom: 3 }}>{i.address}</li>)}</ul>}
      </div>
      <div style={{ border: '1px solid var(--border)', borderRadius: 10, background: 'var(--bg2)', padding: '14px 16px' }}>
        <div style={{ fontSize: 12, fontWeight: 700, color: 'var(--blue)', textTransform: 'uppercase', marginBottom: 8 }}>Outgoing PD Calls</div>
        {pd.calls.length === 0 ? <div style={{ fontSize: 13, color: 'var(--text3)' }}>This iFlow makes no ProcessDirect calls.</div>
          : pd.calls.map((c, k) => (
            <div key={k} style={{ padding: '8px 10px', border: '1px solid var(--border)', borderRadius: 6, marginBottom: 6, display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="mono" style={{ fontSize: 12, color: 'var(--blue)', flex: 1 }}>{c.address}</span>
              {c.resolved
                ? <span style={{ fontSize: 11, fontWeight: 600, color: 'var(--green)' }}>{c.targets.map(t => t.flowName).join(', ')}</span>
                : <span style={{ fontSize: 11, fontWeight: 700, color: 'var(--amber2)' }}>NOT IN PACKAGE</span>}
            </div>
          ))}
      </div>
    </div>
  )
}
