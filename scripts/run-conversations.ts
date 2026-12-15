import { evaluate } from '../src/ai/evaluation/evaluate-conversations'

const rows = await evaluate(process.argv[2])
const failures = rows.filter(
  (r) => !r.completed || !r.retained || r.accidental || r.repeated || r.extra || r.semantic !== r.tools || r.correct !== r.tools
)
console.log(JSON.stringify({ passed: rows.length - failures.length, total: rows.length, failed: failures.map((r) => r.scenario) }))
if (failures.length) process.exitCode = 1
