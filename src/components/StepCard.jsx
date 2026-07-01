import AdapterPanel from './AdapterPanel.jsx'
import React, { useState } from 'react'
import { diffExchange, cloneEx } from '../lib/simulator.js'
import { runAIStep } from '../lib/aiRunner.js'

export default function StepCard({ item, globalIdx, flowColor, onAIComplete, onPayloadEdit, apiKeyOk = true }) {
  const [open, setOpen]               = useState(false)
  const [tab, setTab]                 = useState('diff')
  const [streaming, setStreaming]     = useState(false)
  const [streamText, setStreamText]   = useState('')
  const [suggestion, setSuggestion]   = useState(null)
  const [loadingSug, setLoadingSug]   = useState(false)
  const [editingBody,  setEditingBody]  = useState(false)
  const [editedBody,   setEditedBody]   = useState('')
  const [command,      setCommand]      = useState('')
  const [applyingFix,  setApplyingFix]  = useState(false)
  const [fixApplied,   setFixApplied]   = useState(false)
  const [fixReview,    setFixReview]    = useState(null)   // AI fix waiting for approval

  // ── Groovy / script editor state ──────────────────────────────────
  const [scriptEditing, setScriptEditing] = useState(false)
  const [scriptValue, setScriptValue]     = useState(item.step.config?.preview || '')

  const { step, exchangeBefore, result, exchangeAfter } = item
  const diff   = diffExchange(exchangeBefore, exchangeAfter)
  const isAI   = ['GroovyScript', 'MessageMapping', 'XSLT'].includes(step.kind)
  const hasErr = result.status === 'error'

  const statusIcon = () => {
    if (streaming)              return <span style={{fontSize:12,color:'var(--text3)'}}>●</span>
    if (result.status==='ok')   return <span className="s-ok"  style={{fontSize:15,fontWeight:700}}>✓</span>
    if (result.status==='ai')   return <span className="s-ai"  style={{fontSize:14}}>⊛</span>
    if (result.status==='boundary')    return <span className="s-boundary" style={{fontSize:14}}>⇢</span>
    if (result.status==='mock-needed') return <span className="s-mock" style={{fontSize:14}}>⊕</span>
    return <span className="s-error" style={{fontSize:14,fontWeight:700}}>✕</span>
  }

  // Save edited script back into the step config so re-run uses it
  function saveScript() {
    item.step.config = { ...item.step.config, preview: scriptValue }
    setScriptEditing(false)
  }

  async function handleAI() {
    // Always use latest scriptValue (edited or original)
    const stepToRun = { ...step, config: { ...step.config, preview: scriptValue } }
    setOpen(true); setStreaming(true); setStreamText('')
    try {
      const { newExchange, log, error } = await runAIStep(stepToRun, exchangeBefore, chunk => setStreamText(chunk))
      onAIComplete(globalIdx, newExchange, error ? `Error: ${error}` : log, error ? 'error' : 'ok')
    } catch(e) {
      onAIComplete(globalIdx, exchangeBefore, 'AI error: ' + e.message, 'error')
    } finally { setStreaming(false) }
  }

  async function getSuggestion() {
    setLoadingSug(true); setSuggestion(null)
    try {
      const resp = await fetch('/api/simulate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system: `You are a SAP CPI Groovy expert. When given an error from a CPI simulation, provide concise actionable suggestions. Format as bullet points. Include a fixed code snippet if relevant.`,
          message: `Step: ${step.name} (${step.kind})\nError: ${result.log}\nCurrent script:\n\`\`\`groovy\n${scriptValue}\n\`\`\`\nHeaders: ${JSON.stringify(exchangeBefore.headers)}\nProperties: ${JSON.stringify(exchangeBefore.properties)}\nBody (first 400 chars): ${(exchangeBefore.body||'').slice(0,400)}\n\nWhat is the fix?`
        })
      })
      const reader = resp.body.getReader(), dec = new TextDecoder()
      let buf = '', full = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true })
        const lines = buf.split('\n'); buf = lines.pop()
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const data = line.slice(6); if (data === '[DONE]') continue
          try {
            const ev = JSON.parse(data)
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') { full += ev.delta.text; setSuggestion(full) }
          } catch {}
        }
      }
    } catch(e) { setSuggestion('Could not load suggestion: ' + e.message) }
    finally { setLoadingSug(false) }
  }

  async function applyFix() {
    setApplyingFix(true); setFixReview(null)
    const kindLabel = step.kind === 'XSLT' ? 'XSLT stylesheet' : step.kind === 'MessageMapping' ? 'mapping instructions' : 'Groovy script'
    const sysPrompt = step.kind === 'XSLT'
      ? 'You are a SAP CPI XSLT expert. Fix the provided XSLT. Return ONLY the corrected XSLT, no explanation, no markdown fences.'
      : step.kind === 'MessageMapping'
      ? 'You are a SAP CPI Message Mapping expert. Describe the corrected mapping rows in a clear table: Source | Target | Function. No markdown fences.'
      : 'You are a SAP CPI Groovy expert. Fix the provided Groovy script. Return ONLY the corrected Groovy code, no markdown fences.'
    try {
      const resp = await fetch('/api/simulate', {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          system: sysPrompt,
          message: `Step: ${step.name} (${step.kind})\nError: ${result.log}\nCurrent ${kindLabel}:\n${scriptValue}\nPayload (first 300 chars): ${(exchangeBefore.body||'').slice(0,300)}\nProperties: ${JSON.stringify(exchangeBefore.properties)}\n\nReturn only the fixed code.`
        })
      })
      const reader = resp.body.getReader(), dec = new TextDecoder()
      let buf = '', full = ''
      while (true) {
        const { done, value } = await reader.read(); if (done) break
        buf += dec.decode(value, { stream: true })
        const lines = buf.split('\n'); buf = lines.pop()
        for (const line of lines) {
          if (!line.startsWith('data: ')) continue
          const data = line.slice(6); if (data === '[DONE]') continue
          try {
            const ev = JSON.parse(data)
            if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') full += ev.delta.text
          } catch {}
        }
      }
      const cleaned = full.replace(/^```\w*\n?/,'').replace(/\n?```$/,'').trim()
      // Show review box — never auto-apply
      setFixReview(cleaned)
      setTab('script')
    } catch(e) { setSuggestion('Apply fix error: ' + e.message) }
    finally { setApplyingFix(false) }
  }

  function confirmFix() {
    if (!fixReview) return
    setScriptValue(fixReview)
    item.step.config = { ...item.step.config, preview: fixReview }
    setFixApplied(true); setFixReview(null)
  }

  async function runWithCommand() {
    if (!command.trim()) return handleAI()
    const stepToRun = { ...step, config: { ...step.config, preview: scriptValue, _command: command } }
    setOpen(true); setStreaming(true); setStreamText('')
    try {
      const { newExchange, log, error } = await runAIStep(stepToRun, exchangeBefore, chunk => setStreamText(chunk))
      onAIComplete(globalIdx, newExchange, error ? `Error: ${error}` : log, error ? 'error' : 'ok')
    } catch(e) {
      onAIComplete(globalIdx, exchangeBefore, 'AI error: ' + e.message, 'error')
    } finally { setStreaming(false) }
  }

  const allHKeys = [...new Set([...Object.keys(exchangeBefore.headers||{}), ...Object.keys(exchangeAfter.headers||{})])]
  const allPKeys = [...new Set([...Object.keys(exchangeBefore.properties||{}), ...Object.keys(exchangeAfter.properties||{})])]

  const tabs = [
    { id: 'body',   label: 'Message Body' },
    { id: 'diff',   label: 'Before / After' },
    { id: 'state',  label: 'Full State' },
    { id: 'config', label: 'Config' },
    ...(isAI ? [{ id: 'script', label: '✎ Script Editor' }] : []),
    ...(['ExternalCall','ContentEnricher'].includes(step.kind) ? [{ id: 'adapter', label: '🔌 Adapter' }] : []),
  ]

  const KIND_LABEL = {
    Sender:'HTTPS INBOUND', Receiver:'HTTP OUTBOUND', ContentModifier:'CONTENT MODIFIER',
    Router:'ROUTER', Filter:'FILTER', GroovyScript:'GROOVY SCRIPT', XSLT:'XSLT',
    MessageMapping:'MAPPING', ProcessCall:'PROCESS DIRECT', ProcessDirectReceiver:'PD RECEIVER',
    JsonToXml:'JSON TO XML', XmlToJson:'XML TO JSON', ExternalCall:'EXTERNAL CALL',
    Splitter:'SPLITTER', Gather:'GATHER', ErrorStart:'EXCEPTION SUBPROCESS',
  }
  const kindLabel = KIND_LABEL[step.kind] || step.kind.replace(/([A-Z])/g,' $1').trim().toUpperCase()

  const STATUS_BADGE = {
    ok:           <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(21,128,61,.1)',color:'#15803d',fontSize:11,fontWeight:700,letterSpacing:'.03em'}}>SUCCESS</span>,
    error:        <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(185,28,28,.1)',color:'#b91c1c',fontSize:11,fontWeight:700}}>ERROR</span>,
    ai:           <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(124,58,237,.1)',color:'#7c3aed',fontSize:11,fontWeight:700}}>AI PENDING</span>,
    boundary:     <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(29,78,216,.1)',color:'#1d4ed8',fontSize:11,fontWeight:700}}>BOUNDARY</span>,
    'mock-needed':<span style={{padding:'2px 9px',borderRadius:20,background:'rgba(180,83,9,.1)',color:'#b45309',fontSize:11,fontWeight:700}}>PENDING</span>,
    exception:    <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(185,28,28,.08)',color:'#b91c1c',fontSize:11,fontWeight:700}}>⚠ EXCEPTION</span>,
    skipped:      <span style={{padding:'2px 9px',borderRadius:20,background:'rgba(100,116,139,.1)',color:'#64748b',fontSize:11,fontWeight:700}}>SKIPPED</span>,
  }

  const mockMs = (globalIdx * 23 + 10)

  return (
    <div style={{borderBottom:'1px solid var(--border)'}}>
      {/* ── Collapsed row ─── */}
      <div onClick={() => setOpen(o => !o)} style={{
        display:'flex', alignItems:'center', gap:0, padding:'0 18px', cursor:'pointer',
        transition:'background .1s', minHeight:66,
      }}
        onMouseEnter={e=>e.currentTarget.style.background='var(--bg3)'}
        onMouseLeave={e=>e.currentTarget.style.background='transparent'}>

        {/* Left accent + step icon */}
        <div style={{display:'flex',alignItems:'center',gap:14,flex:1,minWidth:0}}>
          <div style={{
            width:36,height:36,borderRadius:8,flexShrink:0,
            background:`${flowColor}18`,border:`1.5px solid ${flowColor}40`,
            display:'flex',alignItems:'center',justifyContent:'center',color:flowColor,fontSize:15,
          }}>
            {statusIcon()}
          </div>
          <div style={{minWidth:0}}>
            <div style={{fontSize:10,fontWeight:700,color:'var(--text3)',letterSpacing:'.07em',marginBottom:2}}>
              {kindLabel}
              {item.splitIndex && <span style={{marginLeft:8,padding:'1px 7px',borderRadius:10,background:'rgba(29,78,216,.1)',color:'#1d4ed8',fontWeight:700}}>MSG {item.splitIndex}/{item.splitCount}</span>}
            </div>
            <div style={{fontSize:14,fontWeight:600,color:'var(--text)',overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap'}}>{step.name}</div>
            <div style={{fontSize:11,color:'var(--text3)',marginTop:1}}>
              {streaming ? <span style={{color:'var(--blue)'}}>Executing…</span>
                : result.log ? <span style={{overflow:'hidden',textOverflow:'ellipsis',whiteSpace:'nowrap',display:'block',maxWidth:320}}>{result.log}</span>
                : <span style={{opacity:.6}}>{mockMs}ms</span>}
            </div>
          </div>
        </div>

        {/* Right: edit button + status badge + chevron */}
        <div style={{display:'flex',alignItems:'center',gap:8,flexShrink:0}}>
          {isAI && (
            <button onClick={e=>{e.stopPropagation();setOpen(true);setTab('script');setScriptEditing(true)}}
              style={{padding:'3px 10px',fontSize:11,fontWeight:600,border:'1px solid var(--border)',borderRadius:6,background:'var(--bg3)',color:'var(--text2)',cursor:'pointer',fontFamily:'inherit',transition:'all .15s'}}
              onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--blue)';e.currentTarget.style.color='var(--blue)'}}
              onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--border)';e.currentTarget.style.color='var(--text2)'}}>
              ✎ Edit
            </button>
          )}
          {STATUS_BADGE[result.status] || STATUS_BADGE.skipped}
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="var(--text3)" strokeWidth="2" style={{transform:open?'rotate(180deg)':'none',transition:'transform .15s',flexShrink:0}}><polyline points="6 9 12 15 18 9"/></svg>
        </div>
      </div>



      {open && (
        <div style={{borderTop:'1px solid var(--border)'}}>
          {streaming ? (
            <div style={{ padding:'16px 18px' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 13, color: 'var(--text2)', marginBottom: 10 }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: 'var(--green)', display: 'inline-block', animation: 'pulse-dot 1s infinite' }} />
                Executing script…
              </div>
              <div className="stream-box">
                {streamText}
                <span style={{ display: 'inline-block', width: 2, height: 14, background: 'var(--green)', verticalAlign: 'middle', marginLeft: 1 }} />
              </div>
            </div>
          ) : (
            <div style={{ padding:'0 0 16px' }}>

              {/* ── Error banner ───────────────────────────────── */}
              {hasErr && (
                <div style={{ marginBottom: 14 }}>
                  <div className="alert alert-error" style={{ marginBottom: 10, display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between', gap: 10 }}>
                    <div><strong>✕ Error:</strong> {result.log}</div>
                    <div style={{display:'flex',gap:6,flexShrink:0}}>
                      {apiKeyOk ? <>
                        <button className="btn btn-sm" onClick={getSuggestion} disabled={loadingSug}
                          style={{ borderColor:'var(--amber2)', color:'var(--amber2)', background:'transparent', fontSize:11 }}>
                          {loadingSug ? 'Analyzing…' : '💡 Suggest Fix'}
                        </button>
                        <button className="btn btn-sm" onClick={applyFix} disabled={applyingFix}
                          style={{ borderColor:'var(--green)', color:'var(--green)', background:'transparent', fontSize:11 }}>
                          {applyingFix ? 'Fixing…' : fixApplied ? '✓ Fixed!' : '⚡ Apply Fix'}
                        </button>
                      </> : (
                        <span style={{fontSize:11,color:'var(--text3)',padding:'2px 8px',border:'1px solid var(--border)',borderRadius:4}}>AI unavailable — add ANTHROPIC_API_KEY</span>
                      )}
                    </div>
                  </div>
                  {suggestion && (
                    <div style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderLeft: '3px solid var(--amber2)', borderRadius: 6, padding: '10px 14px', fontSize: 13, color: 'var(--text2)', whiteSpace: 'pre-wrap', lineHeight: 1.7, marginBottom: 10 }}>
                      <strong style={{ color: 'var(--amber2)', fontSize: 11, letterSpacing: '.06em' }}>💡 SUGGESTIONS</strong>
                      <div style={{ marginTop: 6 }}>{suggestion}</div>
                    </div>
                  )}
                </div>
              )}

              {/* ── Fix review box ─────────────────────────────── */}
              {fixReview && (
                <div style={{ marginBottom:14, border:'1px solid var(--green)', borderRadius:8, overflow:'hidden' }}>
                  <div style={{ padding:'8px 12px', background:'rgba(63,185,80,.08)', display:'flex', alignItems:'center', justifyContent:'space-between' }}>
                    <span style={{ fontSize:13, fontWeight:600, color:'var(--green)' }}>AI-generated fix — review before applying</span>
                    <div style={{ display:'flex', gap:6 }}>
                      <button className="btn btn-success btn-sm" onClick={confirmFix} style={{fontSize:12}}>Apply Fix</button>
                      <button className="btn btn-ghost btn-sm" onClick={()=>navigator.clipboard.writeText(fixReview)} style={{fontSize:12}}>Copy</button>
                      <button className="btn btn-ghost btn-sm" onClick={()=>setFixReview(null)} style={{fontSize:12}}>Discard</button>
                    </div>
                  </div>
                  <pre style={{ margin:0, padding:'10px 14px', fontSize:12, fontFamily:'JetBrains Mono,monospace', color:'var(--text)', background:'var(--bg)', lineHeight:1.6, overflowX:'auto', maxHeight:200 }}>{fixReview}</pre>
                </div>
              )}

              {/* ── Tab bar ─── image-1 style underline tabs ─── */}
              <div style={{ display:'flex', gap:0, borderBottom:'1px solid var(--border)', marginBottom:0 }}>
                {tabs.map(t => {
                  const hdrCount = allHKeys.length
                  const propCount = allPKeys.length
                  const label = t.id==='diff' ? `Before / After (${hdrCount+propCount})` : t.label
                  const active = tab === t.id
                  return (
                    <button key={t.id} onClick={() => { setTab(t.id); if (t.id === 'script') setScriptEditing(false) }}
                      style={{
                        padding:'10px 16px', border:'none', background:'transparent',
                        fontSize:13, fontWeight: active ? 600 : 500,
                        color: active ? 'var(--blue)' : 'var(--text3)',
                        cursor:'pointer', fontFamily:'inherit',
                        borderBottom: active ? '2px solid var(--blue)' : '2px solid transparent',
                        marginBottom:-1, transition:'color .12s',
                      }}
                      onMouseEnter={e=>{ if(!active) e.currentTarget.style.color='var(--text)' }}
                      onMouseLeave={e=>{ if(!active) e.currentTarget.style.color='var(--text3)' }}>
                      {label}
                    </button>
                  )
                })}
              </div>

              {/* ── Content-type / size bar (body tab) ─── */}
              {tab === 'body' && (
                <div style={{ display:'flex', alignItems:'center', gap:8, padding:'8px 16px', borderBottom:'1px solid var(--border)', fontSize:12, color:'var(--text3)' }}>
                  <span>Content-Type: <strong style={{color:'var(--text)'}}>{(() => { try { JSON.parse(exchangeAfter.body||''); return 'application/json' } catch{ return 'application/xml' } })()}</strong></span>
                  <span style={{opacity:.4}}>|</span>
                  <span>Size: <strong style={{color:'var(--text)'}}>{((exchangeAfter.body||'').length/1024).toFixed(1)} KB</strong></span>
                </div>
              )}

              {/* ── Tab content wrapper ─── */}
              <div style={{ padding:'16px 18px' }}>

              {/* ── Diff tab ───────────────────────────────────── */}
              {tab === 'diff' && (
                <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16 }}>
                  <DiffSide label="Before" hKeys={allHKeys} pKeys={allPKeys} ex={exchangeBefore} diff={diff} side="before" />
                  <DiffSide label="After"  hKeys={allHKeys} pKeys={allPKeys} ex={exchangeAfter}  diff={diff} side="after" />
                </div>
              )}

              {/* ── State tab ──────────────────────────────────── */}
              {tab === 'state' && (
                <table className="diff-table">
                  <tbody>
                    {allHKeys.map(k => <tr key={`h-${k}`} className={diff.headers[k] ? (diff.headers[k].added ? 'added' : 'changed') : ''}><td style={{ color: 'var(--text3)' }}>header.{k}</td><td>{exchangeAfter.headers?.[k] ?? ''}</td></tr>)}
                    {allPKeys.map(k => <tr key={`p-${k}`} className={diff.properties[k] ? (diff.properties[k].added ? 'added' : 'changed') : ''}><td style={{ color: 'var(--text3)' }}>prop.{k}</td><td>{exchangeAfter.properties?.[k] ?? ''}</td></tr>)}
                    {!allHKeys.length && !allPKeys.length && <tr><td colSpan={2} style={{ color: 'var(--text3)' }}>No state changes</td></tr>}
                  </tbody>
                </table>
              )}

              {/* ── Body tab ───────────────────────────────────── */}
              {tab === 'body' && (
                <div>
                  <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 16, marginBottom: 10 }}>
                    <div>
                      <p style={{ fontSize: 12, fontWeight: 600, color: 'var(--text2)', marginBottom: 8 }}>Before</p>
                      <div className="code-area">{exchangeBefore.body || '(empty)'}</div>
                    </div>
                    <div>
                      <p style={{ fontSize: 12, fontWeight: 600, color: diff.bodyChanged ? 'var(--green)' : 'var(--text2)', marginBottom: 8 }}>
                        After {diff.bodyChanged && <span style={{ fontWeight: 400, color: 'var(--green)' }}>— modified ✓</span>}
                      </p>
                      {editingBody ? (
                        <div>
                          <textarea className="textarea-dark" value={editedBody} onChange={e => setEditedBody(e.target.value)} rows={6} style={{ fontSize: 12 }} />
                          <div style={{ display: 'flex', gap: 6, marginTop: 6 }}>
                            <button className="btn btn-success btn-sm" onClick={() => { onPayloadEdit && onPayloadEdit(globalIdx, editedBody); setEditingBody(false) }}>Apply</button>
                            <button className="btn btn-ghost btn-sm" onClick={() => setEditingBody(false)}>Cancel</button>
                          </div>
                        </div>
                      ) : (
                        <div style={{ position: 'relative' }}>
                          <div className="code-area" style={diff.bodyChanged ? { borderColor: 'rgba(63,185,80,.4)' } : {}}>{exchangeAfter.body || '(empty)'}</div>
                          <button className="btn btn-ghost btn-sm" onClick={() => { setEditedBody(exchangeAfter.body || ''); setEditingBody(true) }}
                            style={{ position: 'absolute', top: 6, right: 6, fontSize: 11 }}>✎ Edit</button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* ── Config tab ─────────────────────────────────── */}
              {tab === 'config' && (
                <div>
                  <table className="config-table">
                    <thead><tr><th>Property</th><th>Value</th></tr></thead>
                    <tbody>
                      {Object.entries(step.config || {}).filter(([k, v]) => v && k !== 'preview' && k !== 'xsltContent').map(([k, v]) => (
                        <tr key={k}><td style={{ fontWeight: 600, color: 'var(--text2)' }}>{k}</td><td className="mono">{typeof v === 'object' ? JSON.stringify(v) : String(v)}</td></tr>
                      ))}
                      {(step.config?.headers || []).map((h, i) => <tr key={`h${i}`}><td style={{ color: 'var(--text3)' }}>header.{h.name}</td><td className="mono">{h.xpath || h.value}</td></tr>)}
                      {(step.config?.properties || []).map((p, i) => <tr key={`p${i}`}><td style={{ color: 'var(--text3)' }}>property.{p.name}</td><td className="mono">{p.xpath || p.value}</td></tr>)}
                    </tbody>
                  </table>
                </div>
              )}

              {/* ── Script Editor tab ──────────────────────────── */}
              {tab === 'script' && isAI && (
                <ScriptEditor
                  step={step}
                  scriptValue={scriptValue}
                  setScriptValue={setScriptValue}
                  scriptEditing={scriptEditing}
                  setScriptEditing={setScriptEditing}
                  saveScript={saveScript}
                  handleAI={handleAI}
                  hasErr={hasErr}
                  result={result}
                />
              )}

              {/* ── Adapter tab ───────────────────────────────── */}
              {tab === 'adapter' && (
                <AdapterPanel
                  step={step}
                  onSaveMock={(mockValue) => {
                    // Persist so future runs auto-apply this mock
                    try {
                      const mocks = JSON.parse(localStorage.getItem('tf_mocks') || '{}')
                      if (mockValue) mocks[step.id] = mockValue
                      else delete mocks[step.id]
                      localStorage.setItem('tf_mocks', JSON.stringify(mocks))
                    } catch {}
                    // Apply now and re-run downstream deterministic steps
                    if (mockValue && onAIComplete) {
                      const newEx = { ...cloneEx(exchangeBefore), body: mockValue }
                      onAIComplete(globalIdx, newEx, `${step.config?.adapterType || 'HTTP'} call mocked — response applied`, 'ok')
                    }
                  }}
                  onRunWithMock={null}
                />
              )}

              {/* ── mock-needed banner ────────────────────────── */}
              {result.status === 'mock-needed' && tab !== 'adapter' && (
                <div style={{ marginTop: 14, padding: '10px 14px', background: 'rgba(251,146,60,.08)', border: '1px solid rgba(251,146,60,.25)', borderLeft: '3px solid #fb923c', borderRadius: 6, fontSize: 13, color: 'var(--text2)' }}>
                  <strong style={{ color: '#fb923c' }}>⊕ External API call</strong> — This step calls an external system at runtime.
                  {' '}<button onClick={() => setTab('adapter')} style={{ background: 'none', border: 'none', color: 'var(--blue)', cursor: 'pointer', fontSize: 13, padding: 0 }}>
                    Open Adapter tab
                  </button>{' '}to see the endpoint details and provide a mock response.
                </div>
              )}

              {/* ── Command input for AI ──────────────────────── */}
              {isAI && (
                <div style={{ marginTop:14, background:'var(--bg)', border:'1px solid var(--border)', borderRadius:8, padding:'10px 12px' }}>
                  <div style={{ fontSize:12, fontWeight:600, color:'var(--text2)', marginBottom:6 }}>AI Command <span style={{fontWeight:400,color:'var(--text3)'}}>(optional — describe what you want)</span></div>
                  <div style={{ display:'flex', gap:8 }}>
                    <input value={command} onChange={e=>setCommand(e.target.value)}
                      placeholder="e.g. Extract only title and rating fields, ignore the rest"
                      onKeyDown={e=>e.key==='Enter'&&runWithCommand()}
                      style={{ flex:1, padding:'7px 10px', fontSize:13, border:'1px solid var(--border)', borderRadius:6, background:'var(--bg)', color:'var(--text)', fontFamily:'inherit' }}/>
                    <button className="btn btn-primary btn-sm" onClick={runWithCommand} disabled={streaming} style={{fontSize:12}}>
                      {streaming ? 'Running…' : 'Run AI'}
                    </button>
                  </div>
                  <div style={{ display:'flex', gap:6, marginTop:6, flexWrap:'wrap' }}>
                    {['Extract key fields only','Add error handling','Convert output to JSON','Log all properties'].map(cmd=>(
                      <button key={cmd} onClick={()=>setCommand(cmd)}
                        style={{ fontSize:11, padding:'2px 8px', borderRadius:4, border:'1px solid var(--border)', background:'var(--bg3)', cursor:'pointer', color:'var(--text2)', fontFamily:'inherit' }}>
                        {cmd}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* ── AI run button when not on script tab ───────── */}
              {isAI && result.status === 'ai' && tab !== 'script' && (
                <div style={{ marginTop: 14 }}>
                  <div className="ai-note" style={{ marginBottom: 12 }}>
                    <strong>⊛ AI execution required</strong> — Claude will simulate this {step.kind} against the current message state.
                    {isAI && <span style={{ marginLeft: 6, fontSize: 12, color: 'var(--text3)' }}>You can also <button onClick={() => setTab('script')} style={{ background: 'none', border: 'none', color: 'var(--blue)', cursor: 'pointer', fontSize: 12, padding: 0 }}>edit the script</button> before running.</span>}
                  </div>
                  <button className="btn btn-primary" onClick={handleAI}>▶ Simulate with Claude AI</button>
                </div>
              )}

              {/* Re-run button when already ran (ok/error) and on non-script tab */}
              {isAI && (result.status === 'ok' || result.status === 'error') && tab !== 'script' && (
                <div style={{ marginTop: 14 }}>
                  <button className="btn btn-ghost btn-sm" onClick={() => { setTab('script') }}
                    style={{ fontSize: 12, color: 'var(--text2)' }}>
                    ✎ Edit & re-run script
                  </button>
                </div>
              )}

              </div>{/* end tab content wrapper */}

            {/* ── Exchange Properties table (image-1 style) ─── */}
            {(allHKeys.length > 0 || allPKeys.length > 0) && tab !== 'script' && (
              <div style={{ borderTop:'1px solid var(--border)', padding:'0 18px 16px' }}>
                <div style={{ display:'flex', alignItems:'center', justifyContent:'space-between', padding:'12px 0 8px' }}>
                  <span style={{ fontSize:11, fontWeight:700, letterSpacing:'.07em', color:'var(--text3)' }}>EXCHANGE PROPERTIES</span>
                  <span style={{ fontSize:11, color:'var(--blue)', cursor:'pointer' }}>+ Add Property</span>
                </div>
                <table style={{ width:'100%', borderCollapse:'collapse', fontSize:13 }}>
                  <thead>
                    <tr style={{ background:'var(--bg3)' }}>
                      <th style={{ padding:'7px 12px', textAlign:'left', borderBottom:'1px solid var(--border)', fontSize:11, fontWeight:700, color:'var(--text3)', letterSpacing:'.04em' }}>KEY</th>
                      <th style={{ padding:'7px 12px', textAlign:'left', borderBottom:'1px solid var(--border)', fontSize:11, fontWeight:700, color:'var(--text3)' }}>VALUE</th>
                      <th style={{ padding:'7px 12px', textAlign:'left', borderBottom:'1px solid var(--border)', fontSize:11, fontWeight:700, color:'var(--text3)' }}>SCOPE</th>
                    </tr>
                  </thead>
                  <tbody>
                    {allHKeys.map(k => (
                      <tr key={`h-${k}`} style={{ borderBottom:'1px solid var(--border)' }}>
                        <td style={{ padding:'7px 12px', color:'var(--blue)', fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{k}</td>
                        <td style={{ padding:'7px 12px', color:'var(--text)', fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{exchangeAfter.headers?.[k] ?? <span style={{color:'var(--text3)'}}>—</span>}</td>
                        <td style={{ padding:'7px 12px', color:'var(--text3)', fontSize:12 }}>Header</td>
                      </tr>
                    ))}
                    {allPKeys.map(k => (
                      <tr key={`p-${k}`} style={{ borderBottom:'1px solid var(--border)' }}>
                        <td style={{ padding:'7px 12px', color:'var(--blue)', fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{k}</td>
                        <td style={{ padding:'7px 12px', color:'var(--text)', fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{exchangeAfter.properties?.[k] ?? <span style={{color:'var(--text3)'}}>—</span>}</td>
                        <td style={{ padding:'7px 12px', color:'var(--text3)', fontSize:12 }}>Property</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          )}
        </div>
      )}
    </div>
  )
}

// ── Script Editor component ────────────────────────────────────────────────
function ScriptEditor({ step, scriptValue, setScriptValue, scriptEditing, setScriptEditing, saveScript, handleAI, hasErr, result }) {
  const [showHints, setShowHints] = useState(false)

  const COMMON_FIXES = [
    {
      label: 'Fix XML prolog error',
      desc: '"Content is not allowed in prolog" — trim whitespace + BOM',
      snippet: `def cleanBody = body.trim().replaceAll('^\\uFEFF', '')
def xml = new XmlSlurper().parseText(cleanBody)`
    },
    {
      label: 'Null-safe property read',
      desc: 'Avoid NullPointerException on missing properties',
      snippet: `def poNumber = messageExchange.getProperty('poNumber') ?: ''
def amount = messageExchange.getProperty('totalAmount') ?: '0'`
    },
    {
      label: 'Safe XmlSlurper with error check',
      desc: 'Validates XML before parsing',
      snippet: `def body = message.getBody(String.class).trim()
if (!body.startsWith('<') && !body.startsWith('<?')) {
    throw new Exception("Body is not XML: " + body.substring(0, Math.min(50, body.length())))
}
def xml = new XmlSlurper().parseText(body)`
    },
    {
      label: 'Set header + property',
      desc: 'Standard way to set values in CPI Groovy',
      snippet: `message.setHeader('X-MyHeader', 'value')
messageExchange.setProperty('myProperty', 'value')`
    },
    {
      label: 'Read and transform body',
      desc: 'Parse XML, modify, write back',
      snippet: `def body = message.getBody(String.class).trim()
def xml = new XmlSlurper().parseText(body)
def result = "<Root><Value>" + xml.Header.PONumber + "</Value></Root>"
message.setBody(result)`
    },
  ]

  function insertSnippet(snippet) {
    setScriptValue(prev => {
      // Insert at cursor would require a ref, so just append with newline
      return prev ? prev + '\n\n// ── Snippet ──\n' + snippet : snippet
    })
    setScriptEditing(true)
  }

  return (
    <div>
      {/* Header row */}
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
        <div style={{ flex: 1 }}>
          <p style={{ fontSize: 13, fontWeight: 600, color: 'var(--text)', marginBottom: 2 }}>
            {step.kind} Script Editor
            {hasErr && <span style={{ marginLeft: 8, fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'var(--red-bg)', color: 'var(--red)', border: '1px solid rgba(248,81,73,.3)' }}>Error — edit and re-run</span>}
          </p>
          <p style={{ fontSize: 12, color: 'var(--text3)' }}>
            Edit the script then click Run to simulate with the updated version.
          </p>
        </div>
        <button className="btn btn-ghost btn-sm" onClick={() => setShowHints(h => !h)} style={{ fontSize: 12 }}>
          {showHints ? '▲ Hide snippets' : '⬡ Common fixes'}
        </button>
      </div>

      {/* Common fix snippets */}
      {showHints && (
        <div style={{ marginBottom: 12, display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
          {COMMON_FIXES.map((fix, i) => (
            <div key={i} style={{ background: 'var(--bg3)', border: '1px solid var(--border)', borderRadius: 6, padding: '8px 10px', cursor: 'pointer', transition: 'all .15s' }}
              onClick={() => insertSnippet(fix.snippet)}
              onMouseEnter={e => e.currentTarget.style.borderColor = 'var(--blue)'}
              onMouseLeave={e => e.currentTarget.style.borderColor = 'var(--border)'}
            >
              <div style={{ fontSize: 12, fontWeight: 600, color: 'var(--text)', marginBottom: 2 }}>+ {fix.label}</div>
              <div style={{ fontSize: 11, color: 'var(--text3)' }}>{fix.desc}</div>
            </div>
          ))}
        </div>
      )}

      {/* Script textarea — always editable */}
      <div style={{ position: 'relative' }}>
        <textarea
          value={scriptValue}
          onChange={e => { setScriptValue(e.target.value); setScriptEditing(true) }}
          rows={16}
          spellCheck={false}
          style={{
            width: '100%', background: 'var(--bg)', border: `1px solid ${scriptEditing ? 'var(--blue)' : 'var(--border)'}`,
            borderRadius: 6, padding: '12px 14px',
            fontFamily: 'JetBrains Mono, monospace', fontSize: 12,
            color: 'var(--text)', lineHeight: 1.7, resize: 'vertical',
            boxShadow: scriptEditing ? '0 0 0 3px rgba(88,166,255,.1)' : 'none',
            transition: 'border-color .15s, box-shadow .15s',
          }}
        />
        {/* Line count */}
        <span style={{ position: 'absolute', bottom: 8, right: 10, fontSize: 11, color: 'var(--text3)', fontFamily: 'monospace' }}>
          {scriptValue.split('\n').length} lines
        </span>
      </div>

      {/* Action row */}
      <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
        <button className="btn btn-primary" onClick={handleAI} style={{ fontSize: 13 }}>
          ▶ Run with this script
        </button>
        {scriptEditing && (
          <button className="btn btn-ghost btn-sm" onClick={() => {
            setScriptValue(step.config?.preview || '')
            setScriptEditing(false)
          }} style={{ fontSize: 12 }}>
            ↩ Reset to original
          </button>
        )}
        <span style={{ fontSize: 12, color: 'var(--text3)', marginLeft: 4 }}>
          {scriptEditing ? '● unsaved edits' : '✓ no changes'}
        </span>
      </div>
    </div>
  )
}

function DiffSide({ label, hKeys, pKeys, ex, diff, side }) {
  const isBefore = side === 'before'
  const sectionLabel = isBefore ? 'BEFORE TRANSITION' : 'AFTER TRANSITION'
  return (
    <div style={{ border:'1px solid var(--border)', borderRadius:8, overflow:'hidden' }}>
      <div style={{ padding:'8px 12px', background:'var(--bg3)', fontSize:11, fontWeight:700, color:'var(--text3)', letterSpacing:'.07em', borderBottom:'1px solid var(--border)' }}>
        {sectionLabel}
      </div>
      <table className="diff-table" style={{ margin:0 }}>
        <tbody>
          {hKeys.map(k => { const d = diff.headers[k]; const cls = d && !isBefore ? (d.added ? 'added' : 'changed') : ''; return <tr key={k} className={cls}><td style={{ color: 'var(--text3)', fontSize:12 }}>{k}</td><td style={{ fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{ex.headers?.[k] ?? <span style={{ color: 'var(--text3)' }}>—</span>}</td></tr> })}
          {pKeys.map(k => { const d = diff.properties[k]; const cls = d && !isBefore ? (d.added ? 'added' : 'changed') : ''; return <tr key={k} className={cls}><td style={{ color: 'var(--text3)', fontSize:12 }}>{k}</td><td style={{ fontFamily:'JetBrains Mono,monospace', fontSize:12 }}>{ex.properties?.[k] ?? <span style={{ color: 'var(--text3)' }}>—</span>}</td></tr> })}
          {!hKeys.length && !pKeys.length && <tr><td colSpan={2} style={{ color: 'var(--text3)', fontSize:12, padding:'12px' }}>No exchange state at this step</td></tr>}
        </tbody>
      </table>
    </div>
  )
}


// ── Message Mapping Editor ────────────────────────────────────────────────────
function MappingEditor({ step }) {
  const [rows, setRows] = React.useState(
    step.config?.mappings?.length 
      ? step.config.mappings 
      : [{ source: '', target: '', function: 'Direct' }]
  )
  const [saved, setSaved] = React.useState(false)

  function addRow() { setRows(r => [...r, { source: '', target: '', function: 'Direct' }]); setSaved(false) }
  function removeRow(i) { setRows(r => r.filter((_, j) => j !== i)); setSaved(false) }
  function update(i, field, val) { setRows(r => r.map((row, j) => j === i ? { ...row, [field]: val } : row)); setSaved(false) }
  function save() { step.config = { ...step.config, mappings: rows }; setSaved(true) }

  const FUNCTIONS = ['Direct', 'Constant', 'Concat', 'Split', 'Substring', 'Format Date', 'Uppercase', 'Lowercase', 'If-Then-Else', 'Remove Namespace']

  return (
    <div>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
        <div>
          <p style={{ fontSize: 14, fontWeight: 600, color: 'var(--text)', marginBottom: 2 }}>Message Mapping Editor</p>
          <p style={{ fontSize: 12, color: 'var(--text3)' }}>Define source → target field mappings. These are used when AI simulates this step.</p>
        </div>
        <div style={{ display: 'flex', gap: 6 }}>
          <button className="btn btn-ghost btn-sm" onClick={addRow} style={{ fontSize: 12 }}>+ Add Row</button>
          <button className="btn btn-success btn-sm" onClick={save} style={{ fontSize: 12 }}>
            {saved ? '✓ Saved' : 'Save Mapping'}
          </button>
        </div>
      </div>

      {step.config?.mappingRef && (
        <div className="alert alert-info" style={{ marginBottom: 12, fontSize: 13 }}>
          Mapping file: <strong>{step.config.mappingRef}</strong>
        </div>
      )}

      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
        <thead>
          <tr style={{ background: 'var(--bg3)' }}>
            <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text2)', fontSize: 12, fontWeight: 700 }}>Source Field</th>
            <th style={{ padding: '8px 6px', width: 24, borderBottom: '1px solid var(--border)' }}></th>
            <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text2)', fontSize: 12, fontWeight: 700 }}>Target Field</th>
            <th style={{ padding: '8px 10px', textAlign: 'left', borderBottom: '1px solid var(--border)', color: 'var(--text2)', fontSize: 12, fontWeight: 700 }}>Function</th>
            <th style={{ width: 32, borderBottom: '1px solid var(--border)' }}></th>
          </tr>
        </thead>
        <tbody>
          {rows.map((row, i) => (
            <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
              <td style={{ padding: '6px 8px' }}>
                <input type="text" value={row.source} onChange={e => update(i, 'source', e.target.value)}
                  placeholder="//Source/Field" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}/>
              </td>
              <td style={{ padding: '6px 4px', textAlign: 'center', color: 'var(--blue)', fontWeight: 700, fontSize: 16 }}>→</td>
              <td style={{ padding: '6px 8px' }}>
                <input type="text" value={row.target} onChange={e => update(i, 'target', e.target.value)}
                  placeholder="//Target/Field" style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: 12 }}/>
              </td>
              <td style={{ padding: '6px 8px' }}>
                <select value={row.function} onChange={e => update(i, 'function', e.target.value)} style={{ fontSize: 12, width: '100%' }}>
                  {FUNCTIONS.map(f => <option key={f}>{f}</option>)}
                </select>
              </td>
              <td style={{ padding: '6px 4px', textAlign: 'center' }}>
                <button onClick={() => removeRow(i)} style={{ background: 'none', border: 'none', color: 'var(--red)', cursor: 'pointer', fontSize: 16, lineHeight: 1 }}>✕</button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      {rows.length === 0 && (
        <div style={{ padding: '20px', textAlign: 'center', color: 'var(--text3)', fontSize: 13 }}>
          No mapping rows. Click "+ Add Row" to start.
        </div>
      )}
    </div>
  )
}