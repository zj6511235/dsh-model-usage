/**
 * dsh-model-usage — Host half.
 *
 * Reads one Session's own log for provider-reported token usage, resolves the
 * latest selected model, and asks read-only provider endpoints for the balance
 * of that provider. It never calls a model, never logs a credential, and sends
 * only safe figures to the browser.
 */
import { readFileSync } from 'node:fs'
import { hostname } from 'node:os'
import { cacheHitRate, createUsage, foldSessionUsage } from './lib/usage.js'
import { foldOverview } from './lib/overview.js'
import {
  BalanceShapeError,
  balanceSourceFor,
  normalizeAccountWallets,
  normalizeDeepSeekApiKeyBalance,
  normalizeHttpBalance,
  normalizeWorkBuddyCredits,
  validateHttpBalanceSpec,
} from './lib/balance.js'

export const name = 'dsh-model-usage'
/** The route carrier, its browser trust fence, and the sanctioned log reader. */
export const inject = ['webServer', 'connection', 'sessionQuery']

/** Every route this plugin owns. */
export const ROUTE_PREFIX = '/dsh-model-usage/v1'

const DEFAULT_REFRESH_MS = 60_000
const MIN_REFRESH_MS = 15_000
const MAX_REFRESH_MS = 10 * 60_000
const BALANCE_TIMEOUT_MS = 8_000
const NAME_TIMEOUT_MS = 1_500
const SESSION_READ_TIMEOUT_MS = 5_000
const SESSIONS_BUDGET_MS = 12_000
const SESSIONS_CACHE_MS = 60_000
/** Upper bound on the sessions one request may read; the panel selects at most this many. */
const SESSIONS_MAX_IDS = 24
/** Upper bound on the workspace listing the picker renders. */
const SESSION_LIST_MAX = 80
const SESSION_READ_CONCURRENCY = 6
const SESSION_ID_PATTERN = /^[A-Za-z0-9._:-]{1,160}$/
/** Upper bounds for the all-local-sessions overview; it is an explicit opt-in view. */
const OVERVIEW_MAX_SESSIONS = 200
const OVERVIEW_MAX_RECORDS = 5_000
const OVERVIEW_BUDGET_MS = 20_000
const ROOT = new URL('./', import.meta.url)

/** A stable local device label for this machine, safe to send to the browser. */
function localDevice() {
  try {
    const name = typeof hostname === 'function' ? hostname() : ''
    return name.length > 0 && name.length <= 120 ? name : 'this-device'
  } catch {
    return 'this-device'
  }
}

/** The version the account client metadata reports. */
function readVersion() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('package.json', ROOT), 'utf8'))
    if (typeof parsed.version === 'string' && parsed.version.length > 0) return parsed.version
  } catch {
    /* a missing manifest must not stop the plugin */
  }
  return '0.1.0'
}

const VERSION = readVersion()

/** Clamp one numeric config value. */
function numberIn(value, fallback, min, max) {
  return typeof value === 'number' && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback
}

/** Normalize the plugin row's unvalidated config. */
function readConfig(raw) {
  const source = raw !== null && typeof raw === 'object' ? raw : {}
  const refreshMs = numberIn(source.refreshMs, DEFAULT_REFRESH_MS, MIN_REFRESH_MS, MAX_REFRESH_MS)
  const lowBalanceThreshold = numberIn(source.lowBalanceThreshold, 10, 0, Number.MAX_SAFE_INTEGER)
  const apiKeyEnv = typeof source.apiKeyEnv === 'string' && /^[A-Za-z_][A-Za-z0-9_]*$/.test(source.apiKeyEnv)
    ? source.apiKeyEnv
    : 'DEEPSEEK_API_KEY'
  let deepseekBaseUrl = 'https://api.deepseek.com'
  if (typeof source.deepseekBaseUrl === 'string') {
    try {
      const parsed = new URL(source.deepseekBaseUrl)
      if (['http:', 'https:'].includes(parsed.protocol) && parsed.username === '' && parsed.password === '') {
        deepseekBaseUrl = parsed.origin
      }
    } catch {
      /* keep the official default */
    }
  }
  const workbuddyBasePath = typeof source.workbuddyBasePath === 'string' && source.workbuddyBasePath.startsWith('/')
    ? source.workbuddyBasePath
    : '/plugins/dsh-connect-workbuddy/usage'
  const balanceSources = source.balanceSources !== null
    && typeof source.balanceSources === 'object'
    && !Array.isArray(source.balanceSources)
    ? source.balanceSources
    : {}
  return { refreshMs, lowBalanceThreshold, apiKeyEnv, deepseekBaseUrl, workbuddyBasePath, balanceSources }
}

/** Reject a request that does not come from the trusted browser peer. */
function makeRejection(ctx) {
  return (req) => {
    try {
      const fromGet = typeof ctx.get === 'function' ? ctx.get.call(ctx, 'connection') : undefined
      const connection = fromGet ?? ctx.connection
      const reject = connection?.requestRejection
      if (typeof reject !== 'function') {
        console.warn('[dsh-model-usage] connection.requestRejection is unavailable; failing closed (403)')
        return 403
      }
      const result = reject.call(connection, req)
      return typeof result === 'number' ? result : undefined
    } catch {
      return 403
    }
  }
}

/** Resolve one promise with a deadline; the loser is left to settle harmlessly. */
function withDeadline(promise, ms, code = 'timeout') {
  let timer
  const deadline = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error(code)), ms)
  })
  return Promise.race([promise, deadline]).finally(() => clearTimeout(timer))
}

/** Run one async task per item with a bounded number in flight, keeping order. */
async function mapLimit(items, limit, fn) {
  const results = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const index = cursor
      cursor += 1
      results[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return results
}

/** Read a bounded JSON body; a balance answer is a small document. */
async function readJson(response, maxChars = 1_000_000) {
  const text = await response.text()
  if (text.length > maxChars) throw new BalanceShapeError()
  return JSON.parse(text)
}

/**
 * Parse the `ids` query parameter of the session-spend request.
 *
 * The browser names exactly the sessions the user ticked, so this route never
 * walks the whole corpus on its own: a malformed entry is dropped and the first
 * `SESSIONS_MAX_IDS` ids are kept.
 *
 * @param {string | null} raw - comma-separated candidate ids.
 * @returns {string[]} validated, de-duplicated ids in request order.
 */
function parseSessionIds(raw) {
  if (typeof raw !== 'string' || raw.length === 0) return []
  const ids = []
  for (const part of raw.split(',')) {
    const id = part.trim()
    if (!SESSION_ID_PATTERN.test(id) || ids.includes(id)) continue
    ids.push(id)
    if (ids.length >= SESSIONS_MAX_IDS) break
  }
  return ids
}

/** The account service's client metadata, which never carries a credential. */
function clientMetadata(lang) {
  return {
    version: VERSION,
    locale: lang === 'en' ? 'en_US' : 'zh_CN',
    timezoneOffsetSeconds: -new Date().getTimezoneOffset() * 60,
  }
}

/** One balance answer with every optional field explicit. */
function balanceResult(status, source, extra = {}) {
  return {
    status,
    source,
    rows: [],
    primary: null,
    updatedAt: Date.now(),
    reason: null,
    links: null,
    meta: null,
    ...extra,
  }
}

/** A balance lookup that cannot run here, with a stable reason the client localizes. */
function unavailable(source, reason) {
  return balanceResult('unavailable', source, { reason })
}

/** A balance lookup that ran but failed. */
function balanceError(source, reason) {
  return balanceResult('error', source, { reason })
}

/** Whether a failed balance answer may be served from the short error cache. */
function cacheMsFor(value, refreshMs) {
  return value.status === 'ok' ? refreshMs : Math.min(refreshMs, 15_000)
}

/**
 * Build the cached balance resolver.
 * @param {any} ctx - Host context.
 * @param {ReturnType<typeof readConfig>} config - resolved config.
 */
function createBalanceResolver(ctx, config) {
  const cache = new Map()

  const resolveAccount = async (lang) => {
    const account = ctx.get('deepseekAccount')
    if (account === undefined || typeof account.getBalance !== 'function') return unavailable('deepseek-account', 'not-installed')
    const metadata = clientMetadata(lang)
    try {
      const [balance, state] = await Promise.all([
        withDeadline(Promise.resolve(account.getBalance(metadata)), BALANCE_TIMEOUT_MS),
        typeof account.getState === 'function'
          ? withDeadline(Promise.resolve(account.getState()), BALANCE_TIMEOUT_MS).catch(() => null)
          : Promise.resolve(null),
      ])
      if (balance === null) return unavailable('deepseek-account', 'signed-out')
      if (balance?.status === 'failed') return balanceError('deepseek-account', 'request-failed')
      if (balance?.status !== 'ready') return balanceError('deepseek-account', 'invalid-response')
      const normalized = normalizeAccountWallets(balance.value, balance.bonusWallets)
      return balanceResult('ok', 'deepseek-account', {
        ...normalized,
        links: state?.links !== undefined ? { topUpUrl: state.links.topUpUrl, usageUrl: state.links.usageUrl } : null,
      })
    } catch (error) {
      if (error instanceof BalanceShapeError) return balanceError('deepseek-account', 'invalid-response')
      return balanceError('deepseek-account', error?.message === 'timeout' ? 'timeout' : 'network')
    }
  }

  const resolveApiKey = async () => {
    const credentials = ctx.get('credentials')
    if (credentials === undefined || typeof credentials.resolve !== 'function') {
      return unavailable('deepseek-api-key', 'credential-store-missing')
    }
    let hit
    try {
      hit = await withDeadline(Promise.resolve(credentials.resolve(config.apiKeyEnv)), 5_000)
    } catch {
      return balanceError('deepseek-api-key', 'network')
    }
    if (hit === undefined || typeof hit.value !== 'string' || hit.value.length === 0) {
      return unavailable('deepseek-api-key', 'credential-missing')
    }
    let response
    try {
      response = await fetch(new URL('/user/balance', config.deepseekBaseUrl), {
        method: 'GET',
        headers: {
          authorization: `Bearer ${hit.value}`,
          accept: 'application/json',
          'user-agent': `dsh-model-usage/${VERSION}`,
        },
        redirect: 'error',
        signal: AbortSignal.timeout(BALANCE_TIMEOUT_MS),
      })
    } catch (error) {
      return balanceError('deepseek-api-key', error?.name === 'TimeoutError' ? 'timeout' : 'network')
    }
    if (response.status === 401 || response.status === 403) return balanceError('deepseek-api-key', 'credential-rejected')
    if (!response.ok) return balanceError('deepseek-api-key', 'http')
    try {
      const normalized = normalizeDeepSeekApiKeyBalance(await readJson(response))
      return balanceResult('ok', 'deepseek-api-key', {
        ...normalized,
        links: {
          topUpUrl: 'https://platform.deepseek.com/top_up',
          usageUrl: 'https://platform.deepseek.com/usage',
        },
      })
    } catch (error) {
      if (error instanceof BalanceShapeError || error instanceof SyntaxError) return balanceError('deepseek-api-key', 'invalid-response')
      return balanceError('deepseek-api-key', 'network')
    }
  }

  // An inference-only key can be rejected by the billing endpoint while the same
  // account still owns a readable platform wallet. Prefer the real key balance,
  // then fall back to the signed-in account and say so instead of showing an error.
  const resolveApiKeyOrAccount = async (lang) => {
    const key = await resolveApiKey()
    if (key.status === 'ok') return key
    const account = await resolveAccount(lang)
    if (account.status !== 'ok') return key
    return { ...account, meta: { fallbackFrom: 'deepseek-api-key', keyReason: key.reason } }
  }

  const resolveWorkBuddy = async (region) => {
    const server = ctx.get('webServer')
    if (server === undefined || typeof server.getOrigin !== 'function') return unavailable('workbuddy', 'not-installed')
    let origin
    try {
      origin = server.getOrigin()
    } catch {
      return unavailable('workbuddy', 'not-installed')
    }
    const url = new URL(config.workbuddyBasePath, origin)
    url.searchParams.set('region', region === 'global' ? 'global' : 'cn')
    let response
    try {
      response = await fetch(url, {
        method: 'GET',
        headers: { accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(BALANCE_TIMEOUT_MS),
      })
    } catch (error) {
      return balanceError('workbuddy', error?.name === 'TimeoutError' ? 'timeout' : 'network')
    }
    if (response.status === 404) return unavailable('workbuddy', 'source-unavailable')
    if (response.status === 403) return unavailable('workbuddy', 'source-blocked')
    if (!response.ok) return balanceError('workbuddy', 'http')
    try {
      const normalized = normalizeWorkBuddyCredits(await readJson(response, 2_000_000))
      return balanceResult('ok', 'workbuddy', normalized)
    } catch (error) {
      if (error instanceof BalanceShapeError || error instanceof SyntaxError) return balanceError('workbuddy', 'invalid-response')
      return balanceError('workbuddy', 'network')
    }
  }

  const resolveHttpJson = async (spec) => {
    const invalid = validateHttpBalanceSpec(spec)
    if (invalid !== null) return balanceError('http-json', invalid)
    let credential
    if (spec.credentialRef !== undefined) {
      const credentials = ctx.get('credentials')
      if (credentials === undefined || typeof credentials.resolve !== 'function') {
        return unavailable('http-json', 'credential-store-missing')
      }
      let hit
      try {
        hit = await withDeadline(Promise.resolve(credentials.resolve(spec.credentialRef)), 5_000)
      } catch {
        return balanceError('http-json', 'network')
      }
      if (hit === undefined || typeof hit.value !== 'string' || hit.value.length === 0) {
        return unavailable('http-json', 'credential-missing')
      }
      credential = hit.value
    }
    const headers = { accept: 'application/json' }
    if (spec.auth === 'bearer') headers.authorization = `Bearer ${credential}`
    if (spec.auth === 'x-api-key') headers['x-api-key'] = credential
    let response
    try {
      response = await fetch(new URL(spec.url), {
        method: 'GET',
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(numberIn(spec.timeoutMs, BALANCE_TIMEOUT_MS, 1_000, 20_000)),
      })
    } catch (error) {
      return balanceError('http-json', error?.name === 'TimeoutError' ? 'timeout' : 'network')
    }
    if (response.status === 401 || response.status === 403) return balanceError('http-json', 'credential-rejected')
    if (!response.ok) return balanceError('http-json', 'http')
    try {
      const normalized = normalizeHttpBalance(await readJson(response), spec)
      return balanceResult('ok', 'http-json', normalized)
    } catch (error) {
      if (error instanceof BalanceShapeError || error instanceof SyntaxError) return balanceError('http-json', 'invalid-response')
      return balanceError('http-json', 'network')
    }
  }

  const compute = async (provider, lang) => {
    const source = balanceSourceFor(provider, config.balanceSources)
    if (source.kind === 'none') return unavailable('none', source.disabled === true ? 'disabled' : 'no-source')
    if (source.kind === 'invalid') return balanceError('none', 'config-invalid')
    if (source.kind === 'deepseek-account') return resolveAccount(lang)
    if (source.kind === 'deepseek-api-key') return resolveApiKeyOrAccount(lang)
    if (source.kind === 'workbuddy') return resolveWorkBuddy(source.region)
    if (source.kind === 'http-json') return resolveHttpJson(source.spec)
    return unavailable('none', 'no-source')
  }

  return {
    async resolve(provider, lang, force) {
      const hit = cache.get(provider)
      const now = Date.now()
      if (force !== true && hit !== undefined) {
        if (hit.value !== undefined && now - hit.at < cacheMsFor(hit.value, config.refreshMs)) return hit.value
        if (hit.promise !== undefined) return hit.promise
      }
      const promise = compute(provider, lang)
      cache.set(provider, { at: hit?.at ?? 0, value: hit?.value, promise })
      try {
        const value = await promise
        cache.set(provider, { at: Date.now(), value, promise: undefined })
        return value
      } catch (error) {
        const value = balanceError('none', 'network')
        cache.set(provider, { at: Date.now(), value, promise: undefined })
        return value
      }
    },
  }
}

/**
 * Provider and model display names, cached so one panel read does not wait on a
 * remote model listing.
 */
function createNameResolver(ctx) {
  const cache = new Map()
  const providers = () => {
    try {
      const llm = ctx.get('llm')
      const list = typeof llm?.listProviders === 'function' ? llm.listProviders() : []
      return Array.isArray(list) ? list : []
    } catch {
      return []
    }
  }
  const providerName = (id) => {
    const found = providers().find(provider => provider?.id === id)
    return typeof found?.name === 'string' && found.name.length > 0 ? found.name : id
  }
  const models = async (provider) => {
    const hit = cache.get(provider)
    const now = Date.now()
    if (hit !== undefined && now - hit.at < 5 * 60_000) return hit.models
    const llm = ctx.get('llm')
    if (typeof llm?.listModels !== 'function') return []
    try {
      const list = await withDeadline(Promise.resolve(llm.listModels(provider)), NAME_TIMEOUT_MS)
      const models = Array.isArray(list) ? list : []
      cache.set(provider, { at: Date.now(), models })
      return models
    } catch {
      cache.set(provider, { at: Date.now(), models: [] })
      return []
    }
  }
  const modelName = async (provider, model) => {
    if (typeof provider !== 'string' || typeof model !== 'string') return model
    const found = (await models(provider)).find(entry => entry?.id === model)
    return typeof found?.name === 'string' && found.name.length > 0 ? found.name : model
  }
  return { providers, providerName, modelName, models }
}

/** Send one JSON response. */
function sendJson(res, status, body, head) {
  const text = JSON.stringify(body)
  try {
    res.writeHead(status, {
      'content-type': 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      'content-length': Buffer.byteLength(text),
    })
    res.end(head === true ? undefined : text)
  } catch {
    try { res.destroy() } catch { /* already gone */ }
  }
}

/** A safe diagnostic without a message body or a credential. */
function errorCode(error) {
  return typeof error?.code === 'string' ? error.code : (typeof error?.name === 'string' ? error.name : 'unknown')
}

/**
 * Mount the plugin.
 * @param {any} ctx - Host context.
 * @param {any} config - plugin row config.
 */
export function apply(ctx, config) {
  const resolved = readConfig(config)
  const rejected = makeRejection(ctx)
  const balances = createBalanceResolver(ctx, resolved)
  const names = createNameResolver(ctx)
  const effect = ctx.effect

  const summaryFor = async (sessionId, lang, refresh) => {
    let observation
    try {
      observation = await ctx.sessionQuery.observeSession(sessionId, { projectionMode: 'none' })
    } catch (error) {
      if (errorCode(error) === 'SESSION_QUERY_SESSION_NOT_FOUND') {
        return { status: 404, body: { error: 'session-not-found' } }
      }
      throw error
    }
    let events
    try {
      events = observation.events
    } finally {
      try { observation[Symbol.dispose]?.() } catch { /* lease already gone */ }
    }
    const folded = foldSessionUsage(events)
    const current = folded.current
    const provider = current?.provider ?? null
    const model = current?.model ?? null
    const [balance, modelLabel, providerLabel, byModel] = await Promise.all([
      provider === null ? Promise.resolve(unavailable('none', 'no-provider')) : balances.resolve(provider, lang, refresh),
      model === null ? Promise.resolve(null) : names.modelName(provider, model),
      Promise.resolve(provider === null ? null : names.providerName(provider)),
      Promise.all(folded.byModel.map(async bucket => ({
        provider: bucket.provider,
        providerName: names.providerName(bucket.provider),
        model: bucket.model,
        modelName: await names.modelName(bucket.provider, bucket.model),
        reasoningEffort: bucket.reasoningEffort ?? null,
        input: bucket.input,
        output: bucket.output,
        cacheRead: bucket.cacheRead,
        cacheWrite: bucket.cacheWrite,
        total: bucket.total,
        calls: bucket.calls,
        cacheHitRate: cacheHitRate(bucket),
      }))),
    ])
    return {
      status: 200,
      body: {
        version: VERSION,
        sessionId,
        generatedAt: Date.now(),
        model: current === null
          ? null
          : {
            provider,
            providerName: providerLabel,
            id: model,
            name: modelLabel,
            reasoningEffort: current.reasoningEffort ?? null,
          },
        usage: folded.usage,
        cacheHitRate: cacheHitRate(folded.usage),
        requests: folded.requests,
        byModel,
        balance,
        lowBalanceThreshold: resolved.lowBalanceThreshold,
      },
    }
  }

  /** Header-only listing: no log is read and no usage is folded. */
  const sessionRecords = async () => {
    const query = ctx.get('sessionQuery')
    if (query === undefined || typeof query.listSessions !== 'function') return null
    try {
      const records = await withDeadline(Promise.resolve(query.listSessions()), SESSION_READ_TIMEOUT_MS)
      return Array.isArray(records) ? records : []
    } catch {
      return null
    }
  }

  /** Batched titles; a failure costs the titles, never the usage numbers. */
  const titlesFor = async (query, ids) => {
    const titles = new Map()
    if (ids.length === 0 || typeof query?.readTitleSnapshots !== 'function') return titles
    try {
      const observed = await withDeadline(Promise.resolve(query.readTitleSnapshots(ids)), SESSION_READ_TIMEOUT_MS)
      for (const result of observed) {
        if (result?.status !== 'fulfilled') continue
        const title = result.value?.title?.title
        if (typeof title === 'string' && title.length > 0) titles.set(result.sessionId, title)
      }
    } catch {
      /* titles are cosmetic; usage still renders */
    }
    return titles
  }

  /**
   * The picker's candidate list. Scoped to the current session's workspace when
   * that session records one, so the panel never offers another project's
   * sessions; every row here is metadata only.
   */
  const sessionListFor = async (currentId, limit) => {
    const records = await sessionRecords()
    if (records === null) {
      return {
        status: 200,
        body: {
          version: VERSION,
          generatedAt: Date.now(),
          workspace: null,
          currentId: currentId.length === 0 ? null : currentId,
          sessions: [],
          reason: 'unavailable',
        },
      }
    }
    const current = currentId.length === 0 ? undefined : records.find(record => record?.header?.id === currentId)
    const workspace = typeof current?.header?.cwd === 'string' && current.header.cwd.length > 0 ? current.header.cwd : null
    const eligible = records
      .filter(record => typeof record?.header?.id === 'string')
      // A fork inherits its parent's prefix, so counting it would bill the same
      // request twice; keep it out of the picker instead of showing a wrong row.
      .filter(record => record.header.isSeeded !== true)
      .filter(record => workspace === null || record.header.cwd === workspace)
      .sort((left, right) => (right.header.createdAt ?? 0) - (left.header.createdAt ?? 0))
    const page = eligible.slice(0, limit)
    const titles = await titlesFor(ctx.get('sessionQuery'), page.map(record => record.header.id))
    return {
      status: 200,
      body: {
        version: VERSION,
        generatedAt: Date.now(),
        workspace,
        currentId: currentId.length === 0 ? null : currentId,
        sessions: page.map(record => ({
          id: record.header.id,
          title: titles.get(record.header.id) ?? null,
          createdAt: record.header.createdAt ?? null,
          origin: record.header.origin ?? null,
          current: record.header.id === currentId,
        })),
        total: eligible.length,
        truncated: eligible.length > page.length,
      },
    }
  }

  // Reading a session log is the expensive half of this panel, so the browser
  // names the sessions the user ticked and nothing else is read. The panel
  // starts on the current session only; every other session is opt-in.
  let sessionsCache
  const sessionsFor = async (ids, refresh) => {
    const key = ids.slice().sort().join(',')
    const cached = sessionsCache
    if (refresh !== true && cached !== undefined && cached.key === key
      && Date.now() - cached.at < SESSIONS_CACHE_MS) return cached.value
    const query = ctx.get('sessionQuery')
    if (query === undefined || typeof query.readSession !== 'function') {
      return {
        status: 200,
        body: { version: VERSION, generatedAt: Date.now(), sessions: [], totals: null, reason: 'not-installed' },
      }
    }
    if (ids.length === 0) {
      return {
        status: 200,
        body: { version: VERSION, generatedAt: Date.now(), sessions: [], totals: null, reason: 'no-selection' },
      }
    }
    // The header listing supplies the creation time and marks fork-inherited
    // logs, whose usage would double the parent's. It reads no log.
    const records = await sessionRecords()
    const headers = new Map()
    for (const record of records ?? []) {
      if (typeof record?.header?.id === 'string') headers.set(record.header.id, record.header)
    }
    const eligible = ids.filter(id => headers.get(id)?.isSeeded !== true)
    // A hard budget keeps the answer inside the browser's own timeout; a log
    // that is not reached or not readable is reported as `partial`.
    const deadline = Date.now() + SESSIONS_BUDGET_MS
    let partial = false
    const titles = await titlesFor(query, eligible)
    const rows = await mapLimit(eligible, SESSION_READ_CONCURRENCY, async (id) => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        partial = true
        return null
      }
      const timeout = Math.max(1_000, Math.min(SESSION_READ_TIMEOUT_MS, remaining))
      try {
        const snapshot = await withDeadline(Promise.resolve(query.readSession(id)), timeout)
        const folded = foldSessionUsage(snapshot.events)
        if (folded.usage.calls === 0) return null
        const current = folded.current ?? folded.lastUsed
        const provider = current?.provider ?? null
        const model = current?.model ?? null
        const header = headers.get(id)
        const byModel = await Promise.all(folded.byModel.map(async bucket => ({
          provider: bucket.provider,
          model: bucket.model,
          modelName: await names.modelName(bucket.provider, bucket.model),
          reasoningEffort: bucket.reasoningEffort ?? null,
          input: bucket.input,
          output: bucket.output,
          cacheRead: bucket.cacheRead,
          cacheWrite: bucket.cacheWrite,
          total: bucket.total,
          calls: bucket.calls,
          cacheHitRate: cacheHitRate(bucket),
        })))
        return {
          id,
          title: titles.get(id) ?? null,
          createdAt: header?.createdAt ?? null,
          updatedAt: snapshot.events.at(-1)?.time ?? header?.createdAt ?? null,
          origin: header?.origin ?? null,
          provider,
          providerName: provider === null ? null : names.providerName(provider),
          model,
          modelName: model === null ? null : await names.modelName(provider, model),
          reasoningEffort: current?.reasoningEffort ?? null,
          usage: folded.usage,
          cacheHitRate: cacheHitRate(folded.usage),
          byModel,
        }
      } catch {
        // One unreadable log must not cost the other selected sessions.
        partial = true
        return null
      }
    })
    const sessions = rows.filter(row => row !== null).sort((left, right) => (right.updatedAt ?? 0) - (left.updatedAt ?? 0))
    const totals = createUsage()
    for (const session of sessions) {
      totals.input += session.usage.input
      totals.output += session.usage.output
      totals.cacheRead += session.usage.cacheRead
      totals.cacheWrite += session.usage.cacheWrite
      totals.total += session.usage.total
      totals.calls += session.usage.calls
    }
    const value = {
      status: 200,
      body: {
        version: VERSION,
        generatedAt: Date.now(),
        sessions,
        totals,
        totalsCacheHitRate: cacheHitRate(totals),
        requested: ids.length,
        skipped: ids.length - eligible.length,
        partial,
      },
    }
    // A partial answer is a snapshot of a slow moment, not a stable fact: never
    // let it hide the missing sessions for the whole cache window.
    if (partial !== true) sessionsCache = { at: Date.now(), key, value }
    return value
  }

  /**
   * The API-usage overview. Opt-in: it reads local session headers first, then
   * the logs of the billed sessions up to a hard budget. It never calls a model
   * and never contacts a provider usage endpoint (the official API has none).
   */
  let overviewCache
  const overviewFor = async (refresh) => {
    const now = Date.now()
    if (refresh !== true && overviewCache !== undefined && now - overviewCache.at < SESSIONS_CACHE_MS) {
      return overviewCache.value
    }
    const query = ctx.get('sessionQuery')
    if (query === undefined || typeof query.listSessions !== 'function' || typeof query.readSession !== 'function') {
      return {
        status: 200,
        body: { version: VERSION, generatedAt: now, device: localDevice(), reason: 'not-installed', sessions: [], records: [] },
      }
    }
    const records = await sessionRecords()
    const headers = new Map()
    for (const record of records ?? []) {
      if (typeof record?.header?.id === 'string') headers.set(record.header.id, record.header)
    }
    // Only logs that actually contain a billed request matter; headers are
    // metadata only. Fork-inherited logs would double count their parent.
    const eligible = [...headers.values()]
      .filter(record => record.isSeeded !== true)
      .sort((left, right) => (right.createdAt ?? 0) - (left.createdAt ?? 0))
      .slice(0, OVERVIEW_MAX_SESSIONS)

    const deadline = now + OVERVIEW_BUDGET_MS
    let partial = false
    const titles = await titlesFor(query, eligible.map(record => record.id))
    const entries = await mapLimit(eligible, SESSION_READ_CONCURRENCY, async (record) => {
      const remaining = deadline - Date.now()
      if (remaining <= 0) {
        partial = true
        return null
      }
      const timeout = Math.max(1_000, Math.min(SESSION_READ_TIMEOUT_MS, remaining))
      try {
        const snapshot = await withDeadline(Promise.resolve(query.readSession(record.id)), timeout)
        if (!Array.isArray(snapshot?.events) || snapshot.events.length === 0) return null
        return {
          id: record.id,
          cwd: typeof record.cwd === 'string' && record.cwd.length > 0 ? record.cwd : null,
          events: snapshot.events,
        }
      } catch {
        partial = true
        return null
      }
    })
    const folded = foldOverview(entries.filter(entry => entry !== null), { maxRecords: OVERVIEW_MAX_RECORDS })
    // Model display names, enriched once for the overview rows.
    const [byModel, byProvider] = await Promise.all([
      Promise.all(folded.byModel.map(async bucket => ({
        ...bucket,
        providerName: names.providerName(bucket.provider),
        modelName: await names.modelName(bucket.provider, bucket.model),
      }))),
      Promise.all(folded.byProvider.map(async bucket => ({
        ...bucket,
        providerName: names.providerName(bucket.provider),
      }))),
    ])
    const value = {
      status: 200,
      body: {
        version: VERSION,
        generatedAt: Date.now(),
        device: localDevice(),
        reason: partial ? 'partial' : null,
        partial,
        inspected: eligible.length,
        scope: folded.scope,
        totals: folded.totals,
        byModel,
        byProvider,
        byDay: folded.byDay,
        byWorkspace: folded.byWorkspace,
        bySession: folded.bySession.map(session => ({
          ...session,
          title: titles.get(session.sessionId) ?? null,
        })),
        records: folded.records,
        lowBalanceThreshold: resolved.lowBalanceThreshold,
      },
    }
    if (partial !== true) overviewCache = { at: Date.now(), value }
    return value
  }

  const providersPayload = async () => {
    const list = names.providers()
    return {
      version: VERSION,
      providers: await Promise.all(list.map(async (provider) => {
        const source = balanceSourceFor(provider.id, resolved.balanceSources)
        const models = await names.models(provider.id)
        return {
          id: provider.id,
          name: typeof provider.name === 'string' && provider.name.length > 0 ? provider.name : provider.id,
          models: models.map(model => ({ id: model.id, name: model.name ?? model.id })),
          balance: {
            supported: source.kind !== 'none' && source.kind !== 'invalid',
            source: source.kind,
            region: source.region ?? null,
            reason: source.kind === 'invalid' ? 'config-invalid' : null,
          },
        }
      })),
    }
  }

  effect.call(ctx, () => {
    const fromGet = typeof ctx.get === 'function' ? ctx.get.call(ctx, 'webServer') : undefined
    const server = fromGet ?? ctx.webServer
    if (server === undefined || typeof server.register !== 'function') {
      console.warn('[dsh-model-usage] webServer is unavailable; the panel stays off')
      return () => {}
    }
    return server.register({
      kind: 'prefix',
      path: ROUTE_PREFIX,
      handler: (req, res) => {
        const rejection = rejected(req)
        if (rejection !== undefined) {
          res.statusCode = rejection
          res.end()
          return
        }
        if (req.method !== 'GET' && req.method !== 'HEAD') {
          res.setHeader?.('allow', 'GET, HEAD')
          sendJson(res, 405, { error: 'method-not-allowed' }, true)
          return
        }
        let url
        try {
          url = new URL(String(req.url ?? '/'), 'http://localhost')
        } catch {
          sendJson(res, 400, { error: 'bad-request' }, req.method === 'HEAD')
          return
        }
        if (!url.pathname.startsWith(ROUTE_PREFIX)) {
          sendJson(res, 404, { error: 'not-found' }, req.method === 'HEAD')
          return
        }
        const route = url.pathname.slice(ROUTE_PREFIX.length) || '/'
        const head = req.method === 'HEAD'
        if (route === '/providers') {
          void providersPayload().then((body) => {
            sendJson(res, 200, body, head)
          }).catch((error) => {
            console.warn(`[dsh-model-usage] providers failed: ${errorCode(error)}`)
            sendJson(res, 500, { error: 'internal' }, head)
          })
          return
        }
        if (route === '/summary') {
          const sessionId = url.searchParams.get('sessionId') ?? ''
          if (!/^[A-Za-z0-9._:-]{1,160}$/.test(sessionId)) {
            sendJson(res, 400, { error: 'invalid-session' }, head)
            return
          }
          const lang = url.searchParams.get('lang') === 'en' ? 'en' : 'zh'
          const refresh = url.searchParams.get('refresh') === '1'
          void summaryFor(sessionId, lang, refresh).then((result) => {
            sendJson(res, result.status, result.body, head)
          }).catch((error) => {
            console.warn(`[dsh-model-usage] summary failed: ${errorCode(error)}`)
            sendJson(res, 500, { error: 'internal' }, head)
          })
          return
        }
        if (route === '/api-usage') {
          const refresh = url.searchParams.get('refresh') === '1'
          void overviewFor(refresh).then((result) => {
            sendJson(res, result.status, result.body, head)
          }).catch((error) => {
            console.warn(`[dsh-model-usage] api-usage failed: ${errorCode(error)}`)
            sendJson(res, 500, { error: 'internal' }, head)
          })
          return
        }
        if (route === '/session-list') {
          const currentId = url.searchParams.get('current') ?? ''
          if (currentId.length > 0 && !SESSION_ID_PATTERN.test(currentId)) {
            sendJson(res, 400, { error: 'invalid-session' }, head)
            return
          }
          const raw = url.searchParams.get('limit') ?? '60'
          const parsed = Number.parseInt(raw, 10)
          const limit = Number.isInteger(parsed) ? Math.min(SESSION_LIST_MAX, Math.max(1, parsed)) : 60
          void sessionListFor(currentId, limit).then((result) => {
            sendJson(res, result.status, result.body, head)
          }).catch((error) => {
            console.warn(`[dsh-model-usage] session list failed: ${errorCode(error)}`)
            sendJson(res, 500, { error: 'internal' }, head)
          })
          return
        }
        if (route === '/sessions') {
          const rawIds = url.searchParams.get('ids')
          const ids = parseSessionIds(rawIds)
          if (rawIds !== null && rawIds.length > 0 && ids.length === 0) {
            sendJson(res, 400, { error: 'invalid-session' }, head)
            return
          }
          const refresh = url.searchParams.get('refresh') === '1'
          void sessionsFor(ids, refresh).then((result) => {
            sendJson(res, result.status, result.body, head)
          }).catch((error) => {
            console.warn(`[dsh-model-usage] sessions failed: ${errorCode(error)}`)
            sendJson(res, 500, { error: 'internal' }, head)
          })
          return
        }
        sendJson(res, 404, { error: 'not-found' }, head)
      },
    })
  })
}
