/**
 * Pure folds over a Session log for the model-usage panel.
 *
 * The figures are the provider's own token counts as logged on
 * `assistant/message` events. No request is sent and no estimate is invented:
 * when a provider reports no usage, that step simply adds nothing.
 */

/** @typedef {{ input: number, output: number, cacheRead: number, cacheWrite: number, total: number, calls: number }} Usage */

/** A zeroed usage bucket. */
export function createUsage() {
  return { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0 }
}

/** Read one non-negative integer count. */
function count(value) {
  return typeof value === 'number' && Number.isFinite(value) && value > 0 ? Math.floor(value) : 0
}

/** Validate a recorded provider/model pair. */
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

/**
 * Add one provider usage record to a bucket.
 *
 * The four counts are disjoint by contract (uncached input, cache read, cache
 * write, output). The declared `totalTokens` is preferred for the total only
 * when it is a sane count; otherwise the four parts are summed so the headline
 * and the breakdown cannot disagree.
 *
 * @param {Usage} target - bucket to mutate.
 * @param {unknown} usage - the logged provider usage.
 * @returns {Usage} the same bucket.
 */
export function addUsage(target, usage) {
  if (usage === null || typeof usage !== 'object') return target
  const input = count(usage.inputTokens)
  const output = count(usage.outputTokens)
  const cacheRead = count(usage.cacheReadTokens)
  const cacheWrite = count(usage.cacheWriteTokens)
  const declared = typeof usage.totalTokens === 'number' && Number.isFinite(usage.totalTokens) && usage.totalTokens >= 0
    ? Math.floor(usage.totalTokens)
    : undefined
  target.input += input
  target.output += output
  target.cacheRead += cacheRead
  target.cacheWrite += cacheWrite
  target.total += declared ?? input + output + cacheRead + cacheWrite
  target.calls += 1
  return target
}

/**
 * Fold the complete Session log into billed token usage and its per-model split.
 *
 * `request/header` names the route a following `assistant/message` was billed
 * on; `model/selection` names the user's latest choice, which may not have been
 * used by a request yet. Attribution uses the request header (the model that
 * actually ran); the headline uses the latest selection so a switch is visible
 * immediately.
 *
 * @param {readonly unknown[]} events - the Session's event log.
 * @returns {{
 *   current: { provider: string, model: string, reasoningEffort?: string } | null,
 *   lastUsed: { provider: string, model: string, reasoningEffort?: string } | null,
 *   requests: number,
 *   usage: Usage,
 *   byModel: Array<Usage & { provider: string, model: string }>,
 * }}
 */
export function foldSessionUsage(events) {
  const usage = createUsage()
  const byModel = new Map()
  let lastUsed
  let selected
  for (const event of events) {
    if (event === null || typeof event !== 'object') continue
    if (event.type === 'request/header') {
      const route = routeOf(event.data?.header?.config)
      if (route !== undefined) lastUsed = route
      continue
    }
    if (event.type === 'model/selection') {
      const route = routeOf(event.data)
      if (route !== undefined) selected = route
      continue
    }
    if (event.type !== 'assistant/message') continue
    const sample = event.data?.usage
    if (sample === undefined || sample === null) continue
    const route = lastUsed ?? selected ?? { provider: 'unknown', model: 'unknown' }
    const effort = route.reasoningEffort ?? ''
    const key = `${route.provider}\u0000${route.model}\u0000${effort}`
    let bucket = byModel.get(key)
    if (bucket === undefined) {
      bucket = {
        ...createUsage(),
        provider: route.provider,
        model: route.model,
        ...effort === '' ? {} : { reasoningEffort: effort },
      }
      byModel.set(key, bucket)
    }
    addUsage(bucket, sample)
    addUsage(usage, sample)
  }
  return {
    current: selected ?? lastUsed ?? null,
    lastUsed: lastUsed ?? null,
    requests: usage.calls,
    usage,
    byModel: [...byModel.values()].sort((left, right) => right.total - left.total || right.calls - left.calls),
  }
}

/**
 * Cache hit rate over billed input tokens: reads / (uncached + reads + writes).
 * Returns null when no input tokens were billed.
 * @param {Usage} usage - one bucket or total.
 * @returns {number | null} fraction from 0 to 1.
 */
export function cacheHitRate(usage) {
  const denominator = usage.input + usage.cacheRead + usage.cacheWrite
  return denominator > 0 ? usage.cacheRead / denominator : null
}
