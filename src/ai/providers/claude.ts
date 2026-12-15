import {
  contents,
  fn,
  incomplete,
  invalid,
  list,
  refused,
  string,
  textBlock,
  type Exchange,
  type WireReply
} from './contract'
export function messages(x: Exchange) {
  const { system, items } = contents(x, 'messages')
  return {
    model: x.model,
    max_tokens: 4096,
    system: system || undefined,
    messages: items,
    ...(x.effort ? { thinking: { type: 'adaptive' }, output_config: { effort: x.effort } } : {}),
    tool_choice: x.choice === 'text' && x.tools.length ? { type: 'none' } : undefined,
    tools: x.tools.length
      ? x.tools.map(({ function: f }) => ({ name: f.name, description: f.description, input_schema: f.parameters }))
      : undefined
  }
}
export function readMessages(body: Record<string, unknown>): WireReply {
  if (body.stop_reason === 'refusal') throw Error(refused)
  if (!['tool_use', 'end_turn', 'stop_sequence'].includes(String(body.stop_reason))) throw Error(incomplete)
  if (body.role !== 'assistant' || body.type !== 'message') throw Error(invalid)
  const native = list(body.content),
    calls = []
  let text = ''
  for (const block of native) {
    if (block.type === 'tool_use') calls.push(fn(block.id, block.name, block.input))
    else if (block.type === 'text') text += textBlock(block.text)
    else if (block.type === 'thinking') {
      string(block.signature)
      textBlock(block.thinking)
    } else if (block.type === 'redacted_thinking') string(block.data)
    else throw Error(invalid)
  }
  if (!!calls.length !== (body.stop_reason === 'tool_use')) throw Error(invalid)
  return { text, calls, native: native.filter((b) => b.type !== 'text' || b.text !== '') }
}
