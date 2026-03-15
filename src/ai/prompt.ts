import type { ErrorPayload, SourceContext } from '../types'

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

  if (payload.framework) parts.push(`**Framework:** ${payload.framework}`)
  parts.push(`**Error:** ${payload.message}`)
  parts.push(`**Type:** ${payload.type}`)
  parts.push(`**Page:** ${payload.pageUrl}`)

  if (sourceContext) {
    // This is the key upgrade — AI now sees the actual code
    const fileName = sourceContext.originalFile ?? sourceContext.fileName
    parts.push(`**File:** ${fileName}`)
    parts.push(`**Error at line:** ${sourceContext.errorLine}`)
    parts.push(`\n**Source code (lines ${sourceContext.startLine}–${sourceContext.startLine + sourceContext.lines.length - 1}):**`)

    // Add line numbers and highlight the error line
    const numbered = sourceContext.lines.map((line, i) => {
      const lineNum = sourceContext.startLine + i
      const marker  = lineNum === sourceContext.errorLine ? '→ ' : '  '
      return `${marker}${String(lineNum).padStart(4)} | ${line}`
    }).join('\n')

    parts.push(`\`\`\`\n${numbered}\n\`\`\``)
    parts.push(`\nFocus your fix on the highlighted line (→) and surrounding context.`)
  } else {
    if (payload.source)  parts.push(`**Source:** ${payload.source}`)
    if (payload.line)    parts.push(`**Location:** line ${payload.line}`)
    if (payload.stack)   parts.push(`**Stack:**\n\`\`\`\n${payload.stack}\n\`\`\``)
  }

  return parts.join('\n\n')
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