import { useState } from 'react'

const ADAPTER_ICONS = {
  HCIOData: '🔷', OData: '🔷', ProcessDirect: '⇄',
  HTTP: '🌐', HTTPS: '🔒', SOAP: '📨', SFTP: '📁',
  JMS: '📬', RFC: '🔌', IDOC: '📄', ExternalCall: '🌐',
  default: '🔌'
}

const PROTOCOL_LABELS = {
  'OData V4': 'SAP OData V4', 'OData V2': 'SAP OData V2',
  ProcessDirect: 'SAP ProcessDirect', HTTP: 'HTTP/HTTPS',
  SOAP: 'SOAP/WebService', SFTP: 'SFTP File Transfer'
}

export default function AdapterPanel({ step, onSaveMock, onRunWithMock }) {
  const cfg = step.config || {}
  const adapterType = cfg.adapterType || cfg.ComponentType || 'HTTP'
  const icon = ADAPTER_ICONS[adapterType] || ADAPTER_ICONS.default
  const protocol = cfg.protocol || cfg.MessageProtocol || ''
  const address  = cfg.address  || ''
  const operation = cfg.operation || ''
  const auth     = cfg.authMethod || cfg.authenticationMethod || ''
  const alias    = cfg.alias || ''
  const fields   = cfg.fields || ''
  const query    = cfg.queryOptions || ''
  const resource = cfg.resourcePath || cfg.batchEntities || ''
  const system   = cfg.system || ''
  const needsMock = step.kind === 'ExternalCall' || step.kind === 'ContentEnricher'

  const savedMock = (() => { try { return JSON.parse(localStorage.getItem('tf_mocks')||'{}')[step.id] || '' } catch { return '' } })()
  const [mockValue, setMockValue] = useState(cfg._mockResponse || savedMock)
  const [mockSaved, setMockSaved] = useState(!!(cfg._mockResponse || savedMock))

  function saveMock() {
    step.config._mockResponse = mockValue
    setMockSaved(true)
    onSaveMock && onSaveMock(mockValue)
  }

  function clearMock() {
    delete step.config._mockResponse
    setMockValue('')
    setMockSaved(false)
    onSaveMock && onSaveMock(null)
  }

  const MOCK_SAMPLES = {
    HCIOData: `<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom" xmlns:m="http://schemas.microsoft.com/ado/2007/08/dataservices/metadata" xmlns:d="http://schemas.microsoft.com/ado/2007/08/dataservices">
  <entry>
    <content type="application/xml">
      <m:properties>
        <d:PurchaseOrder>4500001234</d:PurchaseOrder>
        <d:PurchaseOrderType>NB</d:PurchaseOrderType>
        <d:CompanyCode>1000</d:CompanyCode>
        <d:Supplier>0000100001</d:Supplier>
      </m:properties>
    </content>
  </entry>
</feed>`,
    ProcessDirect: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Status>SUCCESS</Status>
  <Code>200</Code>
</Response>`,
    default: `<?xml version="1.0" encoding="UTF-8"?>
<Response>
  <Status>SUCCESS</Status>
  <Data></Data>
</Response>`
  }

  return (
    <div>
      {/* Adapter Info Card */}
      <div style={{ background: 'var(--bg)', border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden', marginBottom: 14 }}>
        {/* Header */}
        <div style={{ padding: '10px 14px', background: 'var(--bg3)', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', gap: 10 }}>
          <span style={{ fontSize: 22 }}>{icon}</span>
          <div>
            <div style={{ fontWeight: 700, fontSize: 14, color: 'var(--text)' }}>
              {PROTOCOL_LABELS[protocol] || protocol || adapterType} Adapter
            </div>
            {system && <div style={{ fontSize: 12, color: 'var(--text3)' }}>Connected to: <strong style={{ color: 'var(--text2)' }}>{system}</strong></div>}
          </div>
          <div style={{ marginLeft: 'auto' }}>
            {auth && <span style={{ fontSize: 11, padding: '2px 8px', borderRadius: 4, background: 'var(--blue-bg)', color: 'var(--blue)', border: '1px solid rgba(88,166,255,.2)' }}>🔒 {auth}</span>}
          </div>
        </div>

        {/* Properties table */}
        <table style={{ width: '100%', borderCollapse: 'collapse', fontSize: 13 }}>
          <tbody>
            {[
              { label: 'Endpoint / Address', value: address },
              { label: 'Operation', value: operation },
              { label: 'Protocol', value: protocol },
              { label: 'Credential Alias', value: alias },
              { label: 'Resource / Entity', value: resource },
              { label: 'Query Options', value: query },
              { label: 'Fields', value: fields?.slice(0, 120) + (fields?.length > 120 ? '…' : '') },
            ].filter(r => r.value).map((row, i) => (
              <tr key={i} style={{ borderBottom: '1px solid var(--border)' }}>
                <td style={{ padding: '7px 14px', color: 'var(--text3)', fontWeight: 500, width: '35%', whiteSpace: 'nowrap' }}>{row.label}</td>
                <td style={{ padding: '7px 14px', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: 'var(--text)', wordBreak: 'break-all' }}>{row.value}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Mock Response Section */}
      {needsMock && (
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 10 }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: 13, fontWeight: 700, color: 'var(--text)', marginBottom: 2 }}>
                Mock API Response
                {mockSaved && <span style={{ marginLeft: 8, fontSize: 11, padding: '2px 6px', borderRadius: 4, background: 'var(--green-bg)', color: 'var(--green)', border: '1px solid rgba(63,185,80,.25)' }}>✓ Mock active</span>}
              </p>
              <p style={{ fontSize: 12, color: 'var(--text3)' }}>
                This step calls an external API at runtime. Paste what the API would return and the simulator will use it as the response.
              </p>
            </div>
          </div>

          {/* Quick sample buttons */}
          <div style={{ display: 'flex', gap: 6, marginBottom: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: 'var(--text3)', alignSelf: 'center' }}>Use sample:</span>
            {Object.entries(MOCK_SAMPLES).filter(([k]) => k !== 'default').map(([k, v]) => (
              <button key={k} className="btn btn-ghost btn-sm" style={{ fontSize: 11 }}
                onClick={() => setMockValue(v)}>
                {k}
              </button>
            ))}
            <button className="btn btn-ghost btn-sm" style={{ fontSize: 11 }}
              onClick={() => setMockValue(MOCK_SAMPLES.default)}>
              Generic
            </button>
          </div>

          <div style={{ position: 'relative' }}>
            <textarea
              value={mockValue}
              onChange={e => { setMockValue(e.target.value); setMockSaved(false) }}
              rows={10}
              placeholder={`Paste the XML/JSON response this ${adapterType} API would return…\n\nExample for OData GET:\n<?xml version="1.0"?>\n<feed>...</feed>\n\nExample for OData POST/batch:\n{"d":{"PurchaseOrder":"4500001234"}}`}
              style={{
                width: '100%', background: 'var(--bg)', border: `1px solid ${mockSaved ? 'var(--green)' : 'var(--border)'}`,
                borderRadius: 6, padding: '10px 12px', fontFamily: 'JetBrains Mono, monospace',
                fontSize: 12, color: 'var(--text)', lineHeight: 1.6, resize: 'vertical',
                boxShadow: mockSaved ? '0 0 0 3px rgba(63,185,80,.1)' : 'none', transition: 'all .15s'
              }}
            />
            <span style={{ position: 'absolute', bottom: 8, right: 10, fontSize: 11, color: 'var(--text3)', fontFamily: 'monospace' }}>
              {mockValue.split('\n').length} lines
            </span>
          </div>

          <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center' }}>
            <button className="btn btn-success" onClick={saveMock} disabled={!mockValue.trim()}>
              ✓ Apply mock response
            </button>
            {onRunWithMock && mockSaved && (
              <button className="btn btn-primary" onClick={onRunWithMock}>
                ▶ Re-run simulation
              </button>
            )}
            {mockSaved && (
              <button className="btn btn-ghost btn-sm" onClick={clearMock} style={{ color: 'var(--red)', fontSize: 12 }}>
                ✕ Clear mock
              </button>
            )}
            <span style={{ fontSize: 12, color: 'var(--text3)', marginLeft: 4 }}>
              {mockSaved ? '✓ Mock will be used in next simulation run' : mockValue ? '● unsaved' : 'No mock — step will pass through'}
            </span>
          </div>
        </div>
      )}
    </div>
  )
}
