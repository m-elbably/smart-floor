import {
  contents,
  fn,
  incomplete,
  invalid,
  list,
  record,
  refused,
  string,
  type Exchange,
  type WireReply
} from './contract'
export function generateContent(x: Exchange) {
  const { system, items } = contents(x, 'generateContent')
  const functionDeclarations = x.tools.map(({ function: f }) => ({
    name: f.name,
    description: f.description,
    parametersJsonSchema: f.parameters
  }))
  return {
    systemInstruction: system ? { parts: [{ text: system }] } : undefined,
    contents: items,
    toolConfig: x.choice === 'text' && x.tools.length ? { functionCallingConfig: { mode: 'NONE' } } : undefined,
    tools: x.tools.length ? [{ functionDeclarations }] : undefined,
    generationConfig: x.effort ? { thinkingConfig: { thinkingLevel: x.effort.toUpperCase() } } : undefined
  }
}
export function readContent(body: Record<string, unknown>): WireReply {
  if (body.promptFeedback && record(body.promptFeedback).blockReason) throw Error(refused)
  const candidates = list(body.candidates)
  if (candidates.length !== 1) throw Error(invalid)
  const [c] = candidates
  if (c.finishReason === 'MAX_TOKENS') throw Error(incomplete)
  if (c.finishReason === 'MALFORMED_FUNCTION_CALL' || c.finishReason === 'UNEXPECTED_TOOL_CALL') throw Error(invalid)
  if (
    ['SAFETY', 'RECITATION', 'BLOCKLIST', 'PROHIBITED_CONTENT', 'SPII', 'IMAGE_SAFETY'].includes(String(c.finishReason))
  )
    throw Error(refused)
  if (c.finishReason !== 'STOP') throw Error(invalid)
  const content = record(c.content)
  if (content.role !== 'model') throw Error(invalid)
  const native = list(content.parts),
    calls = []
  let text = ''
  for (const part of native) {
    if (part.thoughtSignature !== undefined) string(part.thoughtSignature)
    if (part.thought !== undefined && typeof part.thought !== 'boolean') throw Error(invalid)
    if (
      Object.keys(part).some(
        (k) => !['thought', 'thoughtSignature', 'functionCall', 'text', 'partMetadata'].includes(k)
      )
    )
      throw Error(invalid)
    if (part.functionCall !== undefined) {
      if (part.thought || part.text !== undefined) throw Error(invalid)
      const item = record(part.functionCall)
      // Some native models identify the call only by order and name.
      const remoteId = item.id === undefined ? undefined : string(item.id)
      calls.push({
        ...fn(remoteId ?? crypto.randomUUID(), item.name, item.args === undefined ? {} : item.args),
        remoteId
      })
    } else if (typeof part.text === 'string') {
      if (!part.thought) text += part.text
    } else if (part.text !== undefined || (!part.thought && !part.thoughtSignature)) throw Error(invalid)
  }
  return { text, calls, native }
}
