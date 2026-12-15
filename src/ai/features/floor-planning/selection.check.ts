import assert from 'node:assert/strict'
import { compare } from '@/ai/evaluation/evaluate-surfaces'
const rows = await compare()
assert.equal(rows.length, 50)
assert(rows.every((row) => row.correct))
