import assert from 'node:assert/strict'
import test from 'node:test'
import { aggregateOverview, foldOverview, foldUsageRecords } from '../lib/overview.js'

const event = (type, data, time) => ({ type, data, ...(time === undefined ? {} : { time }) })
const header = (provider, model) => event('request/header', { header: { config: { provider, model } } })
const message = (input, output, time) => event('assistant/message', { usage: { inputTokens: input, outputTokens: output, totalTokens: input + output } }, time)

const entries = [
  {
    id: 's1',
    cwd: 'C:/work/a',
    events: [
      header('deepseek', 'deepseek-chat'),
      message(100, 50, 1_700_000_000_000),
      message(200, 80, 1_700_008_600_000),
    ],
  },
  {
    id: 's2',
    cwd: 'C:/work/b',
    events: [
      header('deepseek', 'deepseek-chat'),
      message(50, 25, 1_700_017_200_000),
      header('workbuddy', 'hy4'),
      message(10, 5, 1_700_017_300_000),
    ],
  },
  {
    id: 's3',
    cwd: 'C:/work/a',
    events: [
      // A selection with no request must not create a record.
      event('model/selection', { provider: 'deepseek', model: 'deepseek-chat' }),
    ],
  },
]

test('foldUsageRecords emits one record per billed message with the actual model', () => {
  const records = foldUsageRecords(entries)
  assert.equal(records.length, 4)
  assert.equal(records[0].model, 'hy4', 'most recent first')
  assert.equal(records[3].model, 'deepseek-chat')
  assert.equal(records[3].cwd, 'C:/work/a')
  assert.equal(records[3].total, 150)
  assert.equal(records[3].calls, 1)
})

test('aggregateOverview groups by provider, model, workspace, day and session', () => {
  const result = aggregateOverview(foldUsageRecords(entries))
  assert.equal(result.totals.total, 520)
  assert.equal(result.totals.calls, 4)
  assert.equal(result.scope.workspaces, 2)
  assert.equal(result.scope.sessions, 2)
  assert.equal(result.scope.providers, 2)
  assert.equal(result.scope.models, 2)
  assert.equal(result.byProvider.length, 2)
  assert.equal(result.byProvider[0].provider, 'deepseek')
  assert.equal(result.byProvider[0].total, 505)
  assert.equal(result.byModel.length, 2)
  assert.equal(result.byModel[0].total, 505)
  assert.equal(result.byWorkspace.length, 2)
  assert.equal(result.byWorkspace[0].cwd, 'C:/work/a')
  assert.equal(result.byWorkspace[0].calls, 2)
  assert.equal(result.bySession.length, 2)
  assert.equal(result.byDay.length, 1, 'all four calls fall on the same local day')
})

test('foldOverview caps records deterministically', () => {
  const result = foldOverview(entries, { maxRecords: 2 })
  assert.equal(result.records.length, 2)
  // Totals still cover every record, not just the capped detail list.
  assert.equal(result.totals.calls, 4)
})

test('a session with no billed message produces an empty overview', () => {
  const result = foldOverview([{ id: 'empty', cwd: null, events: entries[2].events }])
  assert.equal(result.records.length, 0)
  assert.equal(result.totals.calls, 0)
  assert.equal(result.scope.sessions, 0)
})
