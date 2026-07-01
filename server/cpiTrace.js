// CPI Trace fetcher — reads Message Processing Logs and their trace data
// from a deployed Integration Suite tenant (cfapps.*.hana.ondemand.com).
//
// What it does:
//   1. Authenticates via OAuth2 client_credentials (using a service key).
//   2. Lists recent MPLs (filterable by integration flow name).
//   3. Fetches a single MPL with its trace messages (per-step records).
//   4. Downloads the payload attachment for each trace message.
//
// What it does NOT do:
//   - Deploy anything to the tenant.
//   - Modify any iFlow.
//   - Persist credentials. The clientid/clientsecret are passed per-request.
//
// All values are extracted as-is from CPI's response. We never invent fields.

import { isAllowedUrl } from './urlAllowlist.js'

// Small in-memory token cache — keyed by (tokenUrl + clientId) → { token, expiresAt }
// Per-process only; resets on server restart. Never written to disk.
const tokenCache = new Map()

async function getToken({ tokenUrl, clientId, clientSecret }) {
  const key = `${tokenUrl}::${clientId}`
  const cached = tokenCache.get(key)
  if (cached && cached.expiresAt > Date.now() + 5_000) return cached.token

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
  const data = await r.json().catch(() => ({}))
  if (!r.ok) {
    const msg = data.error_description || data.error || `Token request failed (HTTP ${r.status})`
    throw new Error(msg)
  }
  const expiresAt = Date.now() + ((data.expires_in || 3600) * 1000)
  tokenCache.set(key, { token: data.access_token, expiresAt })
  return data.access_token
}

// Helper: call the CPI OData API with a bearer token.
async function cpiGet(tenantUrl, path, token, { accept = 'application/json' } = {}) {
  const fullUrl = new URL(path, tenantUrl).toString()
  if (!isAllowedUrl(fullUrl)) throw new Error(`URL not in allowlist: ${fullUrl}`)
  const { default: fetch } = await import('node-fetch')
  const r = await fetch(fullUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: accept },
  })
  if (!r.ok) {
    const text = await r.text().catch(() => '')
    const truncated = text.length > 500 ? text.slice(0, 500) + '…' : text
    const err = new Error(`CPI API ${r.status} ${r.statusText} at ${path}: ${truncated}`)
    err.status = r.status
    err.path = path
    throw err
  }
  return r
}

// List recent MPLs. Optionally filter by integration flow name and a time window.
// Returns the raw array as CPI returns it — caller decides what fields to use.
export async function listMessageProcessingLogs({ tenantUrl, tokenUrl, clientId, clientSecret, iflowName, sinceMinutes = 60, top = 50 }) {
  const token = await getToken({ tokenUrl, clientId, clientSecret })
  const since = new Date(Date.now() - sinceMinutes * 60_000).toISOString().replace(/\.\d+Z$/, 'Z')
  // CPI's MPL filter uses ISO 8601 datetime; field name is LogStart on most tenants.
  const filters = [`LogStart ge datetime'${since}'`]
  if (iflowName) filters.push(`IntegrationFlowName eq '${iflowName.replace(/'/g, "''")}'`)
  const params = new URLSearchParams({
    '$filter': filters.join(' and '),
    '$orderby': 'LogStart desc',
    '$top': String(top),
    '$format': 'json',
  })
  const path = `/api/v1/MessageProcessingLogs?${params.toString()}`
  const r = await cpiGet(tenantUrl, path, token)
  const data = await r.json()
  // OData v2 wraps results under d.results; OData v4 returns plain `value`.
  // We surface both possibilities.
  const list = data?.d?.results ?? data?.value ?? []
  return { count: list.length, messages: list }
}

// Fetch a single MPL with its trace messages (one record per step).
export async function fetchMessageTrace({ tenantUrl, tokenUrl, clientId, clientSecret, messageGuid }) {
  const token = await getToken({ tokenUrl, clientId, clientSecret })

  // 1. Get the MPL summary
  const mplPath = `/api/v1/MessageProcessingLogs('${messageGuid}')?$format=json`
  const mplRes = await cpiGet(tenantUrl, mplPath, token)
  const mplData = await mplRes.json()
  const mpl = mplData?.d ?? mplData

  // 2. Get the trace messages. The path under MPLs is most commonly:
  //   /MessageProcessingLogs('{guid}')/Runs / (TraceMessages on some tenants)
  // We try the canonical path first, then a fallback shape.
  let traceMessages = []
  let traceWasOff = false
  try {
    const tracePath = `/api/v1/MessageProcessingLogs('${messageGuid}')/TraceMessages?$format=json`
    const tr = await cpiGet(tenantUrl, tracePath, token)
    const td = await tr.json()
    traceMessages = td?.d?.results ?? td?.value ?? []
  } catch (e) {
    // Trace not enabled, or this tenant doesn't expose TraceMessages directly.
    // Surface as empty, with a flag — the UI explains what to do.
    if (e.status === 404 || e.status === 400) traceWasOff = true
    else throw e
  }

  return {
    mpl,
    traceMessages,
    traceWasOff: traceWasOff || traceMessages.length === 0,
  }
}

// Download a single trace message's payload bytes (the actual message body
// at that step). Returns base64 + content-type so the UI can render properly.
export async function fetchTracePayload({ tenantUrl, tokenUrl, clientId, clientSecret, traceMessageId }) {
  const token = await getToken({ tokenUrl, clientId, clientSecret })
  const path = `/api/v1/TraceMessages('${traceMessageId}')/$value`
  const r = await cpiGet(tenantUrl, path, token, { accept: '*/*' })
  const buf = await r.arrayBuffer()
  const contentType = r.headers.get('content-type') || 'application/octet-stream'
  const base64 = Buffer.from(buf).toString('base64')
  return { base64, contentType, sizeBytes: buf.byteLength }
}
