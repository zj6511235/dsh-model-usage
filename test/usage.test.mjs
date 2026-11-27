import assert from 'node:assert/strict'
import test from 'node:test'
import { addUsage, cacheHitRate, createUsage, foldSessionUsage } from '../lib/usage.js'

const event = (type, data) => ({ type, data })

test('addUsage keeps the four disjoint counts and prefers a valid declared total', () => {
  const usage = createUsage()
  addUsage(usage, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200, cacheWriteTokens: 10, totalTokens: 360 })
  assert.deepEqual(usage, { input: 100, output: 50, cacheRead: 200, cacheWrite: 10, total: 360, calls: 1 })
})

test('addUsage sums the parts when no usable total is reported', () => {
  const usage = createUsage()
  addUsage(usage, { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200, cacheWriteTokens: 10 })
  addUsage(usage, { inputTokens: 1, outputTokens: 2 })
  assert.equal(usage.total, 363)
  assert.equal(usage.calls, 2)
})

test('foldSessionUsage attributes usage to the request header, not a newer selection', () => {
  const folded = foldSessionUsage([
    event('model/selection', { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }),
    event('request/header', { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' } } }),
    event('assistant/message', { usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200 } }),
    event('model/selection', { provider: 'workbuddy', model: 'hy4' }),
    event('request/header', { header: { config: { provider: 'workbuddy', model: 'hy4' } } }),
    event('assistant/message', { usage: { inputTokens: 10, outputTokens: 5, cacheReadTokens: 20 } }),
  ])
  assert.equal(folded.current.provider, 'workbuddy')
  assert.equal(folded.current.model, 'hy4')
  assert.equal(folded.lastUsed.provider, 'workbuddy')
  assert.equal(folded.requests, 2)
  assert.equal(folded.usage.input, 110)
  assert.equal(folded.usage.output, 55)
  assert.equal(folded.usage.cacheRead, 220)
  assert.equal(folded.usage.total, 385)
  assert.equal(folded.byModel.length, 2)
  assert.equal(folded.byModel[0].provider, 'deepseek-official')
  assert.equal(folded.byModel[0].total, 350)
  assert.equal(folded.byModel[1].provider, 'workbuddy')
})

test('foldSessionUsage ignores messages without provider usage and unknown events', () => {
  const folded = foldSessionUsage([
    event('assistant/message', { usage: undefined }),
    event('assistant/message', { usage: null }),
    event('user/message', { content: [] }),
    event('assistant/message', { usage: { outputTokens: 7 } }),
  ])
  assert.equal(folded.usage.calls, 1)
  assert.equal(folded.usage.output, 7)
  assert.equal(folded.current, null)
  assert.equal(folded.byModel[0].provider, 'unknown')
})

test('foldSessionUsage splits buckets by reasoning effort and counts billed calls', () => {
  const folded = foldSessionUsage([
    event('request/header', { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' } } }),
    event('assistant/message', { usage: { outputTokens: 10 } }),
    event('request/header', { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'low' } } }),
    event('assistant/message', { usage: { outputTokens: 20 } }),
  ])
  assert.equal(folded.requests, 2)
  assert.equal(folded.byModel.length, 2)
  assert.equal(folded.byModel[0].reasoningEffort, 'low')
  assert.equal(folded.byModel[1].reasoningEffort, 'high')
})

test('cacheHitRate uses billed input only', () => {
  assert.equal(cacheHitRate({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 }), null)
  assert.equal(cacheHitRate({ input: 100, output: 0, cacheRead: 300, cacheWrite: 0 }), 0.75)
  assert.equal(cacheHitRate({ input: 100, output: 0, cacheRead: 0, cacheWrite: 100 }), 0)
})
