import { compare } from '../src/ai/evaluation/evaluate-surfaces'
const rows = await compare(
  process.argv[2],
  process.argv[3] === 'diagnostic' ? 2048 : 512,
  process.argv[3] === 'diagnostic' ? 1 : 5
)
console.log(JSON.stringify({ count: rows.length, correct: rows.filter((r) => r.correct).length }))
