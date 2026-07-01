// Reference table showing how each CPI step is handled, plus status badges.
// Reused in the Simulator empty state and available for other surfaces.

const ROWS = [
  ['Content Modifier', 'Deterministic', 'det'],
  ['Router', 'Deterministic / Partial', 'det'],
  ['Filter', 'Deterministic', 'det'],
  ['Splitter / Gather', 'Deterministic', 'det'],
  ['Groovy Script', 'AI predicted', 'ai'],
  ['Message Mapping', 'AI predicted', 'ai'],
  ['XSLT Mapping', 'AI predicted', 'ai'],
  ['ProcessDirect', 'Linked', 'link'],
  ['Request-Reply / External', 'Mock', 'mock'],
  ['Exception Subprocess', 'Parsed / partial', 'det'],
]

const TONE = {
  det:  { bg: 'var(--green-bg)', fg: 'var(--green)', label: 'Deterministic' },
  ai:   { bg: 'var(--amber-bg)', fg: 'var(--amber2)', label: 'AI predicted' },
  link: { bg: 'var(--blue-bg)', fg: 'var(--blue)', label: 'Linked' },
  mock: { bg: 'var(--bg3)', fg: 'var(--text2)', label: 'Mock' },
}

export function StatusBadge({ kind, children }) {
  const t = TONE[kind] || TONE.mock
  return (
    <span style={{ display: 'inline-flex', alignItems: 'center', padding: '2px 9px', borderRadius: 20, background: t.bg, color: t.fg, fontSize: 11, fontWeight: 700, letterSpacing: '.02em' }}>
      {children || t.label}
    </span>
  )
}

export function BadgeLegend() {
  return (
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', justifyContent: 'center' }}>
      <StatusBadge kind="det">Local Simulation</StatusBadge>
      <StatusBadge kind="link">Live Tenant Call</StatusBadge>
      <StatusBadge kind="ai">AI Predicted</StatusBadge>
      <StatusBadge kind="mock">Experimental</StatusBadge>
    </div>
  )
}

export default function SupportMatrix({ compact }) {
  return (
    <div style={{ border: '1px solid var(--border)', borderRadius: 12, background: 'var(--bg2)', padding: compact ? '14px 16px' : '18px 20px', maxWidth: 460 }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 3 }}>How ShipBridge handles each step</div>
      <div style={{ fontSize: 12, color: 'var(--text3)', marginBottom: 12 }}>So you always know what's computed vs predicted.</div>
      <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 12.5 }}>
        <tbody>
          {ROWS.map(([step, _, kind], i) => (
            <tr key={i} style={{ borderTop: i ? '1px solid var(--border)' : 'none' }}>
              <td style={{ padding: '7px 4px', color: 'var(--text)' }}>{step}</td>
              <td style={{ padding: '7px 4px', textAlign: 'right' }}><StatusBadge kind={kind} /></td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
