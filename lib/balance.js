/**
 * Pure normalization for provider balance answers.
 *
 * Every normalizer returns `{ rows, primary, meta? }` or throws a
 * `BalanceShapeError`. Rows keep the provider's decimal strings so no
 * client-side formatting can round a real balance away. Nothing here reads a
 * credential or performs I/O.
 */

/** A provider balance row, safe to send to the browser. */
export function balanceRow(kind, currency, amount) {
  return { kind, currency, amount: String(amount) }
}

/** Raised when a provider answered with an unusable shape. */
export class BalanceShapeError extends Error {
  constructor() {
    super('balance response has no usable amount')
    this.name = 'BalanceShapeError'
  }
}

/** One non-negative decimal amount, preserved as text when possible. */
function amountString(value) {
  if (typeof value === 'number') {
    return Number.isFinite(value) && value >= 0 ? String(value) : undefined
  }
  if (typeof value !== 'string') return undefined
  const text = value.trim()
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text)) return undefined
  const number = Number(text)
  return Number.isFinite(number) && number >= 0 ? text : undefined
}

/** One ISO-style currency code, upper-cased. */
function currencyCode(value, fallback) {
  if (typeof value !== 'string') return fallback
  const text = value.trim().toUpperCase()
  return /^[A-Z0-9]{2,8}$/.test(text) ? text : fallback
}

/** Sum decimal strings, keeping the widest explicit fraction in the input. */
function sumAmounts(values) {
  let total = 0
  let scale = 0
  let exponential = false
  for (const value of values) {
    const number = Number(value)
    if (!Number.isFinite(number)) continue
    total += number
    if (/[eE]/.test(value)) {
      exponential = true
      continue
    }
    const dot = value.indexOf('.')
    if (dot >= 0) scale = Math.max(scale, Math.min(8, value.length - dot - 1))
  }
  return exponential ? String(Number(total.toFixed(8))) : scale > 0 ? total.toFixed(scale) : String(total)
}

/** Prefer a CNY total, then any total, then the first row. */
function choosePrimary(rows) {
  return rows.find(row => row.kind === 'total' && row.currency === 'CNY')
    ?? rows.find(row => row.kind === 'total')
    ?? rows[0]
    ?? null
}

/**
 * Normalize the DeepSeek account service's two wallet lists.
 *
 * @param {unknown} wallets - `normal_wallets` projection (recharge balance).
 * @param {unknown} bonusWallets - `bonus_wallets` projection.
 * @returns {{ rows: Array<{kind: string, currency: string, amount: string}>, primary: object | null }}
 */
export function normalizeAccountWallets(wallets, bonusWallets) {
  const parts = []
  const totals = new Map()
  const collect = (list, kind) => {
    if (!Array.isArray(list)) return
    for (const wallet of list) {
      if (wallet === null || typeof wallet !== 'object') continue
      const amount = amountString(wallet.balance)
      const currency = currencyCode(wallet.currency, undefined)
      if (amount === undefined || currency === undefined) continue
      parts.push(balanceRow(kind, currency, amount))
      totals.set(currency, (totals.get(currency) ?? []).concat(amount))
    }
  }
  collect(wallets, 'recharge')
  collect(bonusWallets, 'bonus')
  if (parts.length === 0) throw new BalanceShapeError()
  const totalRows = [...totals.entries()].map(([currency, values]) => balanceRow('total', currency, sumAmounts(values)))
  const rows = [...totalRows, ...parts]
  return { rows, primary: choosePrimary(rows) }
}

/**
 * Normalize DeepSeek's API-key `/user/balance` answer.
 *
 * @param {unknown} json - parsed response body.
 * @returns {{ rows: Array<{kind: string, currency: string, amount: string}>, primary: object | null }}
 */
export function normalizeDeepSeekApiKeyBalance(json) {
  const infos = json !== null && typeof json === 'object' ? json.balance_infos : undefined
  if (!Array.isArray(infos) || infos.length === 0) throw new BalanceShapeError()
  const totalRows = []
  const parts = []
  for (const info of infos) {
    if (info === null || typeof info !== 'object') continue
    const currency = currencyCode(info.currency, 'CNY')
    const total = amountString(info.total_balance)
    if (total === undefined) continue
    totalRows.push(balanceRow('total', currency, total))
    const toppedUp = amountString(info.topped_up_balance)
    if (toppedUp !== undefined) parts.push(balanceRow('recharge', currency, toppedUp))
    const granted = amountString(info.granted_balance)
    if (granted !== undefined) parts.push(balanceRow('granted', currency, granted))
  }
  if (totalRows.length === 0) throw new BalanceShapeError()
  const rows = [...totalRows, ...parts]
  return { rows, primary: choosePrimary(rows) }
}

/**
 * Normalize the WorkBuddy read-only status document's credit answer.
 *
 * @param {unknown} json - `/plugins/dsh-connect-workbuddy/usage` body.
 * @returns {{
 *   rows: Array<{kind: string, currency: string, amount: string}>,
 *   primary: object | null,
 *   meta: { expiringSoon?: string, nearestExpiryMs?: number, accountName?: string },
 * }}
 */
export function normalizeWorkBuddyCredits(json) {
  const credits = json !== null && typeof json === 'object' ? json.credits : undefined
  const total = credits !== null && typeof credits === 'object' ? amountString(credits.total) : undefined
  if (total === undefined) throw new BalanceShapeError()
  const rows = [balanceRow('credits', 'CREDITS', total)]
  const meta = {}
  const expiringSoon = amountString(credits.expiringSoon)
  if (expiringSoon !== undefined) meta.expiringSoon = expiringSoon
  if (typeof credits.nearestExpiryMs === 'number' && Number.isFinite(credits.nearestExpiryMs)) {
    meta.nearestExpiryMs = credits.nearestExpiryMs
  }
  const accounts = json !== null && typeof json === 'object' ? json.accounts : undefined
  if (Array.isArray(accounts)) {
    const selected = accounts.find(account => account !== null && typeof account === 'object' && account.selected === true)
    if (selected !== undefined && typeof selected.accountName === 'string' && selected.accountName.length > 0) {
      meta.accountName = selected.accountName
    }
  }
  return { rows, primary: rows[0], meta }
}

/**
 * Read one dotted path (`data.balance`, `wallets.0.total`) from a JSON value.
 * Only own properties are read.
 *
 * @param {unknown} value - parsed JSON.
 * @param {string} path - dot-separated path; a leading `$.` is accepted.
 * @returns {unknown} the value, or undefined when the path is absent.
 */
export function pickPath(value, path) {
  if (typeof path !== 'string' || path.length === 0) return undefined
  const segments = path.replace(/^\$\.?/, '').split('.')
  let current = value
  for (const segment of segments) {
    if (segment.length === 0) return undefined
    if (Array.isArray(current)) {
      if (!/^\d+$/.test(segment)) return undefined
      current = current[Number(segment)]
    } else if (current !== null && typeof current === 'object' && Object.hasOwn(current, segment)) {
      current = current[segment]
    } else {
      return undefined
    }
    if (current === undefined) return undefined
  }
  return current
}

/** Whether a URL hostname is a loopback literal or localhost. */
export function isLoopbackHostname(hostname) {
  const text = hostname.toLowerCase()
  return text === 'localhost' || text === '::1' || text === '[::1]' || /^127\./.test(text)
}

/**
 * Validate one custom `http-json` balance source.
 *
 * @param {unknown} spec - the configured object.
 * @returns {string | null} a stable reason code, or null when valid.
 */
export function validateHttpBalanceSpec(spec) {
  if (spec === null || typeof spec !== 'object') return 'config-invalid'
  if (typeof spec.url !== 'string' || spec.url.length === 0) return 'config-invalid'
  let url
  try {
    url = new URL(spec.url)
  } catch {
    return 'config-invalid'
  }
  if (url.username !== '' || url.password !== '' || url.hash !== '') return 'config-invalid'
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && isLoopbackHostname(url.hostname))) return 'config-invalid'
  if (typeof spec.totalPath !== 'string' || spec.totalPath.length === 0) return 'config-invalid'
  if (spec.credentialRef !== undefined && (typeof spec.credentialRef !== 'string' || !/^[A-Za-z_][A-Za-z0-9_]*$/.test(spec.credentialRef))) {
    return 'config-invalid'
  }
  const auth = spec.auth ?? (spec.credentialRef === undefined ? 'none' : 'bearer')
  if (!['bearer', 'x-api-key', 'none'].includes(auth)) return 'config-invalid'
  if (auth !== 'none' && spec.credentialRef === undefined) return 'config-invalid'
  if (spec.currency !== undefined && (typeof spec.currency !== 'string' || !/^[A-Za-z0-9]{2,8}$/.test(spec.currency))) {
    return 'config-invalid'
  }
  return null
}

/**
 * Normalize one custom `http-json` balance answer.
 *
 * @param {unknown} json - parsed response body.
 * @param {{ totalPath: string, currency?: string }} spec - validated source.
 * @returns {{ rows: Array<{kind: string, currency: string, amount: string}>, primary: object | null }}
 */
export function normalizeHttpBalance(json, spec) {
  const amount = amountString(pickPath(json, spec.totalPath))
  if (amount === undefined) throw new BalanceShapeError()
  const row = balanceRow('total', currencyCode(spec.currency, 'CNY'), amount)
  return { rows: [row], primary: row }
}

/**
 * Resolve which read-only balance source belongs to a provider route.
 *
 * Defaults cover the routes this build knows; `overrides` wins for any other
 * configured provider. A `null` override, `false`, or `{ kind: 'none' }`
 * disables balance lookup for that route.
 *
 * @param {string} provider - provider route id from the Session header.
 * @param {Record<string, unknown>} overrides - user `balanceSources` config.
 * @returns {{ kind: string, spec?: any, region?: string, disabled?: boolean, reason?: string }}
 */
export function balanceSourceFor(provider, overrides) {
  const table = overrides !== null && typeof overrides === 'object' ? overrides : {}
  if (Object.hasOwn(table, provider)) {
    const value = table[provider]
    if (value === null || value === false) return { kind: 'none', disabled: true }
    if (value !== null && typeof value === 'object' && value.kind === 'none') return { kind: 'none', disabled: true }
    if (value !== null && typeof value === 'object' && value.kind === 'http-json') {
      return { kind: 'http-json', spec: value }
    }
    if (value !== null && typeof value === 'object' && value.kind === 'deepseek-account') return { kind: 'deepseek-account' }
    if (value !== null && typeof value === 'object' && value.kind === 'deepseek-api-key') return { kind: 'deepseek-api-key' }
    if (value !== null && typeof value === 'object' && value.kind === 'workbuddy') {
      return { kind: 'workbuddy', region: value.region === 'global' ? 'global' : 'cn' }
    }
    return { kind: 'invalid', reason: 'config-invalid' }
  }
  if (provider === 'deepseek-account') return { kind: 'deepseek-account' }
  if (provider === 'deepseek-official' || provider === 'deepseek') return { kind: 'deepseek-api-key' }
  if (provider === 'workbuddy') return { kind: 'workbuddy', region: 'cn' }
  if (provider === 'workbuddy-global') return { kind: 'workbuddy', region: 'global' }
  return { kind: 'none' }
}
