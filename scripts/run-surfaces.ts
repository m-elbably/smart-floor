import { checkSurfaces } from '../src/ai/evaluation/evaluate-surfaces'

const mode = process.argv[2]
if (!mode) {
  console.log(JSON.stringify(await checkSurfaces()))
} else {
  const { compare } = await import('./compare-surfaces')
  const rows = await compare(mode === '--mock-selection' ? undefined : mode, process.argv[3] === 'diagnostic')
  console.log(JSON.stringify({ experiment: 'U04', count: rows.length, correct: rows.filter((r) => r.correct).length }))
}
