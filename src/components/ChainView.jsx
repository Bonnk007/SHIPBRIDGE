// Simple, readable replacement for the draggable connection graph.
// No canvas, no zoom, no dragging — flows as cards, connections as rows.

export default function ChainView({ registry, links, manualLinks, flowList, onManualLink, onAddFlow }) {
  const flows = [...registry.values()]
  const allLinks = [...links, ...manualLinks]
  const resolved = allLinks.filter(l => l.to)
  const unresolvedPD = allLinks.filter(l => !l.to && l.adapterType === 'ProcessDirect')
  const externals = allLinks.filter(l => !l.to && l.adapterType !== 'ProcessDirect')
  const name = (id) => registry.get(id)?.name || id
  const color = (id) => registry.get(id)?.color || 'var(--text3)'

  const chip = (id) => (
    <span style={{
      display:'inline-flex', alignItems:'center', gap:6, padding:'4px 11px', borderRadius:7,
      background:'var(--bg3)', border:'1px solid var(--border)', fontSize:13, fontWeight:600, color:'var(--text)',
    }}>
      <span style={{ width:8, height:8, borderRadius:'50%', background:color(id), flexShrink:0 }}/>
      {name(id)}
    </span>
  )

  return (
    <div>
      {/* Flow cards */}
      <div style={{ padding:'14px 16px', display:'flex', gap:10, flexWrap:'wrap', alignItems:'center' }}>
        {flows.map(f => {
          const outPD = (f.exitPoints||[]).filter(e=>e.adapterType==='ProcessDirect').length
          const inPD  = (f.entryPoints||[]).filter(e=>e.adapterType==='ProcessDirect').length
          return (
            <div key={f.id} style={{
              border:'1px solid var(--border)', borderRadius:10, padding:'10px 14px',
              background:'var(--bg)', minWidth:150,
            }}>
              <div style={{ display:'flex', alignItems:'center', gap:7, marginBottom:3 }}>
                <span style={{ width:9, height:9, borderRadius:'50%', background:f.color, flexShrink:0 }}/>
                <span style={{ fontWeight:700, fontSize:13.5 }}>{f.name}</span>
              </div>
              <div style={{ fontSize:11.5, color:'var(--text3)' }}>
                {Object.keys(f.steps||{}).length} steps{inPD>0&&` · ${inPD} PD in`}{outPD>0&&` · ${outPD} PD out`}
              </div>
            </div>
          )
        })}
        <button onClick={onAddFlow} style={{
          border:'1px dashed var(--border)', borderRadius:10, padding:'14px 18px', background:'transparent',
          color:'var(--text3)', cursor:'pointer', fontFamily:'inherit', fontSize:13, fontWeight:600,
        }}>+ Add iFlow</button>
      </div>

      {/* Resolved connections */}
      {resolved.length > 0 && (
        <div style={{ borderTop:'1px solid var(--border)' }}>
          <div style={{ padding:'8px 16px', fontSize:11, fontWeight:700, letterSpacing:'.06em', color:'var(--text3)' }}>
            CONNECTIONS ({resolved.length})
          </div>
          {resolved.map((l, i) => (
            <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 16px', borderTop:'1px solid var(--border)', flexWrap:'wrap' }}>
              {chip(l.from)}
              <span style={{ color:'var(--text3)', fontSize:13 }}>→</span>
              <span className="mono" style={{ fontSize:12, color:'var(--blue)', background:'var(--blue-bg)', padding:'2px 8px', borderRadius:5 }}>{l.via}</span>
              <span style={{ color:'var(--text3)', fontSize:13 }}>→</span>
              {chip(l.to)}
              {l.manual && <span style={{ fontSize:10.5, color:'var(--text3)', fontStyle:'italic' }}>(linked manually)</span>}
            </div>
          ))}
        </div>
      )}

      {/* Unresolved ProcessDirect — these genuinely need a target iFlow */}
      {unresolvedPD.length > 0 && (
        <div style={{ borderTop:'1px solid var(--border)' }}>
          <div style={{ padding:'8px 16px', background:'var(--amber-bg)', fontSize:13, fontWeight:600, color:'var(--amber2)' }}>
            ⚠ {unresolvedPD.length} ProcessDirect call{unresolvedPD.length!==1?'s':''} without a loaded receiver — load the target iFlow or link manually
          </div>
          {unresolvedPD.map((l, i) => (
            <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'9px 16px', borderTop:'1px solid var(--border)', flexWrap:'wrap' }}>
              {chip(l.from)}
              <span style={{ color:'var(--text3)', fontSize:13 }}>→</span>
              <span className="mono" style={{ fontSize:12, color:'var(--text3)', flex:1 }}>{l.via}</span>
              <select onChange={e => e.target.value && onManualLink(l.from, l.via, e.target.value)} style={{ minWidth:160 }}>
                <option value="">Link to iFlow…</option>
                {flowList.filter(f => f.id !== l.from).map(f => <option key={f.id} value={f.id}>{f.name}</option>)}
              </select>
            </div>
          ))}
        </div>
      )}

      {/* External calls — OData/HTTP/etc. These call real systems, not iFlows */}
      {externals.length > 0 && (
        <div style={{ borderTop:'1px solid var(--border)' }}>
          <div style={{ padding:'8px 16px', fontSize:11, fontWeight:700, letterSpacing:'.06em', color:'var(--text3)' }}>
            EXTERNAL CALLS ({externals.length}) — these go to real systems, no iFlow link needed
          </div>
          {externals.map((l, i) => (
            <div key={i} style={{ display:'flex', alignItems:'center', gap:10, padding:'8px 16px', borderTop:'1px solid var(--border)', flexWrap:'wrap', opacity:.75 }}>
              {chip(l.from)}
              <span style={{ color:'var(--text3)', fontSize:13 }}>→</span>
              <span style={{ fontSize:11, padding:'2px 8px', borderRadius:5, background:'var(--bg3)', border:'1px solid var(--border)', color:'var(--text3)', fontWeight:600 }}>{l.adapterType}</span>
              <span className="mono" style={{ fontSize:12, color:'var(--text3)', flex:1, overflow:'hidden', textOverflow:'ellipsis', whiteSpace:'nowrap', maxWidth:480 }}>{l.via}</span>
            </div>
          ))}
        </div>
      )}

      {flows.length > 0 && resolved.length === 0 && unresolvedPD.length === 0 && externals.length === 0 && (
        <div style={{ padding:'14px 16px', fontSize:13, color:'var(--text3)', borderTop:'1px solid var(--border)' }}>
          No ProcessDirect connections between the loaded flows.
        </div>
      )}
    </div>
  )
}
