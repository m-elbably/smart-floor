import {
  contents,
  fn,
  incomplete,
  invalid,
  list,
  parsed,
  refused,
  string,
  record,
  textBlock,
  type Exchange,
  type WireReply
} from './contract'
export function responses(x: Exchange) {
  const { system, items } = contents(x, 'responses')
  return {
    model: x.model,
    store: false,
    instructions: system || undefined,
    reasoning: x.effort ? { effort: x.effort } : undefined,
    input: items,
    tool_choice: x.choice === 'text' && x.tools.length ? 'none' : undefined,
    tools: x.tools.length ? x.tools.map((t) => ({ type: 'function', ...t.function, strict: false })) : undefined
  }
}
export function readResponses(body: Record<string, unknown>): WireReply {
  if (body.status === 'failed') throw Error('Provider request failed.')
  if (body.status === 'incomplete') {
    if (body.incomplete_details && record(body.incomplete_details).reason === 'content_filter') throw Error(refused)
    throw Error(incomplete)
  }
  if (body.status !== 'completed' || body.error) throw Error(invalid)
  const native = list(body.output)
  const calls = []
  let text = ''
  for (const item of native) {
    if (item.status != null && item.status !== 'completed') throw Error(incomplete)
    if (item.id !== undefined) string(item.id)
    if (item.type === 'reasoning') {
      for (const summary of list(item.summary)) {
        if (summary.type !== 'summary_text') throw Error(invalid)
        textBlock(summary.text)
      }
      if (item.encrypted_content != null) string(item.encrypted_content)
      continue
    }
    if (item.type === 'function_call') calls.push(fn(item.call_id, item.name, parsed(item.arguments)))
    else if (item.type === 'message' && item.role === 'assistant') {
      for (const part of list(item.content)) {
        if (part.type === 'refusal') throw Error(refused)
        if (part.type !== 'output_text') throw Error(invalid)
        text += textBlock(part.text)
      }
    } else throw Error(invalid)
  }
  if (calls.length && native.some((r) => r.type === 'reasoning' && !r.encrypted_content))
    throw Error('Missing encrypted continuation.')
  return { native, text, calls }
}
