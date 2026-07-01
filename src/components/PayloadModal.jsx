import { useState } from 'react'

export default function PayloadModal({ payload, onSave, onClose }) {
  const [value, setValue] = useState(payload)

  const SAMPLES = [
    { label: 'Standard Order', xml: `<?xml version="1.0" encoding="UTF-8"?>
<SalesOrder>
  <Header>
    <OrderNumber>SO-2024-00123</OrderNumber>
    <OrderType>STANDARD</OrderType>
    <CustomerID>CUST-10045</CustomerID>
    <SalesOrganization>1000</SalesOrganization>
    <TotalAmount>2850.00</TotalAmount>
    <Currency>USD</Currency>
    <OrderDate>2024-04-28</OrderDate>
    <RequestedDelivery>2024-05-10</RequestedDelivery>
  </Header>
  <Items>
    <Item>
      <LineNumber>10</LineNumber>
      <ProductCode>MAT-WIDGET-A</ProductCode>
      <Quantity>10</Quantity>
      <UnitPrice>185.00</UnitPrice>
    </Item>
  </Items>
</SalesOrder>` },
    { label: 'High Value RUSH', xml: `<?xml version="1.0" encoding="UTF-8"?>
<SalesOrder>
  <Header>
    <OrderNumber>SO-2024-00456</OrderNumber>
    <OrderType>RUSH</OrderType>
    <CustomerID>CUST-20001</CustomerID>
    <SalesOrganization>2000</SalesOrganization>
    <TotalAmount>18500.00</TotalAmount>
    <Currency>EUR</Currency>
    <OrderDate>2024-04-28</OrderDate>
  </Header>
  <Items>
    <Item>
      <LineNumber>10</LineNumber>
      <ProductCode>MAT-PREMIUM-X</ProductCode>
      <Quantity>50</Quantity>
      <UnitPrice>370.00</UnitPrice>
    </Item>
  </Items>
</SalesOrder>` },
    { label: 'Invalid Type', xml: `<?xml version="1.0" encoding="UTF-8"?>
<SalesOrder>
  <Header>
    <OrderNumber>SO-2024-00789</OrderNumber>
    <OrderType>INVALID_TYPE</OrderType>
    <CustomerID>CUST-30099</CustomerID>
    <TotalAmount>750.00</TotalAmount>
    <Currency>USD</Currency>
  </Header>
  <Items>
    <Item><ProductCode>MAT-001</ProductCode><Quantity>3</Quantity><UnitPrice>250.00</UnitPrice></Item>
  </Items>
</SalesOrder>` },
    { label: 'Empty JSON', xml: `{
  "order": {
    "id": "ORD-001",
    "customer": "ACME",
    "amount": 1500,
    "items": []
  }
}` }
  ]

  function formatXML() {
    try {
      const parser = new DOMParser()
      const xmlDoc = parser.parseFromString(value, 'text/xml')
      const s = new XMLSerializer()
      // Basic indent
      const lines = s.serializeToString(xmlDoc).split('><')
      setValue(lines.join('>\n<'))
    } catch {}
  }

  return (
    <div className="modal-backdrop payload-modal" onClick={onClose}>
      <div className="modal" style={{ maxWidth: 900, width: '95vw', padding: 0 }} onClick={e=>e.stopPropagation()}>
        <div style={{ padding: '16px 20px', borderBottom: '1px solid var(--border)', display: 'flex', alignItems: 'center', justifyContent: 'space-between', background: 'var(--bg3)' }}>
          <div>
            <div style={{ fontWeight: 700, fontSize: 15 }}>Payload Editor</div>
            <div style={{ fontSize: 12, color: 'var(--text3)', marginTop: 2 }}>Edit your entry payload — XML or JSON</div>
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn btn-ghost btn-sm" onClick={formatXML}>Format XML</button>
            <button className="btn btn-ghost btn-sm" onClick={onClose}>✕ Close</button>
          </div>
        </div>

        <div style={{ display: 'grid', gridTemplateColumns: '160px 1fr', height: 500 }}>
          {/* Samples sidebar */}
          <div style={{ borderRight: '1px solid var(--border)', background: 'var(--bg3)', overflow: 'auto' }}>
            <div style={{ padding: '10px 12px', fontSize: 11, fontWeight: 600, color: 'var(--text3)', letterSpacing: '.06em', textTransform: 'uppercase' }}>
              Samples
            </div>
            {SAMPLES.map(s => (
              <div key={s.label}
                onClick={() => setValue(s.xml)}
                style={{ padding: '8px 12px', cursor: 'pointer', fontSize: 13, borderTop: '1px solid var(--border)', color: 'var(--text2)', transition: 'all .1s' }}
                onMouseEnter={e => { e.target.style.background='var(--bg4)'; e.target.style.color='var(--text)' }}
                onMouseLeave={e => { e.target.style.background=''; e.target.style.color='var(--text2)' }}
              >
                {s.label}
              </div>
            ))}
          </div>
          {/* Editor */}
          <textarea
            value={value}
            onChange={e => setValue(e.target.value)}
            style={{ width: '100%', height: '100%', background: 'var(--bg)', border: 'none', padding: '14px 16px', fontFamily: 'JetBrains Mono, monospace', fontSize: 12, color: 'var(--text)', lineHeight: 1.6, resize: 'none' }}
          />
        </div>

        <div style={{ padding: '12px 20px', borderTop: '1px solid var(--border)', display: 'flex', justifyContent: 'flex-end', gap: 8, background: 'var(--bg3)' }}>
          <div style={{ flex: 1, fontSize: 12, color: 'var(--text3)', alignSelf: 'center' }}>
            {value.length} chars  *  {value.split('\n').length} lines
          </div>
          <button className="btn btn-ghost" onClick={onClose}>Cancel</button>
          <button className="btn btn-primary" onClick={() => { onSave(value); onClose() }}>Apply Payload</button>
        </div>
      </div>
    </div>
  )
}
