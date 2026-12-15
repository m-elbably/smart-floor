import { localURL, type Settings } from './provider'
import { endpoint } from './contract'
export const cases: Settings[] = [
  { provider: 'lmstudio', model: 'local', key: '', url: localURL },
  { provider: 'claude', model: 'fixture', key: 'fixture-claude', url: localURL, effort: 'medium' },
  { provider: 'gemini', model: 'fixture', key: 'fixture-gemini', url: localURL, effort: 'high' },
  ...(['chat', 'responses'] as const).map((api) => ({
    provider: 'openai' as const,
    api,
    key: 'fixture-openai',
    model: 'fixture',
    url: localURL,
    effort: 'low' as const
  }))
]
export function fixture(s: Settings, calls: { name: string; args: object }[] = [], stop = '') {
  const api = endpoint(s)
  const text = 'Which room?'
  const usage = {
    input_tokens: 15,
    output_tokens: 8,
    total_tokens: 23,
    input_tokens_details: { cached_tokens: 1 },
    output_tokens_details: { reasoning_tokens: 3 }
  }
  if (api === 'messages')
    return {
      type: 'message',
      role: 'assistant',
      usage: { input_tokens: 15, output_tokens: 8, cache_creation_input_tokens: 3, cache_read_input_tokens: 4 },
      stop_reason: stop === 'short' ? 'max_tokens' : stop ? 'refusal' : calls.length ? 'tool_use' : 'end_turn',
      content: calls.length
        ? [
            { type: 'thinking', thinking: 'private', signature: 'opaque' },
            { type: 'text', text: '' },
            ...calls.map((c, i) => ({ type: 'tool_use', id: 'c' + i, name: c.name, input: c.args }))
          ]
        : [{ type: 'text', text }]
    }
  if (api === 'generateContent')
    return {
      usageMetadata: { promptTokenCount: 15, candidatesTokenCount: 8, thoughtsTokenCount: 3, totalTokenCount: 26 },
      candidates: [
        {
          finishReason: stop === 'short' ? 'MAX_TOKENS' : stop ? 'SAFETY' : 'STOP',
          content: {
            role: 'model',
            parts: calls.length
              ? [
                  { thought: true, thoughtSignature: 'private' },
                  ...calls.map((c, i) => ({
                    thoughtSignature: i ? undefined : 'opaque',
                    functionCall: { ...c, id: i ? 'c' + i : undefined }
                  }))
                ]
              : [{ text }]
          }
        }
      ]
    }
  if (api === 'responses')
    return {
      status: stop === 'short' ? 'incomplete' : 'completed',
      usage,
      output: calls.length
        ? [
            { type: 'message', role: 'assistant', content: [{ type: 'output_text', text: '' }] },
            { type: 'reasoning', summary: [], encrypted_content: 'opaque' },
            ...calls.map((c, i) => ({
              type: 'function_call',
              name: c.name,
              arguments: JSON.stringify(c.args),
              call_id: 'c' + i,
              id: 'fc' + i
            }))
          ]
        : [
            {
              type: 'message',
              role: 'assistant',
              content: [stop ? { type: 'refusal', refusal: 'private' } : { type: 'output_text', text }]
            }
          ]
    }
  return {
    usage: { prompt_tokens: 15, completion_tokens: 8, total_tokens: 23 },
    choices: [
      {
        finish_reason: stop === 'short' ? 'length' : stop ? 'content_filter' : calls.length ? 'tool_calls' : 'stop',
        message: {
          role: 'assistant',
          content: calls.length ? null : text,
          tool_calls: calls.map((c, i) => ({
            type: 'function',
            id: 'c' + i,
            function: { name: c.name, arguments: JSON.stringify(c.args) }
          }))
        }
      }
    ]
  }
}
