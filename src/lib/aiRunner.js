const GROOVY_SYSTEM = `You are a SAP CPI Groovy script execution simulator.
Given a Groovy script and the current message exchange state, simulate what the script does.

Return ONLY a valid JSON object — no markdown, no code fences, no explanation before or after:
{"body":"string","headers":{"key":"value"},"properties":{"key":"value"},"removedHeaders":[],"removedProperties":[],"log":"one sentence what happened","error":null}

Rules:
- Preserve all existing headers/properties unless the script explicitly changes them
- If the script removes a header or property (e.g. message.getHeaders().remove("X")), list its name in removedHeaders or removedProperties
- If script throws, set error to the exception message and keep state unchanged
- For XML: produce realistic well-formed XML output
- SAP CPI API: message.getBody(String.class), message.setBody(x), message.getHeaders(), message.setHeader(k,v), messageExchange.setProperty(k,v), messageExchange.getProperty(k), messageExchange.getMessage()
- JSON responses: use json.fieldName dot notation
- If a command/instruction is given, follow it precisely`

const XSLT_SYSTEM = `You are a SAP CPI XSLT transformation simulator.
Given an XSLT and source XML, produce the transformed output.
Return ONLY a valid JSON object — no markdown:
{"body":"transformed XML","headers":{},"properties":{},"log":"what the transform did","error":null}`

const MAPPING_SYSTEM = `You are a SAP CPI Message Mapping simulator.
Given source structure and mapping rules, produce mapped output.
Return ONLY a valid JSON object — no markdown:
{"body":"mapped XML string","headers":{},"properties":{},"log":"what was mapped","error":null}`

function getSystem(kind) {
  if (kind === 'XSLT')          return XSLT_SYSTEM
  if (kind === 'MessageMapping') return MAPPING_SYSTEM
  return GROOVY_SYSTEM
}

function safeParseJSON(raw) {
  // Strip markdown fences
  let s = raw.replace(/^```json\s*/,'').replace(/^```\s*/,'').replace(/\s*```$/,'').trim()

  // Try direct parse
  try { return JSON.parse(s) } catch {}

  // Find first { and last } and try that
  const start = s.indexOf('{')
  const end   = s.lastIndexOf('}')
  if (start >= 0 && end > start) {
    try { return JSON.parse(s.slice(start, end + 1)) } catch {}
  }

  // Last resort — extract fields manually
  const body  = s.match(/"body"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] || ''
  const log   = s.match(/"log"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] || 'Executed'
  const error = s.match(/"error"\s*:\s*"((?:[^"\\]|\\.)*)"/)?.[1] || null
  return { body: body || null, headers: {}, properties: {}, log, error }
}

export async function runAIStep(step, exchangeBefore, onChunk) {
  const script  = step.config?.preview || step.config?.xsltContent || '// script not available'
  const command = step.config?._command || ''

  const commandLine = command ? `\n\nSpecial instruction: ${command}` : ''
  const userMsg = `${step.kind} script:
\`\`\`
${script}
\`\`\`

Current message exchange:
Headers: ${JSON.stringify(exchangeBefore.headers, null, 2)}
Properties: ${JSON.stringify(exchangeBefore.properties, null, 2)}
Body:
${(exchangeBefore.body || '').slice(0, 2000)}
${commandLine}

Simulate execution and return the resulting state as JSON.`

  const response = await fetch('/api/simulate', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ system: getSystem(step.kind), message: userMsg })
  })

  if (!response.ok) {
    const err = await response.json().catch(() => ({ error: 'Server error' }))
    throw new Error(err.error || `HTTP ${response.status}`)
  }

  const reader  = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = '', full = ''

  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const lines = buffer.split('\n')
    buffer = lines.pop()
    for (const line of lines) {
      if (!line.startsWith('data: ')) continue
      const data = line.slice(6)
      if (data === '[DONE]') continue
      try {
        const ev = JSON.parse(data)
        if (ev.type === 'content_block_delta' && ev.delta?.type === 'text_delta') {
          full += ev.delta.text
          onChunk?.(full)
        }
      } catch {}
    }
  }

  let parsed
  try {
    parsed = safeParseJSON(full)
  } catch (e) {
    return {
      newExchange: exchangeBefore,
      log: 'AI returned invalid JSON — try again',
      error: `JSON parse error: ${e.message}. Raw: ${full.slice(0,100)}`
    }
  }

  const newExchange = {
    headers:    { ...exchangeBefore.headers,    ...(parsed.headers    || {}) },
    properties: { ...exchangeBefore.properties, ...(parsed.properties || {}) },
    body: parsed.body != null ? parsed.body : exchangeBefore.body
  }

  // Apply explicit deletions so removed headers/properties don't linger
  if (Array.isArray(parsed.removedHeaders)) {
    for (const k of parsed.removedHeaders) delete newExchange.headers[k]
  }
  if (Array.isArray(parsed.removedProperties)) {
    for (const k of parsed.removedProperties) delete newExchange.properties[k]
  }

  return {
    newExchange,
    log:   parsed.log   || 'Executed',
    error: parsed.error || null
  }
}
