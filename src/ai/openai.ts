import { buildUserMessage, parseReply } from './prompt'
import type { ErrorPayload, AIExplanation, SourceContext } from '../types'

const WRAPPER_API_URL = "http://0.0.0.0:8000/api/v1/chat";


export async function explainError(
  payload: ErrorPayload,
//   apiKey: string,
  sourceContext: SourceContext | null,
  onChunk: (chunk: string) => void,
  onDone: (explanation: AIExplanation) => void,
  onError: (message: string) => void
) {
  try {
    // Build the full prompt — this becomes error_msg
    const errorMsg = buildUserMessage(payload, sourceContext)

    console.log('[AI DevTools] Calling wrapper API with prompt length:', errorMsg.length)

    const response = await fetch(WRAPPER_API_URL, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Auth-Key': `API_KEY_PLACEHOLDER`, // Optional: if your wrapper API requires auth, set it up and include here
        'X-Client-ID': 'X_CLIENT_ID', // Optional: identify your extension
      },
      body: JSON.stringify({
        error_msg:     errorMsg,
        is_web_search: false,
      }),
    })

    if (!response.ok) {
      const err = await response.json().catch(() => ({}))
      onError(err?.message ?? `API error: ${response.status}`)
      return
    }

    const data = await response.json()

    console.log('[AI DevTools] Wrapper response:', {
      model_used:        data.model_used,
      prompt_tokens:     data.prompt_tokens,
      completion_tokens: data.completion_tokens,
      total_tokens:      data.total_tokens,
    })

    if (!data.reply) {
      onError('Empty reply from wrapper API')
      return
    }

    // reply is a stringified JSON — parse it
    const explanation = parseReply(data.reply)

    // Signal loading state to UI before completing
    // onChunk with empty string keeps the "Asking AI..." display visible briefly
    onChunk('')

    onDone(explanation)

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  } catch (err: any) {
    onError(err?.message ?? 'Unknown error calling wrapper API')
  }
}