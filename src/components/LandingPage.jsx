import { useState, useEffect, lazy, Suspense } from 'react'
import { motion, useScroll } from 'framer-motion'
import Lenis from 'lenis'
import ShipbridgeLogo, { ShipbridgeMark } from './ShipbridgeLogo.jsx'

const PipelineHero = lazy(() => import('./landing/PipelineHero.jsx'))

function playClick() {
  try { const a = new Audio('/click.mp3'); a.volume = 0.9; a.play() } catch {}
}

const PALETTES = {
  dark: {
    bg: '#14110d', text: '#e8ecf4', sub: '#8b96ad', faint: '#5a647a',
    cardBg: 'rgba(13,21,38,.6)', border: 'rgba(139,150,173,.16)',
    panelBg: '#1a1610', panelHd: '#201b14', accent: '#d9a066',
    grid: 'rgba(139,150,173,.12)', navHover: 'rgba(139,150,173,.08)',
  },
  light: {
    bg: '#f7f4ef', text: '#1a2233', sub: '#5a6577', faint: '#8a93a5',
    cardBg: '#ffffff', border: '#e3e7ee',
    panelBg: '#ffffff', panelHd: '#f0f2f6', accent: '#a86b2e',
    grid: 'rgba(90,101,119,.14)', navHover: 'rgba(90,101,119,.08)',
  },
}

const FEATURES = [
  { id: 'trace',     icon: '🛰', title: 'Real CPI Trace',
    desc: 'The black-box flight recorder for SAP CPI. Reads the actual execution trace from your tenant — real payloads, real errors, real timing — and maps every step back to your iFlow design.' },
  { id: 'trigger',   icon: '🚀', title: 'Live Trigger',
    desc: 'Send payloads to deployed CPI endpoints with OAuth2 or Basic Auth.' },
  { id: 'intel',     icon: '🧠', title: 'Dependency Intelligence',
    desc: 'See shared scripts, impact of changes, dead assets and cycles.' },
  { id: 'converter', icon: '🔄', title: 'Payload Converter',
    desc: 'XML, JSON, CSV, YAML, XSLT and Markdown — convert and download.' },
  { id: 'docs',      icon: '📄', title: 'Spec Generator',
    desc: 'Turn an iFlow into a complete Technical Specification document — answer a few questions, export to Word.' },
]

// ════ Mini feature panels (the right side of the scroll story) ════════════
const mono = { fontFamily: 'JetBrains Mono, monospace' }

function TracePanel({ c }) {
  // Mock the Real Trace 3-pane: timeline → step detail → payload diff.
  const steps = [
    { n: 1, name: 'StartEvent', kind: 'Start',           status: 'OK',     color: '#b89968' },
    { n: 2, name: 'ContentModifier_setHeaders', kind: 'Content Modifier', status: 'OK',     color: '#b89968' },
    { n: 3, name: 'Mapping_OrderToInvoice', kind: 'Message Mapping', status: 'OK',     color: '#b89968' },
    { n: 4, name: 'Router_byCountry', kind: 'Router',    status: 'OK',     color: '#b89968' },
    { n: 5, name: 'Receiver_S4HANA',  kind: 'OData receiver', status: 'FAILED', color: '#c9824f', selected: true },
  ]
  return (
    <div style={{ padding: '12px 14px', display: 'flex', gap: 10, height: '100%' }}>
      {/* Left: timeline */}
      <div style={{ width: 130, flexShrink: 0, display: 'flex', flexDirection: 'column', gap: 4 }}>
        {steps.map(s => (
          <div key={s.n} style={{
            padding: '6px 8px', borderRadius: 6,
            background: s.selected ? c.accent + '22' : c.panelBg,
            borderLeft: `2px solid ${s.color}`,
            display: 'flex', flexDirection: 'column', gap: 1,
          }}>
            <div style={{ fontSize: 9.5, color: c.faint }}>{s.n}.</div>
            <div style={{ fontSize: 10.5, fontWeight: s.selected ? 700 : 500, color: s.selected ? c.accent : c.text, lineHeight: 1.2, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>{s.name.replace(/^.*_/, '')}</div>
            <div style={{ fontSize: 9, color: s.color, fontWeight: 700 }}>{s.status}</div>
          </div>
        ))}
      </div>
      {/* Right: failed step detail */}
      <div style={{ flex: 1, padding: '10px 12px', border: `1px solid ${c.border}`, borderRadius: 6, background: c.panelBg, display: 'flex', flexDirection: 'column', gap: 6 }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 11 }}>
          <span style={{ fontWeight: 700, color: c.text }}>Receiver_S4HANA</span>
          <span style={{ fontSize: 9, fontWeight: 700, color: '#c9824f', padding: '1px 6px', borderRadius: 3, background: '#c9824f22' }}>FAILED</span>
        </div>
        <div style={{ fontSize: 9.5, color: c.faint }}>OData receiver · 412 ms</div>
        <div style={{ marginTop: 4, padding: '6px 8px', background: '#c9824f15', border: '1px solid #c9824f55', borderRadius: 4, fontSize: 10, color: c.text, lineHeight: 1.4 }}>
          <strong style={{ color: '#c9824f' }}>HTTP 401</strong> Unauthorized<br/>
          credential alias not bound
        </div>
        <div style={{ fontSize: 9.5, color: c.faint, marginTop: 4 }}>FROM IFLOW DESIGN</div>
        <div style={{ fontSize: 10, color: c.text, fontFamily: 'monospace' }}>
          Adapter: HCIOData<br/>
          Alias: PRD_S4_User
        </div>
      </div>
    </div>
  )
}

function SimPanel({ c }) {
  const [open, setOpen] = useState(2)
  const steps = [
    { kind: 'HTTPS INBOUND',    name: 'Process Request', badge: 'SUCCESS',     bC: '#9c7f50', bBg: 'rgba(184,153,104,.12)',  icon: '⇥', color: '#b89968', diff: '+ header X-Source = PO_PORTAL' },
    { kind: 'CONTENT MODIFIER', name: 'Set Headers',     badge: 'SUCCESS',     bC: '#9c7f50', bBg: 'rgba(184,153,104,.12)',  icon: '✎', color: '#d9a066', diff: '+ property poAmount = 45000 (XPath //Amount)' },
    { kind: 'ROUTER',           name: 'Route by Amount', badge: 'BRANCHED',    bC: '#9c7f50', bBg: 'rgba(156,127,80,.12)',   icon: '⑂', color: '#c89a5b', diff: 'poAmount > 10000 → took HIGH branch' },
    { kind: 'GROOVY SCRIPT',    name: 'Approval Check',  badge: 'AI ANALYZED', bC: '#b8854d', bBg: 'rgba(184,133,77,.12)', icon: '⊛', color: '#c89a5b', diff: '+ header X-Approval = AUTO_APPROVED (predicted)' },
  ]
  return (
    <div>
      {steps.map((s, i) => (
        <div key={i}>
          <div onClick={() => setOpen(open === i ? null : i)} style={{ display: 'flex', alignItems: 'center', gap: 11, padding: '9px 14px', cursor: 'pointer', borderBottom: `1px solid ${c.border}` }}>
            <div style={{ width: 27, height: 27, borderRadius: 7, flexShrink: 0, fontSize: 12, background: `${s.color}18`, border: `1.5px solid ${s.color}40`, color: s.color, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{s.icon}</div>
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ fontSize: 8.5, fontWeight: 700, color: c.faint, letterSpacing: '.07em' }}>{s.kind}</div>
              <div style={{ fontSize: 12.5, fontWeight: 600, color: c.text }}>{s.name}</div>
            </div>
            <span style={{ padding: '2px 8px', borderRadius: 20, background: s.bBg, color: s.bC, fontSize: 9.5, fontWeight: 700 }}>{s.badge}</span>
          </div>
          {open === i && (
            <div style={{ padding: '7px 14px 9px 52px', borderBottom: `1px solid ${c.border}`, fontSize: 11.5, color: '#b89968', ...mono, background: `${c.accent}06` }}>{s.diff}</div>
          )}
        </div>
      ))}
    </div>
  )
}

function TriggerPanel({ c }) {
  const [sent, setSent] = useState(false)
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'flex', gap: 7, marginBottom: 10 }}>
        <span style={{ padding: '6px 10px', borderRadius: 7, background: `${c.accent}14`, color: c.accent, fontSize: 11.5, fontWeight: 700 }}>POST</span>
        <span style={{ flex: 1, padding: '6px 11px', borderRadius: 7, border: `1px solid ${c.border}`, fontSize: 11.5, color: c.sub, ...mono, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>https://tenant.it-cpi018…/http/po/intake</span>
        <button onClick={() => setSent(true)} style={{ padding: '6px 15px', borderRadius: 7, border: 'none', background: '#9c7f50', color: '#fff', fontSize: 12, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Send ▶</button>
      </div>
      {sent ? (
        <div style={{ border: `1px solid ${c.border}`, borderRadius: 9, overflow: 'hidden' }}>
          <div style={{ padding: '7px 12px', background: 'rgba(21,128,61,.08)', fontSize: 11.5, fontWeight: 700, color: '#9c7f50' }}>200 OK · 412ms</div>
          <pre style={{ margin: 0, padding: '9px 12px', fontSize: 11, color: c.text, ...mono }}>{`{ "orderId": "PO-2026-00187",\n  "status": "ACCEPTED" }`}</pre>
        </div>
      ) : (
        <div style={{ padding: '20px 0', textAlign: 'center', fontSize: 12, color: c.faint }}>Press Send to fire the request →</div>
      )}
    </div>
  )
}

function IntelPanel({ c }) {
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'flex', gap: 7, marginBottom: 11, flexWrap: 'wrap' }}>
        {[['5','iFlows'],['2','Scripts'],['3','ProcessDirect'],['1','Dead asset'],['1','Cycle']].map(([v, l]) => (
          <div key={l} style={{ padding: '7px 12px', borderRadius: 9, border: `1px solid ${c.border}`, textAlign: 'center' }}>
            <div style={{ fontSize: 16, fontWeight: 800, color: c.text }}>{v}</div>
            <div style={{ fontSize: 9.5, color: c.faint }}>{l}</div>
          </div>
        ))}
      </div>
      <div style={{ fontSize: 11.5, color: c.sub, marginBottom: 7 }}>If I change <span style={{ ...mono, color: c.accent }}>approvalCheck.groovy</span>, who breaks?</div>
      <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
        <span style={{ padding: '3px 10px', borderRadius: 6, background: 'rgba(217,160,102,.12)', color: '#d9a066', fontSize: 11.5 }}>PO_HighValue</span>
        <span style={{ padding: '3px 10px', borderRadius: 6, background: 'rgba(224,184,120,.14)', color: '#e0b878', fontSize: 11.5 }}>ERP_Poster (via pd)</span>
        <span style={{ padding: '3px 10px', borderRadius: 6, background: 'rgba(224,184,120,.14)', color: '#e0b878', fontSize: 11.5 }}>PO_Audit (via pd)</span>
      </div>
    </div>
  )
}

function ConvPanel({ c }) {
  const [done, setDone] = useState(false)
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr auto 1fr', gap: 9, alignItems: 'center' }}>
        <pre style={{ margin: 0, padding: '9px 11px', fontSize: 11, borderRadius: 9, border: `1px solid ${c.border}`, color: c.text, ...mono }}>{`{ "order": {\n   "id": 1822 } }`}</pre>
        <button onClick={() => setDone(true)} style={{ padding: '7px 12px', borderRadius: 8, border: 'none', background: c.accent, color: '#fff', fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>→ XML</button>
        <pre style={{ margin: 0, padding: '9px 11px', fontSize: 11, borderRadius: 9, border: `1px solid ${c.border}`, color: done ? '#b89968' : c.faint, ...mono }}>{done ? `<order>\n  <id>1822</id>\n</order>` : '…'}</pre>
      </div>
      <div style={{ marginTop: 8, fontSize: 11, color: c.faint, textAlign: 'center' }}>XML · JSON · CSV · YAML · XSLT · Markdown — with download</div>
    </div>
  )
}

function DocsPanel({ c }) {
  const rows = [
    ['1. Introduction', 'Purpose, Scope'],
    ['2. Integration Overview', 'Components, Architecture'],
    ['3. Scenarios & Mapping', 'Data flow, Security'],
    ['4. Error Handling', 'Exception subprocess'],
    ['5. Testing', 'Test cases, UAT'],
  ]
  return (
    <div style={{ padding: 14 }}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
        {rows.map(([s, d], i) => (
          <div key={i} style={{ display: 'flex', alignItems: 'center', gap: 9, padding: '6px 11px', borderRadius: 8, border: `1px solid ${c.border}`, background: c.panelBg }}>
            <span style={{ fontSize: 12, fontWeight: 700, color: c.accent, minWidth: 130 }}>{s}</span>
            <span style={{ fontSize: 11.5, color: c.faint }}>{d}</span>
            <span style={{ marginLeft: 'auto', fontSize: 13, color: '#b89968' }}>✓</span>
          </div>
        ))}
      </div>
      <div style={{ marginTop: 9, fontSize: 11, color: c.faint, textAlign: 'center' }}>Auto-filled from your iFlow → exported to Word</div>
    </div>
  )
}

// ════ The four feature chapters ════════════════════════════════════════════
const STORY = [
  { id: 'trace', n: '01', title: 'See what really happened', Panel: TracePanel,
    lead: 'Fire your message at CPI, then read what the tenant actually executed — real payloads at every step, real headers and properties, real failures with error context — mapped back to your iFlow design so you know exactly which step broke and why.' },
  { id: 'trigger', n: '02', title: 'Fire real payloads', Panel: TriggerPanel,
    lead: 'Hit your deployed CPI endpoints directly — OAuth2 or Basic Auth, custom headers — without a sender system or Postman setup.' },
  { id: 'intel', n: '03', title: 'Know what breaks', Panel: IntelPanel,
    lead: 'If I change this script, what stops working? Loaded flows are indexed — shared resources, impact, dead assets, cycles.' },
  { id: 'converter', n: '04', title: 'Convert anything', Panel: ConvPanel,
    lead: 'XML, JSON, CSV, YAML, XSLT transforms and Markdown — convert, pretty-print and download payloads while you work.' },
  { id: 'docs', n: '05', title: 'Generate the spec', Panel: DocsPanel,
    lead: 'Turn an iFlow into a complete Technical Specification — upload screenshots, answer a few questions, and export a Word document in your company template.' },
]

function FeatureGrid({ c, go }) {
  return (
    <section style={{ maxWidth: 1180, margin: '0 auto', padding: '54px 32px 8px' }}>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(440px, 1fr))', gap: 18 }}>
        {STORY.map((item, i) => (
          <motion.div key={item.id}
            initial={{ opacity: 0, y: 36 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-60px' }}
            transition={{ duration: 0.55, delay: (i % 2) * 0.12, ease: [0.2, 0.8, 0.2, 1] }}
            style={{ border: `1px solid ${c.border}`, borderRadius: 16, background: c.cardBg, padding: '22px 22px 0', display: 'flex', flexDirection: 'column' }}>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 12, marginBottom: 8 }}>
              <span style={{ fontSize: 13, fontWeight: 800, color: c.accent, letterSpacing: '.14em' }}>{item.n}</span>
              <h2 style={{ fontSize: 'clamp(22px, 2.2vw, 28px)', fontWeight: 800, margin: 0, letterSpacing: '-.02em', color: c.text }}>{item.title}</h2>
            </div>
            <p style={{ fontSize: 13, color: c.sub, lineHeight: 1.6, margin: '0 0 12px' }}>{item.lead}</p>
            <div style={{ borderRadius: '12px 12px 0 0', overflow: 'hidden', border: `1px solid ${c.border}`, borderBottom: 'none', background: c.panelBg, marginTop: 'auto' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 7, padding: '7px 12px', background: c.panelHd, borderBottom: `1px solid ${c.border}` }}>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#f85149' }}/>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#c89a5b' }}/>
                <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#b89968' }}/>
                <span style={{ marginLeft: 6, fontSize: 10.5, fontWeight: 600, color: c.sub }}>{FEATURES.find(f => f.id === item.id)?.title}</span>
                <button onClick={() => go(item.id)} style={{ marginLeft: 'auto', background: 'none', border: 'none', color: c.accent, fontSize: 11.5, fontWeight: 700, cursor: 'pointer', fontFamily: 'inherit' }}>Open →</button>
              </div>
              <item.Panel c={c}/>
            </div>
          </motion.div>
        ))}
      </div>
    </section>
  )
}

// ════ Workflow diagram (how the tool actually fits) ═══════════════════════
function WorkflowDiagram({ c }) {
  const box = (x, y, w, h, title, sub, icon, color) => (
    <g>
      <rect x={x} y={y} width={w} height={h} rx="11" fill={c.panelBg} stroke={color} strokeWidth="1.4"/>
      <text x={x + w/2} y={y + 26} textAnchor="middle" fontSize="17">{icon}</text>
      <text x={x + w/2} y={y + 46} textAnchor="middle" fontSize="12.5" fontWeight="700" fill={c.text} fontFamily="Inter,system-ui">{title}</text>
      {sub.map((s, i) => (
        <text key={i} x={x + w/2} y={y + 63 + i*14} textAnchor="middle" fontSize="9.5" fill={c.sub} fontFamily="Inter,system-ui">{s}</text>
      ))}
    </g>
  )
  const arrow = (x1, y1, x2, y2, label) => (
    <g>
      <path d={`M ${x1} ${y1} L ${x2} ${y2}`} stroke={c.accent} strokeWidth="1.5" strokeDasharray="5 5" opacity=".65" markerEnd="url(#arr)">
        <animate attributeName="stroke-dashoffset" from="20" to="0" dur="1.2s" repeatCount="indefinite"/>
      </path>
      <text x={(x1+x2)/2} y={(y1+y2)/2 - 8} textAnchor="middle" fontSize="9.5" fill={c.sub} fontFamily="Inter,system-ui">{label}</text>
    </g>
  )
  return (
    <svg viewBox="0 0 680 130" style={{ width: '100%', maxWidth: 680, height: 'auto' }}>
      <defs>
        <marker id="arr" markerWidth="7" markerHeight="7" refX="6" refY="3.5" orient="auto">
          <path d="M0,0 L7,3.5 L0,7 Z" fill={c.accent} opacity=".65"/>
        </marker>
      </defs>
      {box(10, 22, 160, 88, 'Your iFlow ZIPs', ['exported from CPI', 'parsed locally'], '📦', '#c89a5b')}
      {box(260, 22, 160, 88, 'SHIPBRIDGE', ['Simulate · Analyze', 'Convert payloads'], '⚡', c.accent)}
      {box(510, 22, 160, 88, 'SAP CPI Tenant', ['deployed iFlows', 'HTTPS endpoints'], '☁️', '#b89968')}
      {arrow(170, 66, 254, 66, 'upload')}
      {arrow(420, 66, 504, 66, 'Live Trigger · HTTPS')}
    </svg>
  )
}

// ════ Page ════════════════════════════════════════════════════════════════
export default function LandingPage({ onStart, theme, onToggleTheme }) {
  const [ready, setReady] = useState(false)
  useEffect(() => { const t = setTimeout(() => setReady(true), 50); return () => clearTimeout(t) }, [])

  // Lenis smooth scroll — the single biggest "premium feel" upgrade.
  useEffect(() => {
    const lenis = new Lenis({ duration: 1.15, easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)), smoothWheel: true })
    let raf
    const loop = (time) => { lenis.raf(time); raf = requestAnimationFrame(loop) }
    raf = requestAnimationFrame(loop)
    return () => { cancelAnimationFrame(raf); lenis.destroy() }
  }, [])
  const c = PALETTES[theme] || PALETTES.dark
  const { scrollY } = useScroll()
  const go = (id) => { playClick(); onStart(id) }

  return (
    <div style={{ background: c.bg, color: c.text, fontFamily: 'Inter, system-ui, sans-serif', transition: 'background .25s' }}>
      <style>{`
        @keyframes fade-up { from { opacity: 0; transform: translateY(16px) } to { opacity: 1; transform: none } }
        @keyframes bounce-y { 0%,100% { transform: translateY(0) } 50% { transform: translateY(6px) } }
        @keyframes bob { 0%,100% { transform: translateY(0) } 50% { transform: translateY(-6px) } }
        .lp-nav-link { background: none; border: none; color: rgba(232,236,244,.72); font-size: 13.5px; font-weight: 500;
          cursor: pointer; font-family: inherit; padding: 7px 12px; border-radius: 7px; transition: color .15s, background .15s; }
        .lp-nav-link:hover { color: #fff; background: rgba(255,255,255,.07); }
        .lp-card { transition: transform .18s, border-color .18s, box-shadow .18s; cursor: pointer; }
        .lp-card:hover { transform: translateY(-4px); border-color: ${c.accent}66 !important; box-shadow: 0 10px 30px rgba(31,111,235,.14); }
        .lp-card:hover .lp-icon { animation: bob 1.2s ease-in-out infinite; }
        .lp-icon { display: inline-block; }
        .lp-cta-primary { transition: transform .16s, box-shadow .16s; }
        .lp-cta-primary:hover { transform: translateY(-2px); box-shadow: 0 10px 28px rgba(217,160,102,.42) !important; }
        .lp-cta-outline { transition: all .16s; }
        .lp-cta-outline:hover { border-color: ${c.accent} !important; background: ${c.accent}1a !important; transform: translateY(-2px); }
      `}</style>

      {/* ── HERO: dark cinematic band with the 3D pipeline ── */}
      <section style={{ position: 'relative', height: '100vh', minHeight: 620, background: 'radial-gradient(ellipse 90% 70% at 50% 30%, #2a2012 0%, #14110d 65%)', overflow: 'hidden' }}>
        <Suspense fallback={null}>
          <PipelineHero scrollMV={scrollY}/>
        </Suspense>

        {/* top bar (always white over the dark band) */}
        <header style={{ position: 'relative', zIndex: 2, display: 'flex', alignItems: 'center', justifyContent: 'space-between', padding: '18px 38px', maxWidth: 1180, margin: '0 auto' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <ShipbridgeMark size={26} color="#d9a066"/>
            <ShipbridgeLogo height={17} color="#f0e6d8" accent="#d9a066"/>
          </div>
          <nav style={{ display: 'flex', alignItems: 'center', gap: 2 }}>
            <button className="lp-nav-link" onClick={() => go('trace')}>Real Trace</button>
            <button className="lp-nav-link" onClick={() => go('trigger')}>Live Trigger</button>
            <button className="lp-nav-link" onClick={() => go('intel')}>Intelligence</button>
            <button className="lp-nav-link" onClick={() => go('converter')}>Converter</button>
            <button className="lp-nav-link" onClick={() => go('docs')}>Documentation</button>
            <button onClick={onToggleTheme} title="Toggle app theme" style={{ marginLeft: 10, padding: '6px 11px', borderRadius: 7, border: '1px solid rgba(255,255,255,.22)', background: 'transparent', color: 'rgba(232,236,244,.8)', cursor: 'pointer', fontSize: 13, fontFamily: 'inherit' }}>
              {theme === 'dark' ? '☀' : '☾'}
            </button>
          </nav>
        </header>

        {/* hero copy */}
        <div style={{ position: 'relative', zIndex: 2, textAlign: 'center', marginTop: 'clamp(40px, 11vh, 130px)', padding: '0 24px' }}>
          <h1 style={{ fontSize: 'clamp(32px, 4.6vw, 58px)', fontWeight: 800, lineHeight: 1.08, margin: 0, letterSpacing: '-.025em', color: '#fff', animation: ready ? 'fade-up .7s both' : 'none' }}>
            See what your iFlow<br/>actually did.
          </h1>
          <p style={{ fontSize: 16, color: 'rgba(232,236,244,.66)', maxWidth: 520, margin: '18px auto 0', lineHeight: 1.65, animation: ready ? 'fade-up .7s .12s both' : 'none' }}>
            A developer workspace for SAP CPI — reads real execution traces from your tenant, maps every step to your iFlow design, and turns the result into reports, specs, and impact analysis.
          </p>
          <div style={{ display: 'flex', gap: 12, justifyContent: 'center', marginTop: 28, animation: ready ? 'fade-up .7s .22s both' : 'none' }}>
            <button className="lp-cta-primary" onClick={() => go('trace')} style={{ display: 'inline-flex', alignItems: 'center', gap: 9, padding: '13px 26px', borderRadius: 11, border: 'none', cursor: 'pointer', fontFamily: 'inherit', background: 'linear-gradient(135deg,#b8854d,#d9a066)', color: '#fff', fontSize: 14.5, fontWeight: 700, boxShadow: '0 6px 20px rgba(217,160,102,.3)' }}>
              <span style={{ fontSize: 16 }}>🛰</span> Read a real trace
            </button>
            <button className="lp-cta-outline" onClick={() => go('trigger')} style={{ display: 'inline-flex', alignItems: 'center', gap: 8, padding: '13px 24px', borderRadius: 11, border: '1px solid rgba(240,230,216,.35)', cursor: 'pointer', fontFamily: 'inherit', background: 'transparent', color: '#f0e6d8', fontSize: 14.5, fontWeight: 600 }}>
              Fire a payload <span style={{ fontSize: 15 }}>→</span>
            </button>
          </div>
        </div>

        {/* scroll hint */}
        <div style={{ position: 'absolute', bottom: 28, left: '50%', transform: 'translateX(-50%)', zIndex: 2, display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8 }}>
          <span style={{ color: 'rgba(232,236,244,.75)', fontSize: 15, fontWeight: 600, letterSpacing: '.08em' }}>SCROLL</span>
          <span style={{
            display: 'flex', alignItems: 'center', justifyContent: 'center',
            width: 38, height: 38, borderRadius: '50%', border: '1.5px solid rgba(232,236,244,.35)',
            color: 'rgba(232,236,244,.85)', fontSize: 18, animation: 'bounce-y 1.6s infinite',
          }}>↓</span>
        </div>
      </section>

      {/* ── ALL FOUR FEATURES, ONE PAGE ── */}
      <FeatureGrid c={c} go={go}/>

      {/* ── GIANT STATEMENT BAND ── */}
      <section style={{ padding: 'clamp(60px, 10vh, 110px) 36px', textAlign: 'center', overflow: 'hidden' }}>
        {['Upload.', 'Trace.', 'Ship.'].map((word, i) => (
          <motion.div key={word}
            initial={{ opacity: 0, y: 60 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: '-80px' }}
            transition={{ duration: 0.65, delay: i * 0.14, ease: [0.2, 0.8, 0.2, 1] }}
            style={{
              fontSize: 'clamp(64px, 11vw, 150px)', fontWeight: 850, lineHeight: 0.98,
              letterSpacing: '-.04em',
              color: i === 1 ? c.accent : c.text,
              WebkitTextStroke: i === 2 ? `2px ${c.text}` : 'none',
              ...(i === 2 ? { color: 'transparent' } : {}),
            }}>
            {word}
          </motion.div>
        ))}
        <motion.p
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          transition={{ duration: 0.6, delay: 0.5 }}
          style={{ fontSize: 15, color: c.sub, margin: '26px auto 0', maxWidth: 460, lineHeight: 1.65 }}>
          The CPI loop without the redeploy. Know what your flow does before the tenant does.
        </motion.p>
      </section>

      {/* ── WHAT IT IS + DIAGRAM ── */}
      <section style={{ maxWidth: 1100, margin: '0 auto', padding: '10px 36px 56px' }}>
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 30, alignItems: 'center' }}>
          <div>
            <h2 style={{ fontSize: 21, fontWeight: 760, margin: '0 0 11px' }}>What is SHIPBRIDGE?</h2>
            <p style={{ fontSize: 13.5, color: c.sub, lineHeight: 1.7, margin: 0 }}>
              CPI development means exporting, deploying and re-testing in long loops.
              SHIPBRIDGE shortens that loop: upload your iFlow ZIPs and trace how each step
              changes the message before you redeploy. Fire real payloads at deployed endpoints
              without a sender system. Then map the landscape — which flows share a script,
              what breaks if you change it, what's dead, what loops.
            </p>
            <p style={{ fontSize: 12, color: c.faint, lineHeight: 1.6, margin: '10px 0 0' }}>
              Everything is parsed locally from your ZIPs. Groovy and mapping steps are AI-analyzed
              and clearly marked as predictions — this is a developer tool, not a CPI runtime clone.
            </p>
          </div>
          <div><WorkflowDiagram c={c}/></div>
        </div>

        {/* quick-nav cards */}
        <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))', gap: 12, marginTop: 38, textAlign: 'left' }}>
          {FEATURES.map(f => (
            <div key={f.id} className="lp-card" onClick={() => go(f.id)} style={{ border: `1px solid ${c.border}`, borderRadius: 12, padding: '16px 18px', background: c.cardBg }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: 9, marginBottom: 7 }}>
                <span className="lp-icon" style={{ fontSize: 18 }}>{f.icon}</span>
                <span style={{ fontWeight: 650, fontSize: 14 }}>{f.title}</span>
              </div>
              <p style={{ fontSize: 12.5, color: c.sub, lineHeight: 1.55, margin: 0 }}>{f.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* ── FINAL CTA BAND ── */}
      <section style={{ background: 'linear-gradient(135deg, #2a2012, #14110d)', padding: '46px 36px', textAlign: 'center' }}>
        <h2 style={{ fontSize: 'clamp(22px, 2.6vw, 30px)', fontWeight: 780, margin: 0, color: '#fff', letterSpacing: '-.02em' }}>
          Stop redeploying to find out.
        </h2>
        <p style={{ fontSize: 14, color: 'rgba(232,236,244,.62)', margin: '10px 0 22px' }}>Connect your tenant and read your first real trace in under a minute.</p>
        <button className="lp-cta" onClick={() => go('trace')} style={{ padding: '12px 26px', borderRadius: 10, border: 'none', cursor: 'pointer', fontFamily: 'inherit', background: '#c08a4d', color: '#fff', fontSize: 14.5, fontWeight: 700 }}>
          Open Real Trace →
        </button>
      </section>
    </div>
  )
}
