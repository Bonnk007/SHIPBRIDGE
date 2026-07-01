import { describe, it, expect } from 'vitest'
import { execStep, buildFlowTrace, diffExchange, cloneEx } from '../lib/simulator.js'
import { parseCMTable, normalizePDAddress } from '../lib/parser.js'

// ── parseCMTable tests ─────────────────────────────────────────────────────
describe('parseCMTable', () => {
  it('parses constant header row', () => {
    const xml = `<row><cell id="Action">Create</cell><cell id="Name">X-Env</cell><cell id="Type">constant</cell><cell id="Value">PROD</cell></row>`
    const rows = parseCMTable(xml)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({ name: 'X-Env', value: 'PROD', type: 'constant', action: 'create' })
  })

  it('parses XPath property row', () => {
    const xml = `<row><cell id="Action">Create</cell><cell id="Name">orderId</cell><cell id="Type">XPath</cell><cell id="Value">//Order/Id</cell></row>`
    const rows = parseCMTable(xml)
    expect(rows[0]).toMatchObject({ name: 'orderId', type: 'xpath', xpath: '//Order/Id' })
  })

  it('returns empty array for empty input', () => {
    expect(parseCMTable('')).toEqual([])
    expect(parseCMTable(null)).toEqual([])
  })
})

// ── normalizePDAddress tests ───────────────────────────────────────────────
describe('normalizePDAddress', () => {
  it('normalizes various PD address formats', () => {
    expect(normalizePDAddress('pd://OrderProcess')).toBe('pd://OrderProcess')
    expect(normalizePDAddress('pd:/OrderProcess')).toBe('pd:/OrderProcess')
    expect(normalizePDAddress('/OrderProcess')).toBe('pd://OrderProcess')
    expect(normalizePDAddress('OrderProcess')).toBe('pd://OrderProcess')
    expect(normalizePDAddress('')).toBe('')
  })
})

// ── Base exchange ──────────────────────────────────────────────────────────
function baseEx(body = '<root/>', headers = {}, props = {}) {
  return { body, headers: { ...headers }, properties: { ...props } }
}

// ── ContentModifier tests ──────────────────────────────────────────────────
describe('execStep - ContentModifier', () => {
  const step = (headers = [], properties = [], bodyConfig = null) => ({
    id: 'cm1', name: 'CM', kind: 'ContentModifier',
    config: { headers, properties, bodyConfig }
  })

  it('sets a constant header', () => {
    const s = step([{ name: 'X-Env', value: 'PROD', type: 'constant', action: 'create' }])
    const { exchange, status } = execStep(s, baseEx(), [])
    expect(status).toBe('ok')
    expect(exchange.headers['X-Env']).toBe('PROD')
  })

  it('sets a constant property', () => {
    const s = step([], [{ name: 'env', value: 'test', type: 'constant', action: 'create' }])
    const { exchange } = execStep(s, baseEx(), [])
    expect(exchange.properties['env']).toBe('test')
  })

  it('extracts XPath from XML body into property', () => {
    const s = step([], [{ name: 'orderId', type: 'xpath', xpath: '//Order/Id', value: '//Order/Id', action: 'create' }])
    const ex = baseEx('<Order><Id>ORD-123</Id></Order>')
    const { exchange } = execStep(s, ex, [])
    expect(exchange.properties['orderId']).toBe('ORD-123')
  })

  it('resolves ${property.X} expression in header', () => {
    const s = step([{ name: 'X-OrderId', value: '${property.orderId}', type: 'expression', action: 'create' }])
    const ex = baseEx('<root/>', {}, { orderId: 'ORD-999' })
    const { exchange } = execStep(s, ex, [])
    expect(exchange.headers['X-OrderId']).toBe('ORD-999')
  })

  it('deletes a header', () => {
    const s = step([{ name: 'X-Old', value: '', type: 'constant', action: 'delete' }])
    const ex = baseEx('<root/>', { 'X-Old': 'value' })
    const { exchange } = execStep(s, ex, [])
    expect(exchange.headers['X-Old']).toBeUndefined()
  })
})

// ── Router tests ───────────────────────────────────────────────────────────
describe('execStep - Router', () => {
  const routerStep = { id: 'r1', name: 'Router', kind: 'Router', config: {} }
  const edges = [
    { source: 'r1', target: 'urgent', condition: "${property.priority} == 'URGENT'", name: 'Urgent' },
    { source: 'r1', target: 'normal', condition: 'default', name: 'Normal' }
  ]

  it('takes URGENT branch when priority=URGENT', () => {
    const ex = baseEx('<root/>', {}, { priority: 'URGENT' })
    const { nextTarget } = execStep(routerStep, ex, edges)
    expect(nextTarget).toBe('urgent')
  })

  it('takes default branch when condition does not match', () => {
    const ex = baseEx('<root/>', {}, { priority: 'LOW' })
    const { nextTarget } = execStep(routerStep, ex, edges)
    expect(nextTarget).toBe('normal')
  })

  it('evaluates != correctly', () => {
    const e = [
      { source: 'r1', target: 'a', condition: "${property.status} != 'OK'", name: 'NotOk' },
      { source: 'r1', target: 'b', condition: 'default', name: 'Default' }
    ]
    expect(execStep(routerStep, baseEx('<root/>', {}, { status: 'FAIL' }), e).nextTarget).toBe('a')
    expect(execStep(routerStep, baseEx('<root/>', {}, { status: 'OK' }), e).nextTarget).toBe('b')
  })

  it('evaluates contains', () => {
    const e = [
      { source: 'r1', target: 'a', condition: "${property.msg} contains 'err'", name: 'HasErr' },
      { source: 'r1', target: 'b', condition: 'default', name: 'Default' }
    ]
    expect(execStep(routerStep, baseEx('<root/>', {}, { msg: 'an error here' }), e).nextTarget).toBe('a')
    expect(execStep(routerStep, baseEx('<root/>', {}, { msg: 'all good' }), e).nextTarget).toBe('b')
  })

  it('evaluates and / or combinations', () => {
    const andEdge = [
      { source: 'r1', target: 'a', condition: "${property.a} == '1' and ${property.b} == '2'", name: 'Both' },
      { source: 'r1', target: 'b', condition: 'default', name: 'Default' }
    ]
    expect(execStep(routerStep, baseEx('<root/>', {}, { a: '1', b: '2' }), andEdge).nextTarget).toBe('a')
    expect(execStep(routerStep, baseEx('<root/>', {}, { a: '1', b: '9' }), andEdge).nextTarget).toBe('b')

    const orEdge = [
      { source: 'r1', target: 'a', condition: "${property.a} == '1' or ${property.b} == '2'", name: 'Either' },
      { source: 'r1', target: 'b', condition: 'default', name: 'Default' }
    ]
    expect(execStep(routerStep, baseEx('<root/>', {}, { a: '9', b: '2' }), orEdge).nextTarget).toBe('a')
    expect(execStep(routerStep, baseEx('<root/>', {}, { a: '9', b: '9' }), orEdge).nextTarget).toBe('b')
  })

  it('does not execute injected JavaScript in conditions', () => {
    // A malicious iFlow condition must never run JS — it should just not match.
    globalThis.__pwned = false
    const e = [
      { source: 'r1', target: 'a', condition: "globalThis.__pwned = true", name: 'Evil' },
      { source: 'r1', target: 'b', condition: 'default', name: 'Default' }
    ]
    const { nextTarget } = execStep(routerStep, baseEx('<root/>', {}, {}), e)
    expect(globalThis.__pwned).toBe(false)
    expect(nextTarget).toBe('b')
    delete globalThis.__pwned
  })
})

// ── Filter tests ───────────────────────────────────────────────────────────
describe('execStep - Filter', () => {
  it('stops message when condition is false', () => {
    const s = { id: 'f1', name: 'Filter', kind: 'Filter', config: { condition: "${property.valid} == 'true'" } }
    const ex = baseEx('<root/>', {}, { valid: 'false' })
    const { status, nextTarget } = execStep(s, ex, [{ target: 'next' }])
    expect(status).toBe('warning')
    expect(nextTarget).toBeNull()
  })

  it('passes when condition is true', () => {
    const s = { id: 'f1', name: 'Filter', kind: 'Filter', config: { condition: "${property.valid} == 'true'" } }
    const ex = baseEx('<root/>', {}, { valid: 'true' })
    const { status, nextTarget } = execStep(s, ex, [{ target: 'next' }])
    expect(status).toBe('ok')
    expect(nextTarget).toBe('next')
  })
})

// ── ExternalCall tests ─────────────────────────────────────────────────────
describe('execStep - ExternalCall', () => {
  it('returns mock-needed when no mock provided', () => {
    const s = { id: 'ec1', name: 'HTTP Call', kind: 'ExternalCall', config: { adapterType: 'HTTP', address: 'https://api.example.com' } }
    const { status } = execStep(s, baseEx(), [])
    expect(status).toBe('mock-needed')
  })

  it('applies mock response when provided', () => {
    const s = { id: 'ec1', name: 'HTTP Call', kind: 'ExternalCall', config: { adapterType: 'HTTP', _mockResponse: '{"result":"ok"}' } }
    const { status, exchange } = execStep(s, baseEx(), [])
    expect(status).toBe('ok')
    expect(exchange.body).toBe('{"result":"ok"}')
  })
})

// ── AI steps ──────────────────────────────────────────────────────────────
describe('execStep - AI steps', () => {
  it('returns ai status for Groovy', () => {
    const s = { id: 'g1', name: 'Groovy', kind: 'GroovyScript', config: {} }
    const { status } = execStep(s, baseEx(), [])
    expect(status).toBe('ai')
  })

  it('returns ai status for MessageMapping', () => {
    const s = { id: 'm1', name: 'MM', kind: 'MessageMapping', config: {} }
    const { status } = execStep(s, baseEx(), [])
    expect(status).toBe('ai')
  })
})

// ── diffExchange tests ─────────────────────────────────────────────────────
describe('diffExchange', () => {
  it('detects header change', () => {
    const before = { headers: { X: 'old' }, properties: {}, body: '' }
    const after  = { headers: { X: 'new' }, properties: {}, body: '' }
    const diff   = diffExchange(before, after)
    expect(diff.headers.X).toMatchObject({ before: 'old', after: 'new' })
  })

  it('detects body change', () => {
    const before = { headers: {}, properties: {}, body: 'abc' }
    const after  = { headers: {}, properties: {}, body: 'xyz' }
    expect(diffExchange(before, after).bodyChanged).toBe(true)
  })
})

// ── date:now formatting (via ContentModifier expression) ───────────────────
describe('date:now format', () => {
  const cm = (value) => ({
    id: 'cm', name: 'CM', kind: 'ContentModifier',
    config: { properties: [{ name: 'ts', value, type: 'expression', action: 'create' }] }
  })

  it('respects yyyy-MM-dd format', () => {
    const { exchange } = execStep(cm('${date:now:yyyy-MM-dd}'), baseEx(), [])
    expect(exchange.properties.ts).toMatch(/^\d{4}-\d{2}-\d{2}$/)
  })

  it('respects HH:mm:ss format', () => {
    const { exchange } = execStep(cm('${date:now:HH:mm:ss}'), baseEx(), [])
    expect(exchange.properties.ts).toMatch(/^\d{2}:\d{2}:\d{2}$/)
  })
})

// ── JsonToXml tag sanitization ─────────────────────────────────────────────
describe('execStep - JsonToXml', () => {
  it('sanitizes keys with spaces into valid XML tags', () => {
    const step = { id: 'j', name: 'J2X', kind: 'JsonToXml', config: {} }
    const ex = baseEx(JSON.stringify({ 'order type': 'A', '@id': '7' }))
    const { exchange, status } = execStep(step, ex, [])
    expect(status).toBe('ok')
    // No spaces or @ inside tag names
    expect(exchange.body).not.toMatch(/<[^>]*\s[^>]*>/)
    expect(exchange.body).toContain('order_type')
  })
})

// ── Exception subprocess execution ─────────────────────────────────────────
describe('exception subprocess', () => {
  const flowWithExc = {
    startId: 'start',
    steps: {
      start:  { id:'start',  name:'Start',    kind:'Sender',    config:{} },
      bad:    { id:'bad',    name:'BadX2J',   kind:'JsonToXml', config:{} },
      after:  { id:'after',  name:'Never',    kind:'ContentModifier', config:{ headers:[{name:'X-Never',value:'1',type:'constant',action:'create'}] } },
      errSt:  { id:'errSt',  name:'On Error', kind:'ErrorStart', config:{} },
      notify: { id:'notify', name:'Notify',   kind:'ContentModifier', config:{ headers:[{name:'X-Alerted',value:'yes',type:'constant',action:'create'}] } },
      endE:   { id:'endE',   name:'ErrEnd',   kind:'Receiver',  config:{} },
    },
    edges: [
      { source:'start', target:'bad' },
      { source:'bad',   target:'after' },
      { source:'errSt', target:'notify' },
      { source:'notify',target:'endE' },
    ],
  }

  it('jumps to the exception subprocess on step error', () => {
    const { trace, exitExchange } = buildFlowTrace(flowWithExc, { body:'not json {{', headers:{}, properties:{} })
    const kinds = trace.map(t => t.step.kind)
    expect(kinds).toContain('ErrorStart')                               // jumped in
    const notifyItem = trace.find(t => t.step.id === 'notify')
    expect(notifyItem).toBeTruthy()                                     // handler ran
    expect(exitExchange.headers['X-Alerted']).toBe('yes')
    expect(exitExchange.properties.CamelExceptionCaught).toBeTruthy()   // Camel-style props set
    expect(exitExchange.properties.SAP_ErrorStep).toBe('BadX2J')
    expect(trace.find(t => t.step.id === 'after')).toBeFalsy()          // main path abandoned
  })

  it('does not jump when flow has no exception subprocess', () => {
    const noExc = { ...flowWithExc, steps: { ...flowWithExc.steps } }
    delete noExc.steps.errSt; delete noExc.steps.notify; delete noExc.steps.endE
    const { trace } = buildFlowTrace(noExc, { body:'not json {{', headers:{}, properties:{} })
    expect(trace.map(t=>t.step.kind)).not.toContain('ErrorStart')
    expect(trace.find(t => t.step.id === 'after')).toBeTruthy()         // continues main path as before
  })
})

// ── Splitter / Gather execution ────────────────────────────────────────────
describe('splitter and gather', () => {
  const body = '<Orders><Order><Id>1</Id></Order><Order><Id>2</Id></Order><Order><Id>3</Id></Order></Orders>'
  const flowSplit = {
    startId: 'start',
    steps: {
      start: { id:'start', name:'Start',   kind:'Sender',   config:{} },
      split: { id:'split', name:'Split',   kind:'Splitter', config:{ splitExpression:'//Order' } },
      cm:    { id:'cm',    name:'Stamp',   kind:'ContentModifier', config:{ properties:[{name:'idx',value:'${property.SAP_SplitIndex}',type:'expression',action:'create'}] } },
      gather:{ id:'gather',name:'Gather',  kind:'Gather',   config:{} },
      endE:  { id:'endE',  name:'End',     kind:'Receiver', config:{} },
    },
    edges: [
      { source:'start',  target:'split' },
      { source:'split',  target:'cm' },
      { source:'cm',     target:'gather' },
      { source:'gather', target:'endE' },
    ],
  }

  it('splits into N messages, runs steps per part, recombines at Gather', () => {
    const { trace, exitExchange } = buildFlowTrace(flowSplit, { body, headers:{}, properties:{} })
    const cmRuns = trace.filter(t => t.step.id === 'cm')
    expect(cmRuns).toHaveLength(3)                                     // step ran once per message
    expect(cmRuns[0].splitIndex).toBe(1)
    expect(cmRuns[2].splitIndex).toBe(3)
    expect(cmRuns[1].exchangeAfter.properties.idx).toBe('2')           // SAP_SplitIndex visible to CM
    const gatherItem = trace.find(t => t.step.id === 'gather')
    expect(gatherItem).toBeTruthy()
    expect(exitExchange.body).toContain('<Gathered count="3">')
    expect(exitExchange.body).toContain('<Id>1</Id>')
    expect(exitExchange.body).toContain('<Id>3</Id>')
    const endItem = trace.find(t => t.step.id === 'endE')
    expect(endItem).toBeTruthy()                                       // continued after gather
  })

  it('passes through when split expression matches one element', () => {
    const oneBody = '<Orders><Order><Id>1</Id></Order></Orders>'
    const { trace } = buildFlowTrace(flowSplit, { body: oneBody, headers:{}, properties:{} })
    expect(trace.filter(t => t.step.id === 'cm')).toHaveLength(1)
    expect(trace.find(t => t.step.id === 'split').result.status).toBe('ok')
  })

  it('runs split branches to flow end when no Gather exists', () => {
    const noGather = { ...flowSplit, steps:{ ...flowSplit.steps }, edges:[
      { source:'start', target:'split' },
      { source:'split', target:'cm' },
      { source:'cm',    target:'endE' },
    ]}
    delete noGather.steps.gather
    const { trace } = buildFlowTrace(noGather, { body, headers:{}, properties:{} })
    expect(trace.filter(t => t.step.id === 'cm')).toHaveLength(3)
    expect(trace.filter(t => t.step.id === 'endE')).toHaveLength(3)    // each branch reached end
  })
})
