// Fiori-style left sidebar. Real features, mockup visual language.
import { ShipbridgeMark } from './ShipbridgeLogo.jsx'
const ICONS = {
  simulator: <><rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/></>,
  trigger:   <><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></>,
  intel:     <><path d="M9 18h6"/><path d="M10 22h4"/><path d="M12 2a7 7 0 0 0-4 12.7c.5.5.8 1.1.9 1.8h6.2c.1-.7.4-1.3.9-1.8A7 7 0 0 0 12 2z"/></>,
  converter: <><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></>,
  checkpoint:<><circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15 15"/></>,
  docs:      <><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="8" y1="13" x2="16" y2="13"/><line x1="8" y1="17" x2="16" y2="17"/></>,
  trace:     <><circle cx="12" cy="12" r="3"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="11"/><line x1="12" y1="1" x2="12" y2="4"/></>,
}

export default function Sidebar({ pages, page, setPage, onHome, theme, onToggleTheme, registryCount, cpBadge }) {
  return (
    <aside style={{
      width: 220, flexShrink: 0, background: 'var(--bg2)', borderRight: '1px solid var(--border)',
      display: 'flex', flexDirection: 'column', height: '100vh', position: 'sticky', top: 0,
    }}>
      {/* Brand + back */}
      <div style={{ display: 'flex', alignItems: 'center', borderBottom: '1px solid var(--border)' }}>
        <button onClick={onHome} title="Back to home" style={{
          padding: '16px 12px 16px 16px', border: 'none', background: 'transparent', cursor: 'pointer',
          color: 'var(--text3)', display: 'flex', alignItems: 'center',
        }}
          onMouseEnter={e=>e.currentTarget.style.color='var(--text)'}
          onMouseLeave={e=>e.currentTarget.style.color='var(--text3)'}>
          <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><line x1="19" y1="12" x2="5" y2="12"/><polyline points="12 19 5 12 12 5"/></svg>
        </button>
        <button onClick={onHome} title="Home" style={{
          display: 'flex', alignItems: 'center', gap: 10, padding: '16px 18px 16px 0', border: 'none',
          background: 'transparent', cursor: 'pointer', flex: 1, textAlign: 'left',
        }}>
          <div style={{ width: 30, height: 30, borderRadius: 8, background: 'var(--bg3)', border: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'center', flexShrink: 0 }}>
            <ShipbridgeMark size={18}/>
          </div>
          <div style={{ lineHeight: 1.15 }}>
            <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--text)', letterSpacing: '.12em' }}>SHIPBRIDGE</div>
            <div style={{ fontSize: 10, color: 'var(--text3)', letterSpacing: '.04em' }}>CPI DEV TOOLS</div>
          </div>
        </button>
      </div>

      {/* Nav */}
      <nav style={{ padding: '12px 10px', flex: 1, display: 'flex', flexDirection: 'column', gap: 2 }}>
        <div style={{ fontSize: 10, fontWeight: 600, color: 'var(--text3)', letterSpacing: '.08em', padding: '8px 10px 4px' }}>WORKSPACE</div>
        {pages.map(p => {
          const active = page === p.id
          return (
            <button key={p.id} onClick={() => setPage(p.id)} style={{
              display: 'flex', alignItems: 'center', gap: 11, padding: '9px 11px', borderRadius: 8,
              border: 'none', cursor: 'pointer', width: '100%', textAlign: 'left', fontFamily: 'inherit',
              fontSize: 14, fontWeight: active ? 600 : 500,
              background: active ? 'var(--blue-bg)' : 'transparent',
              color: active ? 'var(--blue)' : 'var(--text2)',
              transition: 'background .12s, color .12s', position: 'relative',
            }}
              onMouseEnter={e => { if (!active) e.currentTarget.style.background = 'var(--bg3)' }}
              onMouseLeave={e => { if (!active) e.currentTarget.style.background = 'transparent' }}>
              {active && <span style={{ position: 'absolute', left: 0, top: 8, bottom: 8, width: 3, borderRadius: 3, background: 'var(--blue)' }} />}
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">{ICONS[p.id]}</svg>
              <span style={{ flex: 1 }}>{p.label}</span>
              {p.id === 'checkpoint' && cpBadge > 0 && (
                <span style={{ fontSize: 11, fontWeight: 700, minWidth: 18, height: 18, borderRadius: 9, background: 'var(--red)', color: '#fff', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '0 5px' }}>{cpBadge}</span>
              )}
            </button>
          )
        })}
      </nav>

      {/* Footer: status + theme */}
      <div style={{ borderTop: '1px solid var(--border)', padding: '12px 14px', display: 'flex', flexDirection: 'column', gap: 10 }}>
        {registryCount > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 12, color: 'var(--text3)' }}>
            <span style={{ width: 7, height: 7, borderRadius: '50%', background: 'var(--green)', display: 'inline-block' }} />
            {registryCount} iFlow{registryCount !== 1 ? 's' : ''} loaded
          </div>
        )}
        <button onClick={onToggleTheme} title={theme === 'dark' ? 'Light mode' : 'Dark mode'} style={{
          display: 'flex', alignItems: 'center', gap: 8, padding: '7px 9px', borderRadius: 8,
          border: '1px solid var(--border)', background: 'var(--bg3)', color: 'var(--text2)',
          cursor: 'pointer', fontFamily: 'inherit', fontSize: 13, width: '100%',
        }}>
          {theme === 'dark'
            ? <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/></svg>
            : <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/></svg>}
          {theme === 'dark' ? 'Light mode' : 'Dark mode'}
        </button>
      </div>
    </aside>
  )
}
