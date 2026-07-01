export function cloneEx(ex) {
  return JSON.parse(JSON.stringify(ex))
}

// ── XPath extraction from XML string ─────────────────────────────────────
function xpathVal(path, body) {
  try {
    if (!body || !path) return ''
    const doc = new DOMParser().parseFromString(body, 'text/xml')
    if (doc.querySelector('parsererror')) return ''
    const result = doc.evaluate(path, doc, null, XPathResult.STRING_TYPE, null)
    return result.stringValue || ''
  } catch { return '' }
}

// ── Split a body into fragments by XPath (Splitter step) ─────────────────
// Uses the browser's real XPath engine; falls back to line-split for non-XML.
function splitBody(xpathExpr, body) {
  if (!body) return []
  try {
    if (xpathExpr && body.trim().startsWith('<')) {
      const doc = new DOMParser().parseFromString(body, 'text/xml')
      if (!doc.querySelector('parsererror')) {
        const snap = doc.evaluate(xpathExpr, doc, null, XPathResult.ORDERED_NODE_SNAPSHOT_TYPE, null)
        const ser = new XMLSerializer()
        const parts = []
        for (let i = 0; i < snap.snapshotLength; i++) parts.push(ser.serializeToString(snap.snapshotItem(i)))
        if (parts.length) return parts
      }
    }
    // JSON array fallback: split on a top-level array if present
    if (body.trim().startsWith('{') || body.trim().startsWith('[')) {
      const obj = JSON.parse(body)
      const arr = Array.isArray(obj) ? obj : Object.values(obj).find(v => Array.isArray(v))
      if (arr && arr.length) return arr.map(item => JSON.stringify(item))
    }
  } catch {}
  return [body]
}

// ── Saved mock responses (persisted by the mock editor UI) ───────────────
function getSavedMock(stepId) {
  try {
    const mocks = JSON.parse(localStorage.getItem('tf_mocks') || '{}')
    return mocks[stepId] || null
  } catch { return null }
}

// ── JSON path: simple dot notation e.g. "media.title" ────────────────────
function jsonPath(path, body) {
  try {
    const obj = JSON.parse(body)
    return path.split('.').reduce((o, k) => (o != null ? o[k] : undefined), obj) ?? ''
  } catch { return '' }
}

// ── Resolve ${header.X}, ${property.X}, ${in.body} etc. ──────────────────
function resolveExpr(expr, ex) {
  if (!expr) return ''
  return String(expr)
    .replace(/\$\{header\.(\w+)\}/g,      (_, k) => ex.headers[k]    ?? '')
    .replace(/\$\{property\.(\w+)\}/g,    (_, k) => ex.properties[k] ?? '')
    .replace(/\$\{in\.header\.(\w+)\}/g,  (_, k) => ex.headers[k]    ?? '')
    .replace(/\$\{in\.property\.(\w+)\}/g,(_, k) => ex.properties[k] ?? '')
    .replace(/\$\{in\.body\}/g,            ()     => ex.body           ?? '')
    .replace(/\$\{body\}/g,                ()     => ex.body           ?? '')
    .replace(/\$\{date:now:([^}]+)\}/g,    (_, fmt) => formatDate(new Date(), fmt))
}

// ── Format a date using common SAP CPI / Java SimpleDateFormat tokens ─────
function formatDate(d, fmt) {
  const pad = (n, w = 2) => String(n).padStart(w, '0')
  const map = {
    yyyy: d.getFullYear(),
    yy:   pad(d.getFullYear() % 100),
    MM:   pad(d.getMonth() + 1),
    dd:   pad(d.getDate()),
    HH:   pad(d.getHours()),
    mm:   pad(d.getMinutes()),
    ss:   pad(d.getSeconds()),
    SSS:  pad(d.getMilliseconds(), 3),
  }
  // Replace longest tokens first to avoid partial matches (yyyy before yy)
  return fmt.replace(/yyyy|SSS|yy|MM|dd|HH|mm|ss/g, t => map[t] ?? t)
}

// ── Resolve a single CM row value based on its type ──────────────────────
function resolveCMValue(row, ex) {
  switch (row.type) {
    case 'xpath':
      return xpathVal(row.xpath || row.value, ex.body)
    case 'expression':
      return resolveExpr(row.value, ex)
    case 'header':
      return ex.headers[row.value] ?? ''
    case 'property':
      return ex.properties[row.value] ?? ''
    case 'body':
      return ex.body ?? ''
    case 'constant':
    default:
      return resolveExpr(row.value, ex)   // still resolve ${...} inside constants
  }
}

// ── Safe CPI/Camel expression evaluator — no new Function() ──────────────
// Supports: =, !=, >, >=, <, <=, contains, and, or, XPath predicates,
//           ${property.X}, ${header.X} lookups. No arbitrary JS execution.

function resolveToken(token, ex) {
  // ${property.X} or ${header.X}
  let m = token.match(/^\$\{property\.(\w+)\}$/)
  if (m) return ex.properties[m[1]] ?? ''
  m = token.match(/^\$\{header\.(\w+)\}$/)
  if (m) return ex.headers[m[1]] ?? ''
  m = token.match(/^\$\{in\.property\.(\w+)\}$/)
  if (m) return ex.properties[m[1]] ?? ''
  m = token.match(/^\$\{in\.header\.(\w+)\}$/)
  if (m) return ex.headers[m[1]] ?? ''
  // bare property.X / header.X (CPI style without ${})
  m = token.match(/^property\.(\w+)$/)
  if (m) return ex.properties[m[1]] ?? ''
  m = token.match(/^header\.(\w+)$/)
  if (m) return ex.headers[m[1]] ?? ''
  // quoted string literal
  m = token.match(/^['"](.*)['"]$/)
  if (m) return m[1]
  // unquoted bare value — treat as string
  return token
}

function evalSimpleClause(clause, ex) {
  clause = clause.trim()
  if (!clause || clause === 'default') return false

  // XPath predicate: //Node op 'value'
  const xpathPred = clause.match(/^(\/\/[^\s=!<>]+)\s*([=!<>]+)\s*['"]?([^'"=!<>]*)['"]?$/)
  if (xpathPred) {
    const [, path, op, expected] = xpathPred
    return applyOp(xpathVal(path, ex.body), op, expected.trim())
  }

  // contains(lhs, rhs)
  const containsM = clause.match(/^contains\(([^,]+),\s*(.+)\)$/i)
  if (containsM) {
    const lhs = String(resolveToken(containsM[1].trim(), ex))
    const rhs = String(resolveToken(containsM[2].trim(), ex))
    return lhs.includes(rhs)
  }

  // lhs contains 'rhs'  (Camel style)
  const camelContains = clause.match(/^(.+?)\s+contains\s+(.+)$/i)
  if (camelContains) {
    const lhs = String(resolveToken(camelContains[1].trim(), ex))
    const rhs = String(resolveToken(camelContains[2].trim(), ex))
    return lhs.includes(rhs)
  }

  // lhs op rhs  (=, !=, >, >=, <, <=)
  const binOp = clause.match(/^(.+?)\s*([=!<>]{1,2})\s*(.+)$/)
  if (binOp) {
    const lhs = resolveToken(binOp[1].trim(), ex)
    const op  = binOp[2].trim()
    const rhs = resolveToken(binOp[3].trim(), ex)
    return applyOp(lhs, op === '=' ? '==' : op, rhs)
  }

  return false
}

function evalCondition(expr, ex) {
  if (!expr || expr === 'default') return false
  try {
    const e = expr.trim()

    // XPath-first: //Node op 'value' (no and/or split needed)
    if (e.startsWith('//')) return evalSimpleClause(e, ex)

    // Split on ' or ' first (lowest precedence), then ' and '
    const orParts = e.split(/\bor\b/i)
    for (const orPart of orParts) {
      const andParts = orPart.split(/\band\b/i)
      if (andParts.every(p => evalSimpleClause(p, ex))) return true
    }
    return false
  } catch {
    return false
  }
}

function applyOp(actual, op, expected) {
  switch (op.trim()) {
    case '=': case '==': case '===': return String(actual) === String(expected)
    case '!=': case '!==':            return String(actual) !== String(expected)
    case '>':                         return Number(actual) > Number(expected)
    case '>=':                        return Number(actual) >= Number(expected)
    case '<':                         return Number(actual) < Number(expected)
    case '<=':                        return Number(actual) <= Number(expected)
    default:                          return false
  }
}

// ── Execute a single step ─────────────────────────────────────────────────
export function execStep(step, exchange, outEdges) {
  const ex = cloneEx(exchange)

  // ── Sender / Entry ─────────────────────────────────────────────────────
  if (step.kind === 'Sender' || step.kind === 'ProcessDirectReceiver') {
    return {
      exchange: ex, status: 'ok',
      log: `Flow started via ${step.config?.adapterType || 'HTTP'}`,
      changes: [], nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── Receiver / End ─────────────────────────────────────────────────────
  if (step.kind === 'Receiver') {
    return {
      exchange: ex, status: 'ok',
      log: 'Delivered to receiver', changes: [], nextTarget: null
    }
  }

  // ── ProcessDirectSender / boundary ────────────────────────────────────
  if (step.kind === 'ProcessDirectSender' || step.kind === 'ProcessCall') {
    const addr = step.config?.pdAddress || step.config?.address || 'ProcessDirect'
    return {
      exchange: ex, status: 'boundary',
      log: `Exits via ProcessDirect: ${addr}`, changes: [], nextTarget: null,
      pdAddress: addr
    }
  }

  // ── Content Modifier ───────────────────────────────────────────────────
  if (step.kind === 'ContentModifier') {
    const cfg = step.config || {}
    const changes = []

    // Headers
    ;(cfg.headers || []).forEach(row => {
      if (row.action === 'delete' || row.action === 'remove') {
        const before = ex.headers[row.name]
        delete ex.headers[row.name]
        changes.push({ type: 'header', key: row.name, before, after: undefined, action: 'deleted' })
      } else {
        const before = ex.headers[row.name]
        const after  = resolveCMValue(row, ex)
        ex.headers[row.name] = after
        changes.push({ type: 'header', key: row.name, before, after, action: 'set' })
      }
    })

    // Properties
    ;(cfg.properties || []).forEach(row => {
      if (row.action === 'delete' || row.action === 'remove') {
        const before = ex.properties[row.name]
        delete ex.properties[row.name]
        changes.push({ type: 'property', key: row.name, before, after: undefined, action: 'deleted' })
      } else {
        const before = ex.properties[row.name]
        const after  = resolveCMValue(row, ex)
        ex.properties[row.name] = after
        changes.push({ type: 'property', key: row.name, before, after, action: 'set' })
      }
    })

    // Body
    if (cfg.bodyConfig) {
      const beforePreview = ex.body?.slice(0,60)
      ex.body = resolveExpr(cfg.bodyConfig, ex)
      changes.push({ type: 'body', key: 'body', before: beforePreview, after: ex.body?.slice(0,60), action: 'set' })
    }

    return {
      exchange: ex, status: 'ok',
      log: changes.length ? `Applied ${changes.length} modification(s)` : 'Content Modifier (no changes)',
      changes, nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── Router ─────────────────────────────────────────────────────────────
  if (step.kind === 'Router') {
    const condEdges = outEdges.filter(e => e.condition && e.condition.toLowerCase() !== 'default')
    const defEdge   = outEdges.find(e => !e.condition || e.condition.toLowerCase() === 'default')

    let taken = null
    let evalWarning = null

    for (const e of condEdges) {
      try {
        if (evalCondition(e.condition, ex)) { taken = e; break }
      } catch {
        evalWarning = `Could not evaluate: "${e.condition}"`
      }
    }

    const branch = taken || defEdge || outEdges[0] || {}
    const bname  = branch.name || branch.condition || 'default'

    return {
      exchange: ex,
      status:   evalWarning && !taken ? 'warning' : 'ok',
      log:      evalWarning ? `${evalWarning} — using default branch` : `Branch: "${bname}"`,
      changes:  [{ type: 'routing', key: 'branch', value: bname }],
      nextTarget: branch.target
    }
  }

  // ── Filter ─────────────────────────────────────────────────────────────
  if (step.kind === 'Filter') {
    const cond = step.config?.condition || ''
    let pass = true
    if (cond) {
      try { pass = evalCondition(cond, ex) }
      catch { pass = true } // if can't eval, let through with warning
    }
    if (!pass) {
      return {
        exchange: ex, status: 'warning',
        log: 'Message filtered — flow stops here',
        changes: [{ type: 'routing', key: 'filtered', value: 'dropped' }],
        nextTarget: null
      }
    }
    return { exchange: ex, status: 'ok', log: 'Filter passed', changes: [], nextTarget: (outEdges[0] || {}).target }
  }

  // ── JSON-to-XML / XML-to-JSON converters ───────────────────────────────
  if (step.kind === 'JsonToXml') {
    try {
      const json = JSON.parse(ex.body || '{}')
      const xml  = jsonToXml(json)
      const before = ex.body?.slice(0, 60)
      ex.body = xml
      return {
        exchange: ex, status: 'ok',
        log: 'Converted JSON to XML',
        changes: [{ type: 'body', key: 'body', before, after: xml.slice(0, 60), action: 'converted' }],
        nextTarget: (outEdges[0] || {}).target
      }
    } catch (e) {
      return { exchange: ex, status: 'error', log: `JSON-to-XML failed: ${e.message}`, changes: [], nextTarget: (outEdges[0] || {}).target }
    }
  }

  if (step.kind === 'XmlToJson') {
    try {
      const json = xmlToJson(ex.body || '')
      const before = ex.body?.slice(0, 60)
      ex.body = JSON.stringify(json, null, 2)
      return {
        exchange: ex, status: 'ok',
        log: 'Converted XML to JSON',
        changes: [{ type: 'body', key: 'body', before, after: ex.body.slice(0, 60), action: 'converted' }],
        nextTarget: (outEdges[0] || {}).target
      }
    } catch (e) {
      return { exchange: ex, status: 'error', log: `XML-to-JSON failed: ${e.message}`, changes: [], nextTarget: (outEdges[0] || {}).target }
    }
  }

  // ── AI steps (Groovy / MessageMapping / XSLT) ─────────────────────────
  if (['GroovyScript', 'MessageMapping', 'XSLT'].includes(step.kind)) {
    return {
      exchange: ex, status: 'ai',
      log: 'Click "Simulate with AI" to execute this step',
      changes: [{ type: 'ai', key: 'execution', value: 'pending' }],
      nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── ExternalCall / ContentEnricher ─────────────────────────────────────
  if (step.kind === 'ExternalCall' || step.kind === 'ContentEnricher') {
    const mockResponse = step.config?._mockResponse || getSavedMock(step.id)
    if (mockResponse) {
      const before = ex.body?.slice(0, 60)
      ex.body = mockResponse
      return {
        exchange: ex, status: 'ok',
        log: `${step.config?.adapterType || 'HTTP'} call mocked — response applied`,
        changes: [{ type: 'body', key: 'body', before, after: mockResponse.slice(0, 60), action: 'mock' }],
        nextTarget: (outEdges[0] || {}).target,
        adapterInfo: step.config
      }
    }
    return {
      exchange: ex, status: 'mock-needed',
      log: `${step.config?.adapterType || 'HTTP'} call — enter a mock response to continue`,
      changes: [],
      nextTarget: (outEdges[0] || {}).target,
      adapterInfo: step.config
    }
  }

  // ── Splitter — emit parts; the branch execution happens in buildFlowTrace ─
  if (step.kind === 'Splitter') {
    const expr = step.config?.splitExpression || ''
    const parts = splitBody(expr, ex.body)
    if (parts.length > 1) {
      return {
        exchange: ex, status: 'split', parts,
        log: `Split into ${parts.length} messages via ${expr || 'line split'}`,
        changes: [{ type: 'split', key: 'body', value: `${parts.length} parts` }],
        nextTarget: (outEdges[0] || {}).target
      }
    }
    return {
      exchange: ex, status: 'ok',
      log: parts.length === 1 ? 'Splitter matched 1 element — passing through' : `Splitter expression "${expr}" matched nothing — passing through`,
      changes: [], nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── Gather — combination handled in buildFlowTrace; standalone = pass ───
  if (step.kind === 'Gather') {
    return {
      exchange: ex, status: 'ok', log: 'Gather — messages combined',
      changes: [], nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── ErrorStart — entry of an exception subprocess ───────────────────────
  if (step.kind === 'ErrorStart') {
    return {
      exchange: ex, status: 'ok', log: 'Exception subprocess entered',
      changes: [], nextTarget: (outEdges[0] || {}).target
    }
  }

  // ── Unsupported but parsed steps ───────────────────────────────────────
  const unsupportedKinds = ['SubProcess', 'XmlModifier', 'ErrorSubProcess', 'CallActivity', 'Unknown']
  if (unsupportedKinds.includes(step.kind)) {
    return {
      exchange: ex, status: 'warning',
      log: `${step.kind} — parsed but not simulated. Output is same as input.`,
      changes: [], nextTarget: (outEdges[0] || {}).target
    }
  }

  return { exchange: ex, status: 'ok', log: 'Passed through', changes: [], nextTarget: (outEdges[0] || {}).target }
}

// ── Simple JSON → XML converter ───────────────────────────────────────────
function sanitizeTag(name) {
  let t = String(name).replace(/[^a-zA-Z0-9_.-]/g, '_')
  if (!/^[a-zA-Z_]/.test(t)) t = '_' + t   // XML names can't start with a digit
  return t || '_'
}

function jsonToXml(obj, tag = 'root') {
  const safeTag = sanitizeTag(tag)
  if (typeof obj !== 'object' || obj === null) return `<${safeTag}>${obj}</${safeTag}>`
  if (Array.isArray(obj)) return obj.map(item => jsonToXml(item, tag)).join('')
  const inner = Object.entries(obj).map(([k, v]) => jsonToXml(v, k)).join('')
  return `<${safeTag}>${inner}</${safeTag}>`
}

// ── Simple XML → JSON converter ───────────────────────────────────────────
function xmlToJson(xmlStr) {
  const doc = new DOMParser().parseFromString(xmlStr, 'text/xml')
  function nodeToObj(node) {
    if (node.nodeType === 3) return node.textContent.trim()
    const obj = {}
    for (const child of node.childNodes) {
      if (child.nodeType !== 1) continue
      const key = child.tagName
      const val = nodeToObj(child)
      if (obj[key]) { if (!Array.isArray(obj[key])) obj[key] = [obj[key]]; obj[key].push(val) }
      else obj[key] = val
    }
    return obj
  }
  return nodeToObj(doc.documentElement)
}

// ── Trace a single flow ───────────────────────────────────────────────────
export function buildFlowTrace(flow, initExchange) {
  const trace = []
  let cid = flow.startId
  let exchange = cloneEx(initExchange)
  const seen = new Set()
  let inException = false

  // Locate the exception subprocess entry (if the flow has one)
  const errorStartId = Object.keys(flow.steps).find(id => flow.steps[id].kind === 'ErrorStart')

  while (cid && !seen.has(cid)) {
    seen.add(cid)
    const step = flow.steps[cid]
    if (!step) break
    const outEdges = flow.edges.filter(e => e.source === cid)
    const result = execStep(step, exchange, outEdges)

    // ── Splitter: execute the downstream path once per split message ──────
    if (result.status === 'split' && result.parts?.length > 1) {
      trace.push({ step, exchangeBefore: cloneEx(exchange), result: { ...result, status: 'ok' }, exchangeAfter: cloneEx(exchange) })
      const parts = result.parts
      const partExchanges = []
      let gatherId = null

      for (let pi = 0; pi < parts.length; pi++) {
        let pex = cloneEx(exchange)
        pex.body = parts[pi]
        pex.properties = { ...pex.properties, SAP_SplitIndex: String(pi + 1), SAP_SplitCount: String(parts.length) }
        let pcid = result.nextTarget
        const pseen = new Set()
        while (pcid && !pseen.has(pcid)) {
          pseen.add(pcid)
          const pstep = flow.steps[pcid]
          if (!pstep) break
          if (pstep.kind === 'Gather') { gatherId = pcid; break }
          const pEdges = flow.edges.filter(e => e.source === pcid)
          const pres = execStep(pstep, pex, pEdges)
          trace.push({
            step: pstep, exchangeBefore: cloneEx(pex), result: pres, exchangeAfter: cloneEx(pres.exchange),
            splitIndex: pi + 1, splitCount: parts.length,
          })
          pex = pres.exchange
          if (pres.status === 'boundary') break
          if (pres.nextTarget) pcid = pres.nextTarget
          else break
        }
        partExchanges.push(pex)
      }

      // Recombine at Gather (or at flow end if no Gather present)
      const combinedBody = `<Gathered count="${parts.length}">${partExchanges.map(p => p.body || '').join('')}</Gathered>`
      exchange = cloneEx(partExchanges[partExchanges.length - 1] || exchange)
      exchange.body = combinedBody
      delete exchange.properties.SAP_SplitIndex

      if (gatherId && !seen.has(gatherId)) {
        seen.add(gatherId)
        const gstep = flow.steps[gatherId]
        const gEdges = flow.edges.filter(e => e.source === gatherId)
        trace.push({
          step: gstep, exchangeBefore: cloneEx(exchange),
          result: { exchange: cloneEx(exchange), status: 'ok', log: `Gathered ${parts.length} messages`, changes: [], nextTarget: (gEdges[0] || {}).target },
          exchangeAfter: cloneEx(exchange),
        })
        cid = (gEdges[0] || {}).target
        continue
      }
      break   // no gather — split branches ran to flow end
    }

    trace.push({ step, exchangeBefore: cloneEx(exchange), result, exchangeAfter: cloneEx(result.exchange) })
    exchange = result.exchange

    // ── Error: jump into the exception subprocess (once) ──────────────────
    if (result.status === 'error' && errorStartId && !inException && !seen.has(errorStartId)) {
      inException = true
      exchange = cloneEx(exchange)
      exchange.properties = {
        ...exchange.properties,
        CamelExceptionCaught: result.log || 'Step failed',
        SAP_ErrorStep: step.name,
      }
      trace.push({
        step: { id: '__exc__', name: `Exception caught → ${flow.steps[errorStartId].name}`, kind: 'ErrorStart', config: {} },
        exchangeBefore: cloneEx(exchange),
        result: { exchange: cloneEx(exchange), status: 'exception', log: `Routing to exception subprocess after error in "${step.name}"`, changes: [], nextTarget: errorStartId },
        exchangeAfter: cloneEx(exchange),
      })
      cid = errorStartId
      continue
    }

    if (result.status === 'boundary') break
    if (result.nextTarget) cid = result.nextTarget
    else break
  }

  const lastItem = trace[trace.length - 1]
  const exitAddress = lastItem?.result?.pdAddress || lastItem?.step?.config?.pdAddress || lastItem?.step?.config?.address || null
  return { trace, exitExchange: exchange, exitAddress }
}

// ── Chain multiple iFlows ─────────────────────────────────────────────────
export function buildChain(registry, links, startFlowId, initExchange) {
  const chain = []
  let exchange = cloneEx(initExchange)
  let currentId = startFlowId
  const visited = new Set()

  while (currentId && !visited.has(currentId)) {
    visited.add(currentId)
    const flow = registry.get(currentId)
    if (!flow) break

    const { trace, exitExchange, exitAddress } = buildFlowTrace(flow, exchange)
    const link = links.find(l =>
      (l.from === currentId || l.fromId === currentId) &&
      (!exitAddress || l.via === exitAddress || !l.via)
    ) || links.find(l => l.from === currentId || l.fromId === currentId)

    chain.push({
      flowId:     currentId,
      flowName:   flow.name,
      flowColor:  flow.color,
      trace,
      exitAddress,
      nextFlowId: link?.to || null
    })

    exchange = exitExchange
    if (link?.to) currentId = link.to
    else break
  }

  return { chain, finalExchange: exchange }
}

// ── Re-run deterministic steps from a given point ─────────────────────────
export function rerunDeterministicFrom(chain, fromSectionIdx, fromItemIdx, registry) {
  let exchange = null
  outer:
  for (let si = 0; si < chain.length; si++) {
    for (let ii = 0; ii < chain[si].trace.length; ii++) {
      if (si === fromSectionIdx && ii === fromItemIdx) {
        exchange = cloneEx(chain[si].trace[ii].exchangeBefore)
        break outer
      }
    }
  }
  if (!exchange) return

  for (let si = fromSectionIdx; si < chain.length; si++) {
    const section = chain[si]
    const flow = registry.get(section.flowId)
    if (!flow) continue
    const startIdx = si === fromSectionIdx ? fromItemIdx : 0
    for (let ii = startIdx; ii < section.trace.length; ii++) {
      const item = section.trace[ii]
      const isAI = ['GroovyScript','MessageMapping','XSLT'].includes(item.step.kind)
      if (isAI && item.result.status === 'ai') {
        item.exchangeBefore = cloneEx(exchange)
        continue  // skip AI steps — they need user action
      }
      item.exchangeBefore = cloneEx(exchange)
      const outEdges = flow.edges.filter(e => e.source === item.step.id)
      const res = execStep(item.step, exchange, outEdges)
      item.result = res
      item.exchangeAfter = cloneEx(res.exchange)
      exchange = res.exchange
    }
  }
}

// ── Diff two exchange states ───────────────────────────────────────────────
export function diffExchange(before, after) {
  const headers = {}, properties = {}
  const allHK = new Set([...Object.keys(before.headers || {}), ...Object.keys(after.headers || {})])
  const allPK = new Set([...Object.keys(before.properties || {}), ...Object.keys(after.properties || {})])
  allHK.forEach(k => {
    if ((before.headers || {})[k] !== (after.headers || {})[k])
      headers[k] = { before: before.headers?.[k], after: after.headers?.[k], added: !(k in (before.headers||{})) }
  })
  allPK.forEach(k => {
    if ((before.properties || {})[k] !== (after.properties || {})[k])
      properties[k] = { before: before.properties?.[k], after: after.properties?.[k], added: !(k in (before.properties||{})) }
  })
  return { headers, properties, bodyChanged: before.body !== after.body }
}

// ── Find entry flow (no incoming links) ───────────────────────────────────
export function findEntryFlow(registry, links) {
  const hasIncoming = new Set(links.filter(l => l.to).map(l => l.to))
  for (const [id] of registry) {
    if (!hasIncoming.has(id)) return id
  }
  return registry.keys().next().value
}
