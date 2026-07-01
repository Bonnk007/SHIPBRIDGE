// Spec Document generation via template substitution.
//
// Two modes:
//   1. Default Motiveminds template — bundled in server/spec_templates/
//   2. User-uploaded template — user drops in any .docx with {{TOKEN}} placeholders
//
// The engine is identical for both: load the .docx (a zip), replace {{TOKEN}}
// occurrences in word/document.xml with values from the model, repack.
// This preserves ALL formatting (logo, fonts, headers, page layout) exactly
// because we're modifying the real .docx, not re-building it.

import JSZip from 'jszip'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { dirname, join } from 'node:path'

const __dirname = dirname(fileURLToPath(import.meta.url))
const DEFAULT_TEMPLATE = join(__dirname, 'spec_templates', 'motiveminds_template.docx')

// XML-escape a value before substituting into the document body.
function xmlEscape(s) {
  return String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

// Substitute all occurrences of {{TOKEN}} for each key in `values`.
function substituteTokens(xml, values) {
  let out = xml
  for (const [key, val] of Object.entries(values)) {
    const needle = `{{${key}}}`
    // Split-join is safe and doesn't need regex escaping.
    out = out.split(needle).join(xmlEscape(val ?? ''))
  }
  return out
}

// Scan an XML string for {{TOKEN}} placeholders. Returns unique tokens.
export function detectTokens(xml) {
  const tokens = new Set()
  const re = /\{\{([A-Z][A-Z0-9_]*)\}\}/g
  let m
  while ((m = re.exec(xml)) !== null) tokens.add(m[1])
  return [...tokens]
}

// Generate a .docx using the DEFAULT Motiveminds template.
// values = { INTERFACE_NAME, VERSION, AUTHOR, ... } — all 16 tokens.
export async function generateSpecDocx(values) {
  const buffer = readFileSync(DEFAULT_TEMPLATE)
  return generateFromBuffer(buffer, values)
}

// Generate a .docx using an uploaded template buffer.
// The uploaded template can contain any {{TOKEN}} names — we just substitute
// whatever's provided in `values`.
export async function generateFromBuffer(templateBuffer, values) {
  const zip = await JSZip.loadAsync(templateBuffer)
  const docFile = zip.file('word/document.xml')
  if (!docFile) throw new Error('Not a valid .docx — missing word/document.xml')
  let xml = await docFile.async('string')
  xml = substituteTokens(xml, values || {})
  zip.file('word/document.xml', xml)
  return zip.generateAsync({ type: 'nodebuffer' })
}

// Given an uploaded template buffer, return the list of tokens it uses.
// Frontend uses this to build a form asking for exactly those values.
export async function scanTemplateBuffer(templateBuffer) {
  const zip = await JSZip.loadAsync(templateBuffer)
  const docFile = zip.file('word/document.xml')
  if (!docFile) throw new Error('Not a valid .docx — missing word/document.xml')
  const xml = await docFile.async('string')
  return { tokens: detectTokens(xml) }
}

// Return the token list for the default Motiveminds template.
// Called once by the frontend to know what fields to render.
export async function scanDefaultTemplate() {
  const buffer = readFileSync(DEFAULT_TEMPLATE)
  return scanTemplateBuffer(buffer)
}
