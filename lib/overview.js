/**
 * Pure folds that turn many local Session logs into one API-usage overview.
 *
 * The official API only exposes an account balance: it has no public endpoint
 * that says which people or devices share a key, and no browsable usage-log
 * API. The only trustworthy data available here is DSH's own local logs, so
 * this module aggregates those and labels the result as local-only.
 *
 * Nothing here performs I/O or reads a credential.
 */
import { addUsage, createUsage } from './usage.js'

/** A validated provider/model route from a request header. */
function routeOf(selection) {
  if (selection === null || typeof selection !== 'object') return undefined
  if (typeof selection.provider !== 'string' || selection.provider.length === 0) return undefined
  if (typeof selection.model !== 'string' || selection.model.length === 0) return undefined
  return {
    provider: selection.provider,
    model: selection.model,
    ...typeof selection.reasoningEffort === 'string' && selection.reasoningEffort.length > 0
      ? { reasoningEffort: selection.reasoningEffort }
      : {},
  }
}

/** Local calendar day key, so "today" matches the user's clock. */
function dayOf(timestamp) {
  if (typeof timestamp !== 'number' || !Number.isFinite(timestamp) || timestamp <= 0) return null
  const date = new Date(timestamp)
  const pad = (value) => String(value).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

/**
 * Extract one record per billed assistant message from a set of local sessions.
 *
 * Attribution uses the last `request/header` (the model that actually ran), not
 * the user's latest `model/selection`. A selection without a following request
 * is not a call and produces no record.
 *
 * @param {ReadonlyArray<{ id: string, cwd?: string | null, events: readonly unknown[] }>} entries
 * @returns {Array<{ sessionId: string, cwd: string | null, time: number | null, provider: string, model: string, reasoningEffort: string | null, input: number, output: number, cacheRead: number, cacheWrite: number, total: number, calls: number }>}
 */
export function foldUsageRecords(entries) {
  const records = []
  for (const entry of entries) {
    if (entry === null || typeof entry !== 'object') continue
    const events = Array.isArray(entry.events) ? entry.events : []
    let route = null
    for (const event of events) {
      if (event === null || typeof event !== 'object') continue
      if (event.type === 'request/header') {
        const candidate = routeOf(event.data?.header?.config)
        if (candidate !== undefined) route = candidate
        continue
      }
      if (event.type !== 'assistant/message') continue
      const sample = event.data?.usage
      if (sample === undefined || sample === null) continue
      const actual = route ?? { provider: 'unknown', model: 'unknown' }
      const bucket = addUsage(createUsage(), sample)
      records.push({
        sessionId: typeof entry.id === 'string' ? entry.id : '',
        cwd: typeof entry.cwd === 'string' && entry.cwd.length > 0 ? entry.cwd : null,
        time: typeof event.time === 'number' && Number.isFinite(event.time) && event.time > 0
          ? event.time
          : null,
        provider: actual.provider,
        model: actual.model,
        reasoningEffort: actual.reasoningEffort ?? null,
        input: bucket.input,
        output: bucket.output,
        cacheRead: bucket.cacheRead,
        cacheWrite: bucket.cacheWrite,
        total: bucket.total,
        calls: bucket.calls,
      })
    }
  }
  records.sort((left, right) => (right.time ?? 0) - (left.time ?? 0))
  return records
}

/** A grouping bucket that keeps distinct session/workspace sets until finalize. */
function bucket(extra) {
  return {
    ...extra,
    calls: 0,
    input: 0,
    output: 0,
    cacheRead: 0,
    cacheWrite: 0,
    total: 0,
    sessions: new Set(),
    workspaces: new Set(),
  }
}

function add(bucketValue, record) {
  bucketValue.calls += 1
  bucketValue.input += record.input
  bucketValue.output += record.output
  bucketValue.cacheRead += record.cacheRead
  bucketValue.cacheWrite += record.cacheWrite
  bucketValue.total += record.total
  if (record.sessionId.length > 0) bucketValue.sessions.add(record.sessionId)
  if (record.cwd !== null) bucketValue.workspaces.add(record.cwd)
}

function finalize(bucketValue) {
  const { sessions, workspaces, ...rest } = bucketValue
  return { ...rest, sessions: sessions.size, workspaces: workspaces.size }
}

function byTotal(left, right) {
  return right.total - left.total || right.calls - left.calls
}

/**
 * Aggregate flat usage records by provider, model, day, workspace and session.
 *
 * @param {ReadonlyArray<ReturnType<typeof foldUsageRecords>[number]>} records
 * @returns {{
 *   totals: object,
 *   byProvider: object[],
 *   byModel: object[],
 *   byDay: object[],
 *   byWorkspace: object[],
 *   bySession: object[],
 *   scope: object,
 * }}
 */
export function aggregateOverview(records) {
  const all = bucket({})
  const providers = new Map()
  const models = new Map()
  const days = new Map()
  const workspaces = new Map()
  const sessions = new Map()
  const providerSet = new Set()
  const workspaceSet = new Set()
  const sessionSet = new Set()
  const daySet = new Set()
  let firstTime = null
  let lastTime = null

  for (const record of records) {
    add(all, record)
    providerSet.add(record.provider)
    if (record.cwd !== null) workspaceSet.add(record.cwd)
    if (record.sessionId.length > 0) sessionSet.add(record.sessionId)
    if (record.time !== null) {
      if (firstTime === null || record.time < firstTime) firstTime = record.time
      if (lastTime === null || record.time > lastTime) lastTime = record.time
    }

    let value = providers.get(record.provider)
    if (value === undefined) {
      value = bucket({ provider: record.provider })
      providers.set(record.provider, value)
    }
    add(value, record)

    const effort = record.reasoningEffort ?? ''
    const modelKey = `${record.provider}\u0000${record.model}\u0000${effort}`
    value = models.get(modelKey)
    if (value === undefined) {
      value = bucket({
        provider: record.provider,
        model: record.model,
        ...effort === '' ? {} : { reasoningEffort: effort },
      })
      models.set(modelKey, value)
    }
    add(value, record)

    const day = dayOf(record.time)
    if (day !== null) {
      daySet.add(day)
      value = days.get(day)
      if (value === undefined) {
        value = bucket({ day })
        days.set(day, value)
      }
      add(value, record)
    }

    if (record.cwd !== null) {
      value = workspaces.get(record.cwd)
      if (value === undefined) {
        value = bucket({ cwd: record.cwd })
        workspaces.set(record.cwd, value)
      }
      add(value, record)
    }

    if (record.sessionId.length > 0) {
      value = sessions.get(record.sessionId)
      if (value === undefined) {
        value = bucket({ sessionId: record.sessionId, cwd: record.cwd, time: record.time })
        sessions.set(record.sessionId, value)
      }
      add(value, record)
      if (record.time !== null && (value.time === null || record.time < value.time)) value.time = record.time
    }
  }

  return {
    totals: finalize(all),
    byProvider: [...providers.values()].map(finalize).sort(byTotal),
    byModel: [...models.values()].map(finalize).sort(byTotal),
    byDay: [...days.values()].map(finalize).sort((left, right) => left.day.localeCompare(right.day)),
    byWorkspace: [...workspaces.values()].map(finalize).sort(byTotal),
    bySession: [...sessions.values()].map(finalize).sort((left, right) => (right.time ?? 0) - (left.time ?? 0) || byTotal(left, right)),
    scope: {
      records: records.length,
      providers: providerSet.size,
      models: models.size,
      sessions: sessionSet.size,
      workspaces: workspaceSet.size,
      days: daySet.size,
      firstTime,
      lastTime,
    },
  }
}

/**
 * Fold a set of local session entries into a complete overview payload.
 *
 * @param {ReadonlyArray<{ id: string, cwd?: string | null, events: readonly unknown[] }>} entries
 * @param {{ maxRecords?: number }} [options]
 */
export function foldOverview(entries, options = {}) {
  const records = foldUsageRecords(entries)
  const limit = typeof options.maxRecords === 'number' && Number.isFinite(options.maxRecords)
    ? Math.max(1, Math.floor(options.maxRecords))
    : 5_000
  return { ...aggregateOverview(records), records: records.slice(0, limit) }
}
