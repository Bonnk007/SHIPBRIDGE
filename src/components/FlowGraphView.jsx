// Auto-laid-out connection graph. No dragging, no zoom — flows are placed in
// columns by ProcessDirect topology (callers left, receivers right) and the
// SVG viewBox fits the content automatically.

const NODE_W = 168, NODE_H = 56, COL_GAP = 110, ROW_GAP = 26, PAD = 24

export default function FlowGraphView({ registry, links, manualLinks }) {
  const flows = [...registry.values()]
  if (flows.length === 0) return null
  const allLinks = [...links, ...manualLinks].filter(l => l.to)

  // Topological depth: flows nobody calls sit at column 0; called flows go right.
  const depth = new Map(flows.map(f => [f.id, 0]))
  for (let pass = 0; pass < flows.length; pass++) {
    let changed = false
    for (const l of allLinks) {
      const d = (depth.get(l.from) ?? 0) + 1
      if (d > (depth.get(l.to) ?? 0) && d < flows.length + 1) { depth.set(l.to, d); changed = true }
    }
    if (!changed) break
  }

  // Group by column, assign rows
  const cols = new Map()
  for (const f of flows) {
    const d = depth.get(f.id) ?? 0
    if (!cols.has(d)) cols.set(d, [])
    cols.get(d).push(f)
  }
  const pos = new Map()
  const colKeys = [...cols.keys()].sort((a, b) => a - b)
  let maxRows = 1
  colKeys.forEach(d => {
    const list = cols.get(d)
    maxRows = Math.max(maxRows, list.length)
    list.forEach((f, row) => pos.set(f.id, {
      x: PAD + d * (NODE_W + COL_GAP),
      y: PAD + row * (NODE_H + ROW_GAP),
    }))
  })
  const width  = PAD * 2 + colKeys.length * NODE_W + (colKeys.length - 1) * COL_GAP
  const height = PAD * 2 + maxRows * NODE_H + (maxRows - 1) * ROW_GAP

  const edgePath = (l) => {
    const a = pos.get(l.from), b = pos.get(l.to)
    if (!a || !b) return null
    const x1 = a.x + NODE_W, y1 = a.y + NODE_H / 2
    const x2 = b.x,          y2 = b.y + NODE_H / 2
    const mx = (x1 + x2) / 2
    return { d: `M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2} ${y2}`, lx: mx, ly: (y1 + y2) / 2 - 7 }
  }

  return (
    <div style={{ padding: '14px 16px', overflowX: 'auto', borderBottom: '1px solid var(--border)' }}>
      <svg viewBox={`0 0 ${width} ${height}`} style={{ width: Math.min(width, 1100), maxWidth: '100%', height: 'auto', display: 'block', margin: '0 auto' }}>
        {/* edges */}
        {allLinks.map((l, i) => {
          const e = edgePath(l)
          if (!e) return null
          return (
            <g key={i}>
              <path d={e.d} fill="none" stroke="var(--blue)" strokeWidth="1.6" strokeDasharray="5 5" opacity=".6">
                <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.2s" repeatCount="indefinite"/>
              </path>
              <text x={e.lx} y={e.ly} textAnchor="middle" fontSize="9.5" fill="var(--text3)" fontFamily="JetBrains Mono, monospace">{l.via}</text>
            </g>
          )
        })}
        {/* nodes */}
        {flows.map(f => {
          const p = pos.get(f.id)
          const stepCount = Object.keys(f.steps || {}).length
          return (
            <g key={f.id}>
              <rect x={p.x} y={p.y} width={NODE_W} height={NODE_H} rx="10"
                fill="var(--bg)" stroke={f.color} strokeWidth="1.5"/>
              <circle cx={p.x + NODE_W - 14} cy={p.y + 14} r="3.5" fill={f.color}/>
              <text x={p.x + 13} y={p.y + 24} fontSize="12.5" fontWeight="700" fill="var(--text)" fontFamily="Inter, system-ui">
                {f.name.length > 20 ? f.name.slice(0, 19) + '…' : f.name}
              </text>
              <text x={p.x + 13} y={p.y + 41} fontSize="10" fill="var(--text3)" fontFamily="Inter, system-ui">
                {stepCount} steps
              </text>
            </g>
          )
        })}
      </svg>
    </div>
  )
}
