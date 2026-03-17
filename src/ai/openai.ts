import { SYSTEM_PROMPT, buildUserMessage, parseExplanation } from './prompt'
import type { ErrorPayload, AIExplanation, SourceContext } from '../types'

export async function explainError(
  payload: ErrorPayload,
  apiKey: string,
  sourceContext: SourceContext | null,   // ← new param
  onChunk: (chunk: string) => void,
  onDone: (explanation: AIExplanation) => void,
  onError: (message: string) => void
) {
  let fullText = ''
    console.log(buildUserMessage(payload, sourceContext));
    
  try {
    const response = await fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: 'gpt-4o',
        stream: true,
        max_tokens: 1000,
        temperature: 0.2,
        messages: [
          { role: 'system', content: SYSTEM_PROMPT },
          { role: 'user',   content: buildUserMessage(payload, sourceContext) }, // ← pass through
        ],
      }),
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({}))
      onError(err?.error?.message ?? `OpenAI API error: ${response.status}`)
      return
    }

    const reader  = response.body!.getReader()
    const decoder = new TextDecoder()

    while (true) {
      const { done, value } = await reader.read()
      if (done) break

      const text  = decoder.decode(value, { stream: true })
      const lines = text.split('\n').filter(l => l.startsWith('data: '))

      for (const line of lines) {
        const data = line.slice(6).trim()
        if (data === '[DONE]') continue
        try {
          const json  = JSON.parse(data)
          const chunk = json.choices?.[0]?.delta?.content ?? ''
          if (chunk) {
            fullText += chunk
            onChunk(chunk)
          }
        } catch { /* malformed chunk — skip */ }
      }
    }

    onDone(parseExplanation(fullText))

  } catch (err: unknown) {
    onError((err as Error)?.message ?? 'Unknown error calling OpenAI')
  }
}