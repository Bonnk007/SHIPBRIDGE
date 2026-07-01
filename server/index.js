import express from 'express'
import cors from 'cors'
import { fileURLToPath } from 'url'
import { dirname, join } from 'path'
import * as dotenv from 'dotenv'
import { generateSpecDocx, generateFromBuffer, scanTemplateBuffer, scanDefaultTemplate } from './specDocx.js'
import { isAllowedUrl } from './urlAllowlist.js'
import { listMessageProcessingLogs, fetchMessageTrace, fetchTracePayload } from './cpiTrace.js'

dotenv.config()
const __dirname = dirname(fileURLToPath(import.meta.url))
const app   = express()
const PORT  = process.env.PORT  || 3001
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-4-6'

// ── Security helpers ──────────────────────────────────────────────────────
// URL allowlist lives in ./urlAllowlist.js (shared with cpiTrace.js)

// Headers that must never be overridden by caller-supplied custom headers
const BLOCKED_REQUEST_HEADER_KEYS = new Set([
  'authorization','x-api-key','x-rapidapi-key','x-amz-security-token',
  'cookie','proxy-authorization','api-key','apikey','x-forwarded-for',
  'host','content-length','transfer-encoding',
])

// Headers masked in responses sent back to the frontend
const SENSITIVE_RESPONSE_HEADER_KEYS = new Set([
  'authorization','x-api-key','set-cookie','cookie','proxy-authorization',
])

// BTP/CPI host patterns allowed for Live Trigger.
// Covers: *.hana.ondemand.com, *.cfapps.*.hana.ondemand.com,
//         *.it-cpiXXX.cfapps.*.hana.ondemand.com, *.sap.com
// Strip sensitive keys from caller-supplied custom headers before forwarding
function cleanHeaders(headers) {
  if (!headers || typeof headers !== 'object' || Array.isArray(headers)) return {}
  return Object.fromEntries(
    Object.entries(headers)
      .filter(([k, v]) =>
        k && v != null &&
        typeof k === 'string' &&
        !/[\r\n]/.test(k) &&
        !BLOCKED_REQUEST_HEADER_KEYS.has(k.trim().toLowerCase())
      )
      .map(([k, v]) => [k.trim(), String(v)])
  )
}

// ── CORS + body ───────────────────────────────────────────────────────────
app.use(cors({
  origin: [
    'http://localhost:5173',
    'http://localhost:4173',
    process.env.FRONTEND_URL,
  ].filter(Boolean)
}))
app.use(express.json({ limit: '25mb' }))

// ── AI simulation ─────────────────────────────────────────────────────────
app.post('/api/simulate', async (req, res) => {
  const { system, message } = req.body
  if (!system || !message) return res.status(400).json({ error: 'Missing system or message' })

  const apiKey = process.env.ANTHROPIC_API_KEY
  if (!apiKey?.startsWith('sk-ant-')) {
    return res.status(500).json({ error: 'ANTHROPIC_API_KEY not configured. Add it to .env and restart.' })
  }

  try {
    const { default: fetch } = await import('node-fetch')
    const upstream = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: MODEL, max_tokens: 2048, stream: true, system,
        messages: [{ role: 'user', content: message }],
      }),
    })

    if (!upstream.ok) {
      let msg = `Claude API error ${upstream.status}`
      try {
        const e = await upstream.json()
        if (e.error?.type === 'authentication_error') msg = 'Invalid API key. Check ANTHROPIC_API_KEY in .env'
        else if (e.error?.type === 'rate_limit_error') msg = 'Rate limit hit. Wait a moment and retry.'
        else if (e.error?.message) msg = e.error.message
      } catch {}
      return res.status(upstream.status).json({ error: msg })
    }

    res.setHeader('Content-Type', 'text/event-stream')
    res.setHeader('Cache-Control', 'no-cache')
    res.setHeader('Connection', 'keep-alive')
    upstream.body.pipe(res)
    upstream.body.on('error', () => res.end())
    req.on('close', () => upstream.body.destroy())
  } catch (err) {
    if (!res.headersSent) res.status(500).json({ error: err.message })
  }
})

// ── OAuth2 token (never logs secrets) ─────────────────────────────────────
app.post('/api/live-trigger-token', async (req, res) => {
  const { tokenUrl, clientId, clientSecret } = req.body
  if (!tokenUrl || !clientId) return res.status(400).json({ error: 'tokenUrl and clientId required' })
  if (!isAllowedUrl(tokenUrl)) return res.status(400).json({ error: 'Token URL must use https://' })

  try {
    const { default: fetch } = await import('node-fetch')
    const body = new URLSearchParams({
      grant_type: 'client_credentials',
      client_id: clientId,
      client_secret: clientSecret || '',
    })
    const r = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: body.toString(),
    })
    const data = await r.json()
    if (!r.ok) return res.status(r.status).json({ error: data.error_description || data.error || 'Token request failed' })
    res.json({ access_token: data.access_token, token_type: data.token_type, expires_in: data.expires_in })
  } catch (err) {
    res.status(500).json({ error: 'OAuth2 error: ' + err.message })
  }
})

// ── Live Trigger (never logs credentials) ─────────────────────────────────
app.post('/api/live-trigger', async (req, res) => {
  const {
    host, path: urlPath, method,
    username, password, authHeader,
    contentType, payload, customHeaders,
    timeout: timeoutMs,
  } = req.body

  if (!host) return res.status(400).json({ error: 'host is required', code: 'MISSING_HOST' })
  if (!isAllowedUrl(host)) {
    return res.status(400).json({
      error: 'Invalid host. Live Trigger only connects to *.hana.ondemand.com (SAP BTP/CPI) or localhost. Add custom hosts via ALLOWED_HOSTS in .env.',
      code: 'INVALID_HOST',
    })
  }

  try {
    const { default: fetch } = await import('node-fetch')
    const url   = `${host.replace(/\/$/, '')}${urlPath || '/http/trigger'}`
    const start = Date.now()

    // Build auth — credentials stay in memory, never logged
    let authorization = authHeader || ''
    if (!authorization && (username || password)) {
      authorization = 'Basic ' + Buffer.from(`${username || ''}:${password || ''}`).toString('base64')
    }

    const headers = {
      'Content-Type': contentType || 'application/xml',
      ...(authorization ? { 'Authorization': authorization } : {}),
      ...cleanHeaders(customHeaders),
    }

    const httpMethod = (method || 'POST').toUpperCase()
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), Math.min(parseInt(timeoutMs) || 60000, 300000))

    const upstream = await fetch(url, {
      method: httpMethod,
      headers,
      body: ['GET', 'HEAD'].includes(httpMethod) ? undefined : (payload || ''),
      signal: controller.signal,
    }).finally(() => clearTimeout(timer))

    const body = await upstream.text()
    const resHeaders = {}
    upstream.headers.forEach((v, k) => {
      resHeaders[k] = SENSITIVE_RESPONSE_HEADER_KEYS.has(k.toLowerCase()) ? '***' : v
    })

    res.json({ status: upstream.status, body, headers: resHeaders, durationMs: Date.now() - start, url })
  } catch (err) {
    if (err.name === 'AbortError') {
      return res.status(504).json({ error: 'Request timed out. CPI did not respond in time.', code: 'TIMEOUT' })
    }
    res.status(500).json({ error: `Cannot reach CPI: ${err.message}`, code: 'NETWORK_ERROR' })
  }
})


// ── Checkpoint endpoint ────────────────────────────────────────────────────
// Holds the HTTP connection open until the user clicks Release/Abort
const checkpointWaiters = new Map()
const MAX_PENDING_CHECKPOINTS = 50

app.post('/api/checkpoint', (req, res) => {
  // Reject when too many checkpoints are already pending — prevents unbounded growth
  if (checkpointWaiters.size >= MAX_PENDING_CHECKPOINTS) {
    return res.status(429).json({
      error: `Too many pending checkpoints (max ${MAX_PENDING_CHECKPOINTS}). Release or abort existing ones first.`,
      code: 'CHECKPOINT_LIMIT',
    })
  }
  const id = Date.now().toString(36) + Math.random().toString(36).slice(2)
  const session = {
    id,
    iflowName:  req.body.iflowName  || 'Unknown iFlow',
    stepLabel:  req.body.stepLabel  || 'Checkpoint',
    body:       req.body.body       || '',
    headers:    req.body.headers    || {},
    properties: req.body.properties || {},
    receivedAt: new Date().toISOString(),
    status: 'waiting'
  }

  // Store the response object so we can release it later
  checkpointWaiters.set(id, { res, session })

  // Notify SSE listeners about new checkpoint
  broadcastCheckpoint({ type: 'new', session })

  // If not released within 5 minutes, auto-release unchanged
  const timeout = setTimeout(() => {
    if (checkpointWaiters.has(id)) {
      checkpointWaiters.get(id).res.json({ body: session.body, headers: {}, properties: {}, abort: false })
      checkpointWaiters.delete(id)
      broadcastCheckpoint({ type: 'timeout', id })
    }
  }, 300000)

  // Clean up timeout if response closes
  res.on('close', () => clearTimeout(timeout))
})

// Release a checkpoint (called from the UI)
app.post('/api/checkpoint/:id/release', (req, res) => {
  const { id } = req.params
  const waiter = checkpointWaiters.get(id)
  if (!waiter) return res.status(404).json({ error: 'Checkpoint not found or already released' })

  const { body, properties, headers, abort } = req.body
  waiter.res.json({ body: body || waiter.session.body, properties: properties || {}, headers: headers || {}, abort: !!abort })
  checkpointWaiters.delete(id)
  broadcastCheckpoint({ type: 'released', id, abort: !!abort })
  res.json({ ok: true })
})

// SSE stream so the UI gets notified of new checkpoints in real time
const checkpointListeners = new Set()

app.get('/api/checkpoint/stream', (req, res) => {
  res.setHeader('Content-Type',  'text/event-stream')
  res.setHeader('Cache-Control', 'no-cache')
  res.setHeader('Connection',    'keep-alive')
  res.write('data: {"type":"connected"}\n\n')
  checkpointListeners.add(res)
  req.on('close', () => checkpointListeners.delete(res))
})

function broadcastCheckpoint(data) {
  const msg = `data: ${JSON.stringify(data)}\n\n`
  checkpointListeners.forEach(r => { try { r.write(msg) } catch {} })
}

// ── Health check ──────────────────────────────────────────────────────────
app.get('/api/health', (req, res) => {
  const key   = process.env.ANTHROPIC_API_KEY || ''
  const keyOk = key.startsWith('sk-ant-') && key.length > 20
  res.json({ status: 'ok', apiKeyConfigured: keyOk, model: MODEL })
})

// ── Spec document (.docx) generation via template substitution ────────────
// GET  /api/spec-template — returns the token list for the default Motiveminds template
// POST /api/spec-scan-template — accepts a base64 .docx, returns its tokens
// POST /api/spec-docx — generates a .docx (uses default or uploaded template)

app.get('/api/spec-template', async (req, res) => {
  try {
    const info = await scanDefaultTemplate()
    res.json({ ...info, kind: 'default', name: 'Motiveminds Standard' })
  } catch (e) {
    console.error('spec-template error:', e.message)
    res.status(500).json({ error: 'Failed to load default template' })
  }
})

app.post('/api/spec-scan-template', async (req, res) => {
  try {
    const { base64 } = req.body || {}
    if (!base64) return res.status(400).json({ error: 'base64 template required' })
    const buffer = Buffer.from(base64, 'base64')
    const info = await scanTemplateBuffer(buffer)
    res.json({ ...info, kind: 'uploaded' })
  } catch (e) {
    console.error('spec-scan-template error:', e.message)
    res.status(400).json({ error: e.message || 'Failed to scan template' })
  }
})

app.post('/api/spec-docx', async (req, res) => {
  try {
    const { values, filename, templateBase64 } = req.body || {}
    if (!values || typeof values !== 'object') {
      return res.status(400).json({ error: 'values object required' })
    }
    const buffer = templateBase64
      ? await generateFromBuffer(Buffer.from(templateBase64, 'base64'), values)
      : await generateSpecDocx(values)
    const safe = (filename || values.INTERFACE_NAME || 'spec')
      .replace(/[^a-z0-9]+/gi, '_').slice(0, 80)
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document')
    res.setHeader('Content-Disposition', `attachment; filename="${safe}.docx"`)
    res.send(buffer)
  } catch (e) {
    console.error('spec-docx error:', e.message)
    res.status(500).json({ error: e.message || 'Failed to generate document' })
  }
})

// ── CPI Trace fetch ────────────────────────────────────────────────────────
// Reads Message Processing Logs and trace data from the user's CPI tenant.
// Credentials (clientid/clientsecret) are passed per-request and never logged.

function validateTenantInput(req, res) {
  const { tenantUrl, tokenUrl, clientId, clientSecret } = req.body || {}
  if (!tenantUrl || !tokenUrl || !clientId) {
    res.status(400).json({ error: 'tenantUrl, tokenUrl, clientId required' })
    return null
  }
  if (!isAllowedUrl(tenantUrl) || !isAllowedUrl(tokenUrl)) {
    res.status(400).json({ error: 'Tenant or token URL not on allowlist (must be a *.hana.ondemand.com or *.sap.com host)' })
    return null
  }
  return { tenantUrl, tokenUrl, clientId, clientSecret }
}

app.post('/api/cpi-trace/list', async (req, res) => {
  const creds = validateTenantInput(req, res); if (!creds) return
  const { iflowName, sinceMinutes, top } = req.body || {}
  try {
    const result = await listMessageProcessingLogs({ ...creds, iflowName, sinceMinutes, top })
    res.json(result)
  } catch (err) {
    console.error('cpi-trace/list error:', err.message)
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.post('/api/cpi-trace/fetch', async (req, res) => {
  const creds = validateTenantInput(req, res); if (!creds) return
  const { messageGuid } = req.body || {}
  if (!messageGuid) return res.status(400).json({ error: 'messageGuid required' })
  try {
    const result = await fetchMessageTrace({ ...creds, messageGuid })
    res.json(result)
  } catch (err) {
    console.error('cpi-trace/fetch error:', err.message)
    res.status(err.status || 500).json({ error: err.message })
  }
})

app.post('/api/cpi-trace/payload', async (req, res) => {
  const creds = validateTenantInput(req, res); if (!creds) return
  const { traceMessageId } = req.body || {}
  if (!traceMessageId) return res.status(400).json({ error: 'traceMessageId required' })
  try {
    const result = await fetchTracePayload({ ...creds, traceMessageId })
    res.json(result)
  } catch (err) {
    console.error('cpi-trace/payload error:', err.message)
    res.status(err.status || 500).json({ error: err.message })
  }
})

// ── Static (production) ───────────────────────────────────────────────────
if (process.env.NODE_ENV === 'production') {
  const distPath = join(__dirname, '../dist')
  app.use(express.static(distPath))
  app.get('*', (req, res) => res.sendFile(join(distPath, 'index.html')))
}

app.listen(PORT, () => {
  const key   = process.env.ANTHROPIC_API_KEY || ''
  const keyOk = key.startsWith('sk-ant-') && key.length > 20
  console.log(`\nShipBridge API  http://localhost:${PORT}  [model: ${MODEL}]`)
  if (!keyOk) console.log('  WARNING: ANTHROPIC_API_KEY missing — add to .env and restart')
  else        console.log('  API key: configured')
  console.log('')
})
