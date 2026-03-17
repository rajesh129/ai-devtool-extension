import type { AIExplanation, ErrorPayload, SourceContext } from '../types'
import { collectImports } from './sourcereader'

export const SYSTEM_PROMPT = `You are an expert JavaScript debugger embedded in browser DevTools.

When given a browser error WITH source code, you must:
1. Identify the exact line causing the error (marked with →)
2. Explain what is wrong with that specific code
3. Provide a corrected version of the problematic code block

When given a browser error WITHOUT source code, give general guidance.

Always respond in EXACTLY this format:

## WHAT
1-2 sentence plain English explanation.

## WHY
Root cause referencing the specific code if available.

## FIX
Numbered steps. Include a corrected code block if source was provided:
\`\`\`
// corrected code here
\`\`\`

Rules:
- Never skip a section
- Reference actual variable names and line numbers from the source
- If source is minified and unreadable, say so explicitly`

export function buildUserMessage(
  payload: ErrorPayload,
  sourceContext?: SourceContext | null
): string {
  const parts: string[] = []

  console.log('[AI DevTools] buildUserMessage sourceContext:',
    sourceContext
      ? `${sourceContext.originalFile ?? sourceContext.fileName} — ${sourceContext.lines.length} lines`
      : 'null — no source available'
  )

  if (payload.framework) parts.push(`**Framework:** ${payload.framework}`)
  parts.push(`**Error:** ${payload.message}`)
  parts.push(`**Type:** ${payload.type}`)
  parts.push(`**Page:** ${payload.pageUrl}`)

  if (sourceContext && !sourceContext.isMinified) {
    const fileName = sourceContext.originalFile ?? sourceContext.fileName
    parts.push(`**File:** ${fileName}`)
    parts.push(`**Error at line:** ${sourceContext.errorLine}`)

    const imports = sourceContext.fullSource
      ? collectImports(sourceContext.fullSource)
      : ''

    const numbered = sourceContext.lines.map((line, i) => {
      const lineNum = sourceContext.startLine + i
      const marker  = lineNum === sourceContext.errorLine ? '→ ' : '  '
      return `${marker}${String(lineNum).padStart(4)} | ${line}`
    }).join('\n')

    const codeSection = imports
      ? `// --- imports ---\n${imports}\n\n// --- error location ---\n${numbered}`
      : numbered

    parts.push(`\n**Source code (enclosing block, line ${sourceContext.startLine}–${sourceContext.startLine + sourceContext.lines.length - 1}):**`)
    parts.push(`\`\`\`typescript\n${codeSection}\n\`\`\``)
    parts.push(`\nThe error occurred at the line marked →. Explain what this specific code is doing wrong.`)

  } else if (sourceContext?.isMinified) {
    parts.push(`**Note:** Source is minified — no original code available.`)
    if (payload.stack) parts.push(`**Stack:**\n\`\`\`\n${payload.stack}\n\`\`\``)

  } else {
    if (payload.source) parts.push(`**Source:** ${payload.source}`)
    if (payload.line)   parts.push(`**Location:** line ${payload.line}`)
    if (payload.stack)  parts.push(`**Stack:**\n\`\`\`\n${payload.stack}\n\`\`\``)
  }

  return parts.join('\n\n')
}

// Parses the wrapper API reply field (stringified JSON)
// Maps: plain_explanation → what, why_it_happened → why, fix_steps + code_fix → fix
export function parseReply(reply: string): AIExplanation {
  try {
    // Import or inline the same repair — for prompt.ts, inline a simple version
    const safeReply = reply.trim().endsWith('}')
      ? reply
      : reply + (reply.includes('"code_fix"') ? '"}' : '"}')

    const parsed = JSON.parse(safeReply)

    const fixSteps = Array.isArray(parsed.fix_steps)
      ? parsed.fix_steps
          .map((step: string, i: number) => `${i + 1}. ${step}`)
          .join('\n')
      : ''

    const codeFix = parsed.code_fix && parsed.code_fix !== 'null'
      ? `\n\n\`\`\`\n${parsed.code_fix}\n\`\`\``
      : ''

    return {
      what: parsed.plain_explanation ?? '',
      why:  parsed.why_it_happened   ?? '',
      fix:  fixSteps + codeFix,
    }

  } catch {
    return {
      what: 'Could not parse AI response.',
      why:  'The reply was truncated or in an unexpected format.',
      fix:  reply,
    }
  }
}

// Parses the raw streamed text into the three sections
export function parseExplanation(raw: string) {
  const what = extractSection(raw, 'WHAT')
  const why  = extractSection(raw, 'WHY')
  const fix  = extractSection(raw, 'FIX')
  return { what, why, fix }
}

function extractSection(text: string, section: string): string {
  const regex = new RegExp(
    `## ${section}\\s*([\\s\\S]*?)(?=\\n## [A-Z]+|$)`,
    'i'
  )
  const match = text.match(regex)
  return match ? match[1].trim() : ''
}