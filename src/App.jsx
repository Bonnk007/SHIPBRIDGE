import Checkpoint from './components/Checkpoint.jsx'
import Intelligence from './components/Intelligence.jsx'
import Documentation from './components/Documentation.jsx'
import TraceViewer from './components/TraceViewer.jsx'
import SupportMatrix, { BadgeLegend } from './components/SupportMatrix.jsx'
import Sidebar from './components/Sidebar.jsx'
import DraggableFab from './components/DraggableFab.jsx'
import LandingPage from './components/LandingPage.jsx'
import { useState, useRef, useEffect } from 'react'
import { parseZip, FLOW_COLORS } from './lib/parser.js'
import { buildChain, findEntryFlow, rerunDeterministicFrom, cloneEx } from './lib/simulator.js'
import { autoLink, applyManualLink } from './lib/linker.js'
import StepCard from './components/StepCard.jsx'
import ChainView from './components/ChainView.jsx'
import FlowGraphView from './components/FlowGraphView.jsx'
import HelpPanel from './components/HelpPanel.jsx'
import LiveTrigger from './components/LiveTrigger.jsx'
import CommandBar from './components/CommandBar.jsx'
import PayloadModal from './components/PayloadModal.jsx'
import Converter from './components/Converter.jsx'

const PAGES = [
  { id:'trace',     label:'Real Trace',  icon:'🛰' },
  { id:'trigger',   label:'Live Trigger', icon:'🚀' },
  { id:'simulator', label:'Simulator', icon:'⚡' },
  { id:'intel',     label:'Intelligence', icon:'🧠' },
  { id:'converter', label:'Converter', icon:'🔄' },
  { id:'docs',      label:'Documentation', icon:'📄' },
]

function safeClone(obj) {
  try {
    return JSON.parse(JSON.stringify(obj, (key, val) => {
      if (typeof val === 'function') return undefined
      if (val instanceof File || val instanceof Blob) return undefined
      return val
    }))
  } catch(e) {
    console.error('safeClone failed:', e)
    return obj
  }
}

export default function App() {
  const [page, setPage] = useState('trace')
  const [theme, setTheme] = useState(() => localStorage.getItem('tf_theme') || 'light')
  const [registry, setRegistry] = useState(new Map())
  const [links, setLinks] = useState([])
  const [manualLinks, setManualLinks] = useState([])
  const [payload, setPayload] = useState('')
  const [chainResult, setChainResult] = useState(null)
  const [activeTab, setActiveTab] = useState('graph')
  const [loading, setLoading] = useState(false)
  const [dropOver, setDropOver] = useState(false)
  const [showLanding, setShowLanding] = useState(true)
  const [apiKeyOk,    setApiKeyOk]    = useState(null)  // null=checking, true=ok, false=missing
  const [checkpoints,   setCheckpoints]   = useState([])
  const [cpBadge,       setCpBadge]       = useState(0)
  const [helpOpen, setHelpOpen] = useState(false)
  const [cmdOpen, setCmdOpen] = useState(false)
  const [payloadOpen, setPayloadOpen] = useState(false)
  const [errorModal, setErrorModal] = useState(null)
  const fileRef = useRef()
  const chainRef = useRef(null)

  // Apply theme to root
  useEffect(()=>{
    document.documentElement.className = theme === 'light' ? 'light' : ''
    try { localStorage.setItem('tf_theme', theme) } catch {}
  },[theme])

  // API health check
  useEffect(() => {
    fetch('/api/health').then(r => r.json()).then(d => setApiKeyOk(d.apiKeyConfigured)).catch(() => setApiKeyOk(false))
  }, [])

  // Listen for checkpoint events from server
  useEffect(() => {
    const es = new EventSource('/api/checkpoint/stream')
    es.onmessage = (e) => {
      try {
        const data = JSON.parse(e.data)
        if (data.type === 'new') {
          setCheckpoints(prev => [...prev, data.session])
          setCpBadge(n => n + 1)
          setPage('checkpoint')
          setShowLanding(false)
        } else if (data.type === 'released' || data.type === 'timeout') {
          setCheckpoints(prev => prev.map(s =>
            s.id === data.id ? { ...s, status: data.abort ? 'aborted' : 'released' } : s
          ))
        }
      } catch {}
    }
    return () => es.close()
  }, [])

  // Browser back → landing page (push only once when leaving landing)
  useEffect(() => {
    if (!showLanding) {
      try { window.history.pushState({ tf: 1 }, '') } catch {}
    }
  }, [showLanding])

  useEffect(() => {
    function onPopState() { setShowLanding(true); setPage('trace') }
    window.addEventListener('popstate', onPopState)
    return () => window.removeEventListener('popstate', onPopState)
  }, [])

  useEffect(()=>{
    function onKey(e){
      if((e.metaKey||e.ctrlKey)&&e.key==='k'){e.preventDefault();setCmdOpen(o=>!o)}
      if(e.key==='/'&&!['INPUT','TEXTAREA'].includes(e.target.tagName)){e.preventDefault();setCmdOpen(true)}
      if(e.key==='Escape'){setCmdOpen(false);setPayloadOpen(false)}
    }
    window.addEventListener('keydown',onKey)
    return()=>window.removeEventListener('keydown',onKey)
  },[])

  function handleStart(id) {
    setShowLanding(false)
    const valid = ['simulator', 'trigger', 'converter', 'intel', 'docs', 'trace']
    setPage(valid.includes(id) ? id : 'trace')
  }

  function handleCommand(action){
    if(action==='run-sim')runChain(false)
    else if(action==='clear')clearAll()
    else if(action==='open-payload')setPayloadOpen(true)
    else if(action==='goto-graph')setActiveTab('graph')
    else if(action==='goto-trace')setActiveTab('trace')
    else if(action==='goto-result')setActiveTab('result')
    else if(action==='goto-trigger')setPage('trigger')
    else if(action==='open-help')setHelpOpen(true)
  }

  function addFlows(newFlows){
    setRegistry(prev=>{
      const next=new Map(prev)
      newFlows.forEach(f=>{
        // SAP exports often share the same internal .iflw filename ("Integration Process"),
        // which produced identical ids and silently overwrote earlier flows. Dedupe.
        let id=f.id, n=2
        while(next.has(id)) id=`${f.id}-${n++}`
        f.id=id
        const names=new Set([...next.values()].map(x=>x.name))
        if(names.has(f.name)){
          const zipBase=(f.zipName||'').replace(/\.zip$/i,'')
          f.name = zipBase && zipBase.toLowerCase()!==f.name.toLowerCase() ? `${f.name} — ${zipBase}` : `${f.name} (${n-1})`
        }
        f.color=FLOW_COLORS[next.size%FLOW_COLORS.length]
        next.set(id,f)
      })
      setLinks(autoLink(next)); return next
    })
  }

  async function handleFiles(files){
    const zips=[...files].filter(f=>f.name.endsWith('.zip')); if(!zips.length){alert('Please select .zip files — export each iFlow from SAP CPI as a ZIP');return}
    setLoading(true)
    try{addFlows(await Promise.all(zips.map(f=>parseZip(f))))}
    catch(e){alert('Error: '+e.message)}
    finally{setLoading(false)}
  }

  function clearAll(){setRegistry(new Map());setLinks([]);setManualLinks([]);setChainResult(null);setActiveTab('graph')}
  function removeFlow(id){setRegistry(prev=>{const next=new Map(prev);next.delete(id);setLinks(autoLink(next));return next});setChainResult(null)}
  function handleManualLink(fromId,via,toId){setLinks(prev=>applyManualLink(prev,fromId,via,toId))}

  function runChain(dryRun=false){
    if(!registry.size)return
    const allLinks=[...links,...manualLinks.map(l=>({from:l.from,to:l.to,via:l.via,fromId:l.from}))]
    const startId=findEntryFlow(registry,allLinks)
    const initEx = dryRun
      ? {headers:{},properties:{},body:'<!-- Dry run: no payload provided -->'}
      : {headers:{},properties:{},body:payload}
    const result=buildChain(registry,allLinks,startId,initEx)
    result._dryRun = dryRun
    chainRef.current=result
    setChainResult(safeClone(result))
    setActiveTab('trace')
  }

  function handleAIComplete(gi,newEx,log,status){
    const chain=chainRef.current; if(!chain)return
    let idx=0,found=false
    for(let si=0;si<chain.chain.length&&!found;si++){
      for(let ii=0;ii<chain.chain[si].trace.length;ii++){
        if(idx===gi){chain.chain[si].trace[ii].result={...chain.chain[si].trace[ii].result,status,log};chain.chain[si].trace[ii].exchangeAfter=cloneEx(newEx);rerunDeterministicFrom(chain.chain,si,ii+1,registry);found=true;break}
        idx++
      }
    }
    chainRef.current=chain; setChainResult(safeClone(chain))
  }

  function handlePayloadEdit(gi,newBody){
    const chain=chainRef.current; if(!chain)return
    let idx=0,found=false
    for(let si=0;si<chain.chain.length&&!found;si++){
      for(let ii=0;ii<chain.chain[si].trace.length;ii++){
        if(idx===gi){chain.chain[si].trace[ii].exchangeAfter.body=newBody;rerunDeterministicFrom(chain.chain,si,ii+1,registry);found=true;break}
        idx++
      }
    }
    chainRef.current=chain; setChainResult(safeClone(chain))
  }

  const flowList=[...registry.values()]
  const totalSteps=chainResult?.chain?.reduce((s,c)=>s+c.trace.length,0)||0
  const aiPending=chainResult?.chain?.reduce((s,c)=>s+c.trace.filter(t=>t.result.status==='ai').length,0)||0
  const okCount=chainResult?.chain?.reduce((s,c)=>s+c.trace.filter(t=>['ok','boundary'].includes(t.result.status)).length,0)||0
  const errCount=chainResult?.chain?.reduce((s,c)=>s+c.trace.filter(t=>t.result.status==='error').length,0)||0
  const allErrors=[]
  chainResult?.chain?.forEach(sec=>sec.trace.forEach(item=>{if(item.result.status==='error')allErrors.push({flow:sec.flowName,step:item.step.name,log:item.result.log})}))

  return(
    <div style={{minHeight:'100vh',background:'var(--bg)'}}>

      {showLanding && <LandingPage onStart={handleStart} theme={theme} onToggleTheme={()=>setTheme(t=>t==='dark'?'light':'dark')}/>}

      {!showLanding && (
        <div style={{display:'flex',alignItems:'flex-start',minHeight:'100vh'}}>
          <Sidebar
            pages={cpBadge>0 || checkpoints.length>0 ? [...PAGES,{id:'checkpoint',label:'Checkpoint'}] : PAGES}
            page={page} setPage={setPage}
            onHome={()=>{ setShowLanding(true); setPage('trace') }}
            theme={theme} onToggleTheme={()=>setTheme(t=>t==='dark'?'light':'dark')}
            registryCount={registry.size} cpBadge={cpBadge}
          />
          <main style={{flex:1,minWidth:0,display:'flex',flexDirection:'column',minHeight:'100vh'}}>

      {/* API key warning banner */}
      {apiKeyOk === false && (
        <div style={{ padding:'8px 16px', background:'var(--amber-bg)', borderBottom:'1px solid rgba(180,83,9,.25)', fontSize:13, color:'var(--amber2)', display:'flex', alignItems:'center', gap:10 }}>
          <span style={{fontWeight:700}}>⚠ AI features unavailable</span>
          <span>Add <code style={{background:'var(--bg3)',padding:'1px 5px',borderRadius:3}}>ANTHROPIC_API_KEY=sk-ant-...</code> to your <code style={{background:'var(--bg3)',padding:'1px 5px',borderRadius:3}}>.env</code> file and restart the server.</span>
          <button onClick={()=>fetch('/api/health').then(r=>r.json()).then(d=>setApiKeyOk(d.apiKeyConfigured)).catch(()=>setApiKeyOk(false))}
            style={{marginLeft:'auto',fontSize:12,padding:'2px 8px',borderRadius:4,border:'1px solid var(--amber2)',background:'transparent',color:'var(--amber2)',cursor:'pointer',fontFamily:'inherit'}}>
            Recheck
          </button>
        </div>
      )}

      {page==='trigger'&&<LiveTrigger onSimulateResponse={(body, ct) => { setPayload(body); setPage('simulator'); }} />}
      {page==='converter'&&<Converter/>}
      {page==='intel'&&<Intelligence registry={registry}/>}
      {page==='docs'&&<Documentation registry={registry} onUpload={handleFiles}/>}
      {page==='trace'&&<TraceViewer registry={registry}/>}
      {page==='checkpoint'&&<Checkpoint sessions={checkpoints}
        onRelease={(id,data)=>fetch(`/api/checkpoint/${id}/release`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data||{})}).then(()=>setCheckpoints(prev=>prev.filter(s=>s.id!==id)))}
        onAbort={(id)=>fetch(`/api/checkpoint/${id}/release`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({abort:true})}).then(()=>setCheckpoints(prev=>prev.filter(s=>s.id!==id)))}/>}

      {page==='simulator'&&(
        <div style={{flex:1,width:'100%',padding:'20px 24px',display:'grid',gridTemplateColumns:'300px 1fr',gap:16,alignItems:'start'}}>

          {/* Sidebar */}
          <div>
            <div className="panel" style={{marginBottom:16}}>
              <div className="panel-hd">
                <span>iFlow Registry</span>
                {flowList.length>0&&<span style={{fontSize:12,color:'var(--green)',fontWeight:700}}>{flowList.length} loaded</span>}
              </div>
              <div style={{padding:12}}>
                <div className={`drop-zone ${dropOver?'over':''}`}
                  onClick={()=>fileRef.current?.click()} onDragOver={e=>{e.preventDefault();setDropOver(true)}}
                  onDragLeave={()=>setDropOver(false)}
                  onDrop={e=>{e.preventDefault();setDropOver(false);handleFiles(e.dataTransfer.files)}}>
                  <div style={{fontSize:28,marginBottom:6}}>📂</div>
                  <div style={{fontSize:14,fontWeight:600,color:'var(--text2)'}}>
                    {loading?<><span className="dot"/> Parsing…</>:'Drop iFlow ZIPs here'}
                  </div>
                  <div style={{fontSize:13,color:'var(--text3)',marginTop:3}}>Ctrl+click for multiple</div>
                  <input ref={fileRef} type="file" accept=".zip" multiple style={{display:'none'}} onChange={e=>{handleFiles(e.target.files);e.target.value=""}}/>
                </div>
                <div style={{display:'flex',gap:6,marginTop:8}}>
                  <button className="btn btn-primary btn-sm" style={{flex:1,justifyContent:'center',fontSize:13}} onClick={()=>fileRef.current?.click()}>+ Add iFlow</button>
                  {flowList.length>0&&<button className="btn btn-danger btn-sm" style={{fontSize:13}} onClick={clearAll} title="Clear all">🗑</button>}
                </div>
              </div>
              {flowList.map((f,i)=>{
                const stepCount = Object.keys(f.steps||{}).length
                const scripts = Object.values(f.steps||{}).filter(s=>s.kind==='GroovyScript').length
                const mappings = Object.values(f.steps||{}).filter(s=>s.kind==='MessageMapping').length
                const pdExits = (f.exitPoints||[]).filter(e=>e.adapterType==='ProcessDirect').length
                const typeLabel = scripts > 0 ? 'GROOVY SERVICE' : mappings > 0 ? 'MAPPING SERVICE' : pdExits > 0 ? 'PROCESS DIRECT' : 'CONTENT MODIFIER'
                return (
                  <div key={f.id} style={{
                    border:'1px solid var(--border)', borderRadius:10, padding:'14px 16px', marginTop: i===0?8:0, marginBottom:8,
                    background:'var(--bg)', transition:'box-shadow .15s',
                  }}
                    onMouseEnter={e=>e.currentTarget.style.boxShadow='0 2px 12px rgba(0,0,0,.08)'}
                    onMouseLeave={e=>e.currentTarget.style.boxShadow='none'}>
                    {/* card header */}
                    <div style={{display:'flex',alignItems:'flex-start',justifyContent:'space-between',marginBottom:8}}>
                      <div>
                        <div style={{fontSize:10,fontWeight:700,color:'var(--text3)',letterSpacing:'.07em',marginBottom:3}}>{typeLabel}</div>
                        <div style={{fontWeight:700,fontSize:14,color:'var(--text)'}}>{f.name}</div>
                      </div>
                      <div style={{display:'flex',alignItems:'center',gap:6}}>
                        <span style={{width:8,height:8,borderRadius:'50%',background:f.color,display:'inline-block',flexShrink:0}}/>
                        <button className="btn btn-ghost btn-sm btn-icon" onClick={()=>removeFlow(f.id)} style={{color:'var(--text3)',fontSize:14}}>✕</button>
                      </div>
                    </div>
                    {/* tags */}
                    <div style={{display:'flex',gap:6,flexWrap:'wrap',marginBottom:8}}>
                      <span style={{fontSize:11,padding:'2px 8px',borderRadius:6,background:'var(--bg3)',color:'var(--text3)',border:'1px solid var(--border)'}}>{stepCount} steps</span>
                      {scripts>0&&<span style={{fontSize:11,padding:'2px 8px',borderRadius:6,background:'var(--bg3)',color:'var(--text3)',border:'1px solid var(--border)'}}>{scripts} script{scripts>1?'s':''}</span>}
                      {pdExits>0&&<span style={{fontSize:11,padding:'2px 8px',borderRadius:6,background:'var(--blue-bg)',color:'var(--blue)',border:'1px solid rgba(29,78,216,.15)'}}>{pdExits} PD exit{pdExits>1?'s':''}</span>}
                    </div>
                  </div>
                )
              })}
            </div>

            <div className="panel" style={{marginBottom:16}}>
              <div className="panel-hd">
                <span>Entry Payload</span>
                <button className="btn btn-ghost btn-sm" onClick={()=>setPayloadOpen(true)}>⤢ Expand</button>
              </div>
              <div style={{padding:12}}>
                <div style={{position:'relative'}}>
                  <textarea className="textarea-dark" value={payload} onChange={e=>setPayload(e.target.value)} rows={14}
                    style={{fontSize:13}}/>
                  {!payload && (
                    <div style={{position:'absolute',top:10,left:12,pointerEvents:'none',userSelect:'none',color:'var(--text3)',fontSize:13,lineHeight:1.6,fontFamily:'JetBrains Mono,monospace',opacity:0.5}}>
                      Type here…<br/>
                      <span style={{fontSize:11,opacity:0.7}}>{'<?xml version="1.0"?>'}</span><br/>
                      <span style={{fontSize:11,opacity:0.7}}>{'<Request>'}</span><br/>
                      <span style={{fontSize:11,opacity:0.5,paddingLeft:16}}>{'<City>Pune</City>'}</span><br/>
                      <span style={{fontSize:11,opacity:0.7}}>{'</Request>'}</span>
                    </div>
                  )}
                </div>
                <div style={{fontSize:12,color:'var(--text3)',marginTop:4,textAlign:'right'}}>{payload.length} chars</div>
              </div>
            </div>

            <div style={{display:'flex',gap:8}}>
              <button className="btn btn-primary btn-lg" style={{flex:1}} onClick={()=>runChain(false)} disabled={!registry.size||!payload.trim()} title={!payload.trim()?'Enter a payload, or use Dry Run':'Run with the entry payload'}>
                ▶ Run with Payload
              </button>
              <button className="btn btn-ghost btn-lg" style={{flex:1}} onClick={()=>runChain(true)} disabled={!registry.size} title="Trace the flow path without a payload">
                ▷ Dry Run
              </button>
            </div>
            {registry.size>1&&(
              <button onClick={()=>setPage('intel')} style={{
                marginTop:8,width:'100%',padding:'9px 14px',borderRadius:8,
                border:'1px solid var(--border)',background:'var(--bg2)',color:'var(--text2)',
                cursor:'pointer',fontFamily:'inherit',fontSize:13,fontWeight:600,
                display:'flex',alignItems:'center',justifyContent:'center',gap:8,transition:'all .15s'}}
                onMouseEnter={e=>{e.currentTarget.style.borderColor='var(--blue)';e.currentTarget.style.color='var(--blue)'}}
                onMouseLeave={e=>{e.currentTarget.style.borderColor='var(--border)';e.currentTarget.style.color='var(--text2)'}}>
                🧠 Analyze {registry.size} flows in Intelligence →
              </button>
            )}
          </div>

          {/* Main */}
          <div>
            <div className="panel">
              <div className="tabs">
                {[
                  {id:'graph',label:'Connection Graph',icon:'🔗'},
                  {id:'trace',label:'Execution Trace',icon:'📋'},
                  ...(chainResult?[{id:'result',label:'Final Payload',icon:'✅'}]:[])
                ].map(t=>(
                  <button key={t.id} className={`tab-btn ${activeTab===t.id?'active':''}`} onClick={()=>setActiveTab(t.id)}>
                    {t.icon} {t.label}
                    {t.id==='trace'&&aiPending>0&&<span className="pill pill-ai" style={{fontSize:11,marginLeft:4}}>{aiPending}</span>}
                  </button>
                ))}
              </div>

              {activeTab==='graph'&&(
                <div>
                  <FlowGraphView registry={registry} links={links} manualLinks={manualLinks}/>
                  <ChainView registry={registry} links={links} manualLinks={manualLinks} flowList={flowList}
                    onManualLink={handleManualLink} onAddFlow={()=>fileRef.current?.click()}/>
                </div>
              )}

              {activeTab==='trace'&&(
                <div>
                  {!chainResult?(
                    <div style={{padding:'40px 20px',display:'flex',flexDirection:'column',alignItems:'center',gap:22}}>
                      <div style={{textAlign:'center'}}>
                        <div style={{fontSize:40,marginBottom:14,opacity:.3}}>▶</div>
                        <div style={{fontSize:16,fontWeight:600,color:'var(--text2)',marginBottom:6}}>No simulation yet</div>
                        <div style={{fontSize:14,color:'var(--text3)',maxWidth:360,margin:'0 auto 14px',lineHeight:1.6}}>Load iFlows and click Run Simulation</div>
                        <BadgeLegend/>
                      </div>
                      <SupportMatrix/>
                    </div>
                  ):(
                    <>
                      <div style={{padding:'8px 16px',borderBottom:'1px solid var(--border)',display:'flex',gap:8,alignItems:'center',flexWrap:'wrap',background:'var(--bg3)'}}>
                        <span className="pill pill-ok">✓ {okCount} OK</span>
                        {aiPending>0&&<span className="pill pill-ai">⊛ {aiPending} Need AI</span>}
                        {errCount>0&&<button className="pill pill-err" onClick={()=>setErrorModal(allErrors)}>✕ {errCount} Error{errCount!==1?'s':''}</button>}
                        <span style={{marginLeft:'auto',fontSize:13,color:'var(--text3)'}}>{totalSteps} steps  *  {chainResult.chain.length} iFlows processed</span>
                      </div>
                      <FlowSections chain={chainResult.chain} onAIComplete={handleAIComplete} onPayloadEdit={handlePayloadEdit} registry={registry} apiKeyOk={apiKeyOk === true}/>
                    </>
                  )}
                </div>
              )}

              {activeTab==='result'&&chainResult&&(
                <div style={{padding:20}}>
                  <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:14}}>
                    <div>
                      <h3 style={{fontSize:17,fontWeight:700,marginBottom:3}}>Final Payload</h3>
                      <p style={{fontSize:14,color:'var(--text3)'}}>After {chainResult.chain.length} iFlows processed  *  {totalSteps} steps</p>
                    </div>
                    <button className="btn btn-sm" onClick={()=>navigator.clipboard.writeText(chainResult.finalExchange.body||'')}>Copy</button>
                  </div>
                  <div className="code-area" style={{maxHeight:320}}>{chainResult.finalExchange.body||'(empty)'}</div>
                  <div style={{display:'grid',gridTemplateColumns:'repeat(3,1fr)',gap:12,margin:'16px 0'}}>
                    {[{label:'Total Steps',val:totalSteps},{label:'iFlows Processed',val:chainResult.chain.length},{label:'AI Pending',val:aiPending,warn:aiPending>0}].map(s=>(
                      <div key={s.label} className="stat-card">
                        <div style={{fontSize:12,fontWeight:600,color:'var(--text3)',marginBottom:6,textTransform:'uppercase',letterSpacing:'.06em'}}>{s.label}</div>
                        <div style={{fontSize:28,fontWeight:700,color:s.warn?'var(--amber2)':'var(--text)'}}>{s.val}</div>
                      </div>
                    ))}
                  </div>
                  <div style={{display:'grid',gridTemplateColumns:'1fr 1fr',gap:16}}>
                    {[{label:'Final Headers',data:chainResult.finalExchange.headers},{label:'Final Properties',data:chainResult.finalExchange.properties}].map(({label,data})=>(
                      <div key={label}>
                        <h4 style={{fontSize:13,fontWeight:700,color:'var(--text2)',marginBottom:8,textTransform:'uppercase',letterSpacing:'.05em'}}>{label}</h4>
                        <table className="config-table">
                          <tbody>
                            {Object.entries(data||{}).map(([k,v])=><tr key={k}><td style={{fontWeight:500,color:'var(--text2)',fontSize:13}}>{k}</td><td className="mono">{v}</td></tr>)}
                            {!Object.keys(data||{}).length&&<tr><td style={{color:'var(--text3)'}}>—</td></tr>}
                          </tbody>
                        </table>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Floating AI Assistant button — draggable */}
      {!showLanding&&(
        <DraggableFab onClick={()=>setHelpOpen(true)}>🤖</DraggableFab>
      )}

      {cmdOpen&&<CommandBar onAction={handleCommand} onClose={()=>setCmdOpen(false)}/>}
      {payloadOpen&&<PayloadModal payload={payload} onSave={setPayload} onClose={()=>setPayloadOpen(false)}/>}
      <HelpPanel open={helpOpen} onClose={()=>setHelpOpen(false)}/>

      {errorModal&&(
        <div className="modal-backdrop" onClick={()=>setErrorModal(null)}>
          <div className="modal" onClick={e=>e.stopPropagation()}>
            <div style={{display:'flex',alignItems:'center',justifyContent:'space-between',marginBottom:16}}>
              <h3 style={{fontSize:16,fontWeight:700,color:'var(--red)'}}>✕ Simulation Errors</h3>
              <button className="btn btn-ghost btn-sm" onClick={()=>setErrorModal(null)}>Close</button>
            </div>
            {allErrors.map((e,i)=>(
              <div key={i} className="alert alert-error" style={{marginBottom:10}}>
                <div style={{fontWeight:600,marginBottom:4}}>{e.flow} → {e.step}</div>
                <div className="mono" style={{fontSize:13}}>{e.log}</div>
              </div>
            ))}
          </div>
        </div>
      )}
          </main>
        </div>
      )}
    </div>
  )
}

function EmptyState({icon,title,subtitle}){
  return(<div style={{padding:'60px 20px',textAlign:'center'}}>
    <div style={{fontSize:40,marginBottom:14,opacity:.3}}>{icon}</div>
    <div style={{fontSize:16,fontWeight:600,color:'var(--text2)',marginBottom:6}}>{title}</div>
    <div style={{fontSize:14,color:'var(--text3)',maxWidth:360,margin:'0 auto',lineHeight:1.6}}>{subtitle}</div>
  </div>)
}

// Renders all flow sections with a running global index - no IIFEs
function FlowSections({ chain, onAIComplete, onPayloadEdit, registry, apiKeyOk }) {
  let gi = 0
  return (
    <>
      {chain.map((sec) => {
        const start = gi
        gi += sec.trace.length
        return (
          <FlowSection
            key={sec.flowId}
            section={sec}
            startIdx={start}
            onAIComplete={onAIComplete}
            onPayloadEdit={onPayloadEdit}
            registry={registry}
            apiKeyOk={apiKeyOk}
          />
        )
      })}
    </>
  )
}

function FlowSection({section,startIdx,onAIComplete,onPayloadEdit,registry,apiKeyOk}){
  const [collapsed,setCollapsed]=useState(false)
  const aiCount=section.trace.filter(t=>t.result.status==='ai').length
  const nextFlow=section.nextFlowId?registry.get(section.nextFlowId):null
  return(
    <div style={{borderBottom:'1px solid var(--border)',borderLeft:`3px solid ${section.flowColor}`}}>
      <div className="section-hd" onClick={()=>setCollapsed(c=>!c)} style={{background:`${section.flowColor}08`}}>
        <div style={{width:10,height:10,borderRadius:'50%',background:section.flowColor,flexShrink:0}}/>
        <span style={{fontWeight:700,fontSize:15,flex:1,color:section.flowColor}}>{section.flowName}</span>
        <span className="mono" style={{fontSize:12,color:section.flowColor,opacity:.7}}>{section.flowId}</span>
        {aiCount>0&&<span className="pill pill-ai" style={{fontSize:12}}>{aiCount} AI</span>}
        <span style={{fontSize:12,color:'var(--text3)',marginLeft:8,transition:'transform .15s',display:'inline-block',transform:collapsed?'rotate(-90deg)':'none'}}>▾</span>
      </div>
      {!collapsed&&<>
        {section.trace.map((item,ii)=><StepCard apiKeyOk={apiKeyOk} key={`${item.step.id}-${ii}`} item={item} globalIdx={startIdx+ii} flowColor={section.flowColor} onAIComplete={onAIComplete} onPayloadEdit={onPayloadEdit}/>)}
        {section.exitAddress&&(
          <div className="boundary-row">
            <span style={{fontSize:16,color:'var(--blue)'}}>⇢</span>
            <span style={{fontSize:14,color:'var(--text2)'}}>Exits via <span className="mono" style={{color:'var(--blue)',fontWeight:600}}>{section.exitAddress}</span></span>
            {nextFlow?<span style={{marginLeft:'auto',fontSize:14}}>→ <span style={{color:nextFlow.color,fontWeight:600}}>{nextFlow.name}</span></span>
              :<span style={{marginLeft:'auto',fontSize:13,color:'var(--amber2)',fontWeight:600}}>Unresolved</span>}
          </div>
        )}
      </>}
    </div>
  )
}

