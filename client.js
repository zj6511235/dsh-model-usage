/**
 * dsh-model-usage — Client half.
 *
 * A compact readout under the composer and one detail dialog. The browser only
 * reads this plugin's own Host route; it never touches a credential or a
 * provider endpoint directly.
 */
;(() => {
  const loader = globalThis.__ModuleLoader__
  loader?.load({
    id: 'dsh-model-usage',
    factory(require) {
      const React = require('react')
      const ReactDOM = require('react-dom')
      const h = React.createElement
      const { useCallback, useEffect, useRef, useState } = React

      const ROUTE = '/dsh-model-usage/v1'
      const PREFS_KEY = 'dsh-model-usage.prefs.v1'
      const PRICE_KEY = 'dsh-model-usage.pricing.v1'
      const CHIP_ORDER = 9
      const SECTION_ID = 'model-usage'
      const REFRESH_CHOICES = [15, 30, 60, 120]
      /** Must match SESSIONS_MAX_IDS in index.js: the Host reads at most this many. */
      const MAX_SELECTED = 24

      // ---------------------------------------------------------------- locale --
      function detectLang(ctx) {
        try {
          const snapshot = ctx?.locale?.getSnapshot?.()
          const id = snapshot?.id ?? snapshot?.locale ?? snapshot?.current
          if (typeof id === 'string' && id.toLowerCase().indexOf('zh') === 0) return 'zh'
          if (typeof id === 'string' && id.length > 0) return 'en'
        } catch {
          /* locale service unavailable */
        }
        try {
          if (String(globalThis.navigator?.language ?? '').toLowerCase().indexOf('zh') === 0) return 'zh'
        } catch {
          /* navigator unavailable */
        }
        return 'en'
      }

      const COPY = {
        zh: {
          nav: '模型用量',
          chipTitle: '本会话用量与余额，点开看分模型明细',
          chipOpen: '打开模型用量详情',
          chipFallback: '模型用量',
          loadingShort: '统计中…',
          unavailableShort: '不可用',
          tokensUnit: 'tokens',
          dialogTitle: '模型用量与余额',
          currentModel: '当前模型',
          provider: '供应商',
          effort: '推理等级',
          sessionUsage: '本会话消耗',
          input: '输入（未缓存）',
          output: '输出',
          cacheRead: '缓存读取',
          cacheWrite: '缓存写入',
          recharge: '充值余额',
          bonus: '赠送余额',
          granted: '赠送额度',
          total: '合计',
          requests: '请求',
          cacheHit: '缓存命中',
          byModel: '按模型拆分',
          sessions: '会话消耗',
          sessionsHint: '只读取你勾选的会话日志；默认只有当前会话。读取在本机完成，不会发起模型请求。',
          sessionsPartial: '部分会话日志读取超时，合计只包含已读到的会话；点「刷新」重试。',
          sessionTotals: '会话合计',
          sessionCalls: '次调用',
          noSessions: '勾选的会话还没有计费记录。',
          selectSessions: '选择会话',
          pickerHint: '一次最多统计 24 个会话。勾选要统计的会话；没勾选就不会读取它的日志。',
          selectAll: '全选',
          currentOnly: '只看当前',
          done: '完成',
          currentBadge: '当前',
          selectedPrefix: '已选',
          sessionsUnit: '个会话',
          noSelection: '还没有勾选会话，因此没有读取任何日志。',
          pickerEmpty: '这个工作区里还没有其它会话。',
          pickerTitle: '工作区会话',
          scopeNote: '详情面板的「会话消耗」默认只读当前会话；其它会话要在面板里勾选后才会读取。',
          estimatedCost: '估算费用',
          costUnavailable: '未配置该模型单价（可在 设置 → 模型用量 中填写）',
          costPartial: '只统计已配置单价的模型，实际金额会更高。',
          priceTitle: '单价（元 / 百万 tokens）',
          priceHint: '用于把 token 换算成估算金额；DeepSeek 线路自带参考价，可直接修改。',
          priceInput: '输入',
          priceCacheRead: '缓存读',
          priceCacheWrite: '缓存写',
          priceOutput: '输出',
          priceReset: '恢复参考价',
          subagent: '子代理',
          unnamedSession: '未命名会话',
          effortShort: { low: '低', medium: '中', high: '高' },
          balance: '余额',
          balanceSource: '来源',
          updated: '更新于',
          refresh: '刷新',
          refreshing: '刷新中…',
          close: '关闭',
          retry: '重试',
          noData: '暂无数据',
          loadFailed: '读取失败',
          errorTimeout: '请求超时，请稍后重试。',
          errorNetwork: '请求失败，请检查连接。',
          stale: '刷新失败，显示上次结果',
          low: '余额偏低',
          account: '账号',
          expiringSoon: '3 天内到期',
          topUp: '充值',
          usagePage: '用量明细',
          hintCustom: '其它供应商可在插件配置 balanceSources 中补充只读余额接口。',
          hintNoSource: '当前供应商未配置余额查询，仅统计 token 消耗。',
          note: '仅统计本会话日志中供应商上报的 token；不发起模型请求。余额来自供应商只读接口。',
          fallbackNote: 'API Key 余额接口不可用，当前显示的是同一 DeepSeek 账户的平台余额。',
          settingsTitle: '模型用量',
          settingsIntro: '在对话输入框下方常驻一枚读数，显示当前模型、本会话 token 消耗与账户余额；切换模型后读数自动跟随。点开读数可查看分模型明细与余额构成。',
          showChip: '在输入框下方显示用量胶囊',
          autoRefresh: '自动刷新',
          interval: '刷新间隔',
          seconds: '秒',
          providers: '已接入的模型来源',
          providersHint: '来源取自 DSH 已注册的模型供应商，自行接入的模型也会出现在列表中。',
          balanceSupported: '余额查询',
          supported: '已接入',
          unsupported: '未配置',
          refreshProviders: '重新检测',
          sourceLabels: {
            'deepseek-account': 'DeepSeek 账户',
            'deepseek-api-key': 'DeepSeek API Key',
            workbuddy: 'WorkBuddy 积分',
            'http-json': '自定义接口',
            none: '未配置',
          },
          reasons: {
            'no-source': '当前供应商未配置余额查询。',
            disabled: '已关闭该供应商的余额查询。',
            'signed-out': '登录 DeepSeek 账户后即可读取余额。',
            'credential-missing': '该线路尚未配置 API Key。',
            'credential-store-missing': '凭据服务不可用。',
            'credential-rejected': '该 API Key 无权读取余额；已尝试改用 DeepSeek 平台账户余额。',
            'request-failed': '供应商没有返回可用的余额。',
            timeout: '余额查询超时。',
            network: '余额查询请求失败。',
            http: '余额接口返回错误。',
            'invalid-response': '余额响应无法解析。',
            'not-installed': '余额服务或对应插件未安装。',
            'source-unavailable': '该供应商的余额路由不可用。',
            'source-blocked': '该供应商的余额路由拒绝了请求。',
            'config-invalid': '自定义余额接口配置不合法。',
            'no-provider': '当前会话还没有选择模型。',
          },
          currencies: { credits: '积分' },
          settingsNote: '这些开关仅保存在本机浏览器中。',
          configExample: '自定义余额接口示例（写入 cordis.patch.yml）',
          version: '版本',
          unknown: '未知',
          justNow: '刚刚',
          minutesAgo: '分钟前',
          hoursAgo: '小时前',
          dialogHint: '点击读数打开；按 Esc 关闭。',
          tabUsage: '用量明细',
          tabApi: 'API 监控',
          apiTitle: 'API 用量监控',
          apiNote: '仅统计本机 DSH 会话日志中供应商上报的 token；官方 API 不提供按用户/设备查询用量的接口，因此看不到其他电脑或账号的调用。',
          apiScope: '使用范围',
          apiDevice: '本机设备',
          apiWorkspaces: '工作区',
          apiSessions: '会话',
          apiModels: '模型',
          apiProviders: '供应商',
          apiDays: '活跃天数',
          apiTotalTokens: '累计 token',
          apiEstimatedSpend: '估算花费',
          apiRecords: '调用记录',
          apiByModel: '按模型',
          apiByWorkspace: '按工作区',
          apiByDay: '按天',
          apiNoData: '本机还没有可统计的调用记录。',
          apiPartial: '部分会话日志读取超时，统计可能不完整；点「刷新」重试。',
          apiReadScope: '仅本机',
          apiTime: '时间',
          apiSource: '来源',
          apiCalls: '次',
          apiOpen: '打开 API 监控',
        },
        en: {
          nav: 'Model usage',
          chipTitle: 'This session’s usage and balance; open for the per-model split',
          chipOpen: 'Open model usage details',
          chipFallback: 'Model usage',
          loadingShort: 'Measuring…',
          unavailableShort: 'Unavailable',
          tokensUnit: 'tokens',
          dialogTitle: 'Model usage and balance',
          currentModel: 'Current model',
          provider: 'Provider',
          effort: 'Reasoning effort',
          sessionUsage: 'This session',
          input: 'Input (uncached)',
          output: 'Output',
          cacheRead: 'Cache read',
          cacheWrite: 'Cache write',
          recharge: 'Recharge balance',
          bonus: 'Bonus balance',
          granted: 'Granted balance',
          total: 'Total',
          requests: 'Requests',
          cacheHit: 'Cache hit',
          byModel: 'By model',
          sessions: 'Session spend',
          sessionsHint: 'Only the sessions you tick are read, starting with the current one. Reading happens locally and never calls a model.',
          sessionsPartial: 'Some selected logs timed out, so the totals cover only the sessions that could be read. Refresh to retry.',
          sessionTotals: 'Session total',
          sessionCalls: 'calls',
          noSessions: 'The selected sessions have no billed request yet.',
          selectSessions: 'Select sessions',
          pickerHint: 'Up to 24 sessions are measured at once. Tick the sessions to measure; an unticked session is never read.',
          selectAll: 'Select all',
          currentOnly: 'Current only',
          done: 'Done',
          currentBadge: 'Current',
          selectedPrefix: 'Selected',
          sessionsUnit: 'sessions',
          noSelection: 'No session is ticked, so no log was read.',
          pickerEmpty: 'No other session in this workspace yet.',
          pickerTitle: 'Workspace sessions',
          scopeNote: 'The session-spend card starts on the current session; any other session is read only after you tick it.',
          estimatedCost: 'Estimated cost',
          costUnavailable: 'No price configured for this model (set it in Settings → Model usage)',
          costPartial: 'Counts only models with a configured price; the real amount is higher.',
          priceTitle: 'Price (CNY / 1M tokens)',
          priceHint: 'Converts tokens to an estimated cost. DeepSeek routes ship a reference price you can edit.',
          priceInput: 'Input',
          priceCacheRead: 'Cache read',
          priceCacheWrite: 'Cache write',
          priceOutput: 'Output',
          priceReset: 'Reset to reference',
          subagent: 'Subagent',
          unnamedSession: 'Untitled session',
          effortShort: { low: 'Low', medium: 'Mid', high: 'High' },
          balance: 'Balance',
          balanceSource: 'Source',
          updated: 'Updated',
          refresh: 'Refresh',
          refreshing: 'Refreshing…',
          close: 'Close',
          retry: 'Retry',
          noData: 'No data yet',
          loadFailed: 'Could not load',
          errorTimeout: 'The request timed out; try again in a moment.',
          errorNetwork: 'The request failed; check the connection.',
          stale: 'Refresh failed; showing the last result',
          low: 'Low balance',
          account: 'Account',
          expiringSoon: 'Expires within 3 days',
          topUp: 'Top up',
          usagePage: 'Usage details',
          hintCustom: 'Add a read-only balance endpoint for other providers under balanceSources in the plugin config.',
          hintNoSource: 'No balance endpoint is configured for this provider; token usage is still measured.',
          note: 'Only provider-reported tokens in this session log are counted; no model request is made. Balances come from read-only provider endpoints.',
          fallbackNote: 'The API key balance endpoint is unavailable, so this shows the platform balance of the same DeepSeek account.',
          settingsTitle: 'Model usage',
          settingsIntro: 'A compact readout under the composer shows the current model, this session’s token usage, and the account balance. It follows model switches automatically; open it for the per-model split and the balance breakdown.',
          showChip: 'Show the usage chip under the composer',
          autoRefresh: 'Auto refresh',
          interval: 'Refresh interval',
          seconds: 'seconds',
          providers: 'Connected model providers',
          providersHint: 'Providers come from the DSH model registry, so custom routes appear here too.',
          balanceSupported: 'Balance lookup',
          supported: 'Connected',
          unsupported: 'Not configured',
          refreshProviders: 'Detect again',
          sourceLabels: {
            'deepseek-account': 'DeepSeek account',
            'deepseek-api-key': 'DeepSeek API key',
            workbuddy: 'WorkBuddy credits',
            'http-json': 'Custom endpoint',
            none: 'Not configured',
          },
          reasons: {
            'no-source': 'No balance endpoint is configured for this provider.',
            disabled: 'Balance lookup is disabled for this provider.',
            'signed-out': 'Sign in to DeepSeek to read the account balance.',
            'credential-missing': 'No API key is configured for this route.',
            'credential-store-missing': 'The credential store is unavailable.',
            'credential-rejected': 'This API key cannot read the balance; the DeepSeek account balance was tried instead.',
            'request-failed': 'The provider returned no usable balance.',
            timeout: 'The balance request timed out.',
            network: 'The balance request failed.',
            http: 'The balance endpoint returned an error.',
            'invalid-response': 'The balance response could not be read.',
            'not-installed': 'The balance service or its plugin is not installed.',
            'source-unavailable': 'The provider’s balance route is unavailable.',
            'source-blocked': 'The provider’s balance route refused the request.',
            'config-invalid': 'The custom balance endpoint configuration is invalid.',
            'no-provider': 'This session has not selected a model yet.',
          },
          currencies: { credits: 'credits' },
          settingsNote: 'These switches are stored in this browser only.',
          configExample: 'Custom balance endpoint example (in cordis.patch.yml)',
          version: 'Version',
          unknown: 'Unknown',
          justNow: 'just now',
          minutesAgo: 'min ago',
          hoursAgo: 'h ago',
          dialogHint: 'Open from the readout; press Esc to close.',
          tabUsage: 'Usage',
          tabApi: 'API monitor',
          apiTitle: 'API usage monitor',
          apiNote: 'Counts only provider-reported tokens in local DSH session logs. The official API has no per-user or per-device usage endpoint, so calls from other computers or accounts are not visible here.',
          apiScope: 'Usage scope',
          apiDevice: 'Local device',
          apiWorkspaces: 'Workspaces',
          apiSessions: 'Sessions',
          apiModels: 'Models',
          apiProviders: 'Providers',
          apiDays: 'Active days',
          apiTotalTokens: 'Total tokens',
          apiEstimatedSpend: 'Estimated spend',
          apiRecords: 'Call records',
          apiByModel: 'By model',
          apiByWorkspace: 'By workspace',
          apiByDay: 'By day',
          apiNoData: 'No billed call has been recorded on this device yet.',
          apiPartial: 'Some session logs timed out, so the overview may be incomplete. Refresh to retry.',
          apiReadScope: 'Local only',
          apiTime: 'Time',
          apiSource: 'Source',
          apiCalls: 'calls',
          apiOpen: 'Open API monitor',
        },
      }

      // ----------------------------------------------------------------- prefs --
      const defaultPrefs = () => ({ enabled: true, autoRefresh: true, refreshSec: 30 })
      function readPrefs() {
        try {
          const raw = JSON.parse(globalThis.localStorage?.getItem(PREFS_KEY) ?? 'null')
          return {
            enabled: raw?.enabled !== false,
            autoRefresh: raw?.autoRefresh !== false,
            refreshSec: REFRESH_CHOICES.includes(raw?.refreshSec) ? raw.refreshSec : 30,
          }
        } catch {
          return defaultPrefs()
        }
      }
      const prefListeners = new Set()
      function writePrefs(next) {
        try { globalThis.localStorage?.setItem(PREFS_KEY, JSON.stringify(next)) } catch { /* private mode */ }
        for (const listener of prefListeners) listener(next)
      }
      function usePrefs() {
        const [prefs, setPrefs] = useState(readPrefs)
        useEffect(() => {
          prefListeners.add(setPrefs)
          const onStorage = (event) => {
            if (event.key === PREFS_KEY) setPrefs(readPrefs())
          }
          globalThis.addEventListener?.('storage', onStorage)
          return () => {
            prefListeners.delete(setPrefs)
            globalThis.removeEventListener?.('storage', onStorage)
          }
        }, [])
        return prefs
      }

      // ---------------------------------------------------------------- prices --
      // Reference CNY prices per 1M tokens for DeepSeek routes. They are visible
      // estimates, editable in settings, never a provider-billed figure.
      const REFERENCE_PRICE = { input: 2, cacheRead: 0.2, cacheWrite: 2, output: 3 }
      const PRICE_FIELDS = ['input', 'cacheRead', 'cacheWrite', 'output']
      const priceListeners = new Set()
      function readPrices() {
        try {
          const raw = JSON.parse(globalThis.localStorage?.getItem(PRICE_KEY) ?? 'null')
          return raw !== null && typeof raw === 'object' && !Array.isArray(raw) ? raw : {}
        } catch {
          return {}
        }
      }
      function writePrices(next) {
        try { globalThis.localStorage?.setItem(PRICE_KEY, JSON.stringify(next)) } catch { /* private mode */ }
        for (const listener of priceListeners) listener(next)
      }
      function usePrices() {
        const [prices, setPrices] = useState(readPrices)
        useEffect(() => {
          priceListeners.add(setPrices)
          const onStorage = (event) => {
            if (event.key === PRICE_KEY) setPrices(readPrices())
          }
          globalThis.addEventListener?.('storage', onStorage)
          return () => {
            priceListeners.delete(setPrices)
            globalThis.removeEventListener?.('storage', onStorage)
          }
        }, [])
        return prices
      }
      function isDeepSeekModel(model) {
        return /^deepseek/i.test(String(model ?? ''))
      }
      function effectivePrice(model, overrides) {
        const own = overrides?.[model]
        const base = isDeepSeekModel(model) ? REFERENCE_PRICE : null
        if (base === null && own === undefined) return null
        const merged = { ...base, ...own }
        return PRICE_FIELDS.some(field => Number.isFinite(Number(merged[field]))) ? merged : null
      }
      function costOf(bucket, price) {
        if (bucket === null || bucket === undefined || price === null) return null
        let value = 0
        let priced = false
        for (const field of PRICE_FIELDS) {
          const rate = Number(price[field])
          if (!Number.isFinite(rate)) continue
          priced = true
          value += (Number(bucket[field]) || 0) / 1_000_000 * rate
        }
        return priced ? value : null
      }
      // Money is summed per bucket because each model carries its own price.
      // `complete` is false when a bucket had no price, so the caller can show
      // `≥` instead of pretending an understated total is exact.
      function estimateOf(buckets, prices, fallbackModel) {
        let value = 0
        let priced = 0
        let total = 0
        for (const bucket of buckets) {
          total += 1
          const cost = costOf(bucket, effectivePrice(bucket?.model ?? fallbackModel, prices))
          if (cost === null) continue
          priced += 1
          value += cost
        }
        if (priced === 0) return null
        return { value, complete: priced === total }
      }
      function estimateMark(estimate) {
        return estimate.complete ? '≈' : '≥'
      }
      function errorText(error, copy) {
        if (error === null || error === undefined) return copy.unknown
        if (typeof error.status === 'number') return `HTTP ${error.status}`
        if (error.name === 'AbortError' || error.name === 'TimeoutError') return copy.errorTimeout
        if (error.name === 'TypeError') return copy.errorNetwork
        return copy.unknown
      }
      function formatCost(value) {
        if (typeof value !== 'number' || !Number.isFinite(value)) return '—'
        if (value > 0 && value < 0.01) return '<¥0.01'
        const digits = value < 1 ? 3 : 2
        return `¥${value.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })}`
      }
      function effortLabel(effort, copy) {
        if (typeof effort !== 'string' || effort.length === 0) return null
        return copy.effortShort?.[effort] ?? effort
      }

      // ------------------------------------------------------------------ data --
      const summaryCache = new Map()

      async function loadSummary(sessionId, lang, force) {
        const hit = summaryCache.get(sessionId)
        const now = Date.now()
        if (force !== true && hit !== undefined) {
          if (hit.value !== undefined && now - hit.at < 5_000) return hit.value
          if (hit.promise !== undefined) return hit.promise
        }
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), 15_000)
        const url = `${ROUTE}/summary?sessionId=${encodeURIComponent(sessionId)}&lang=${lang}${force === true ? '&refresh=1' : ''}`
        const promise = (async () => {
          const response = await fetch(url, {
            method: 'GET',
            headers: { accept: 'application/json' },
            cache: 'no-store',
            signal: controller.signal,
          })
          if (!response.ok) {
            const error = new Error(`http-${response.status}`)
            error.status = response.status
            throw error
          }
          return response.json()
        })().finally(() => clearTimeout(timer))
        summaryCache.set(sessionId, { at: hit?.at ?? 0, value: hit?.value, promise })
        try {
          const value = await promise
          summaryCache.set(sessionId, { at: Date.now(), value })
          return value
        } catch (error) {
          summaryCache.delete(sessionId)
          throw error
        }
      }

      function useSummary(sessionId, lang, pollMs, enabled = true) {
        const [state, setState] = useState({ data: null, error: null, loading: true })
        const sequence = useRef(0)
        const alive = useRef(true)
        const load = useCallback(async (force) => {
          if (enabled !== true) return
          if (typeof sessionId !== 'string' || sessionId.length === 0) return
          const id = ++sequence.current
          try {
            const data = await loadSummary(sessionId, lang, force)
            if (alive.current && id === sequence.current) setState({ data, error: null, loading: false })
          } catch (error) {
            if (alive.current && id === sequence.current) {
              setState(previous => ({ data: previous.data, error, loading: false }))
            }
          }
        }, [sessionId, lang, enabled])
        useEffect(() => {
          alive.current = true
          if (enabled !== true) return undefined
          setState({ data: null, error: null, loading: true })
          void load(true)
          return () => { alive.current = false }
        }, [load, enabled])
        useEffect(() => {
          if (!Number.isFinite(pollMs) || pollMs <= 0) return undefined
          const timer = setInterval(() => {
            if (globalThis.document?.visibilityState === 'visible') void load(false)
          }, pollMs)
          const onVisible = () => {
            if (globalThis.document?.visibilityState === 'visible') void load(false)
          }
          globalThis.document?.addEventListener?.('visibilitychange', onVisible)
          return () => {
            clearInterval(timer)
            globalThis.document?.removeEventListener?.('visibilitychange', onVisible)
          }
        }, [pollMs, load])
        return { ...state, refresh: () => load(true) }
      }

      async function requestJson(url, timeoutMs) {
        const controller = new AbortController()
        const timer = setTimeout(() => controller.abort(), timeoutMs)
        try {
          const response = await fetch(url, {
            method: 'GET',
            headers: { accept: 'application/json' },
            cache: 'no-store',
            signal: controller.signal,
          })
          if (!response.ok) {
            const error = new Error(`http-${response.status}`)
            error.status = response.status
            throw error
          }
          return await response.json()
        } finally {
          clearTimeout(timer)
        }
      }

      // The browser names the sessions it wants; the Host reads exactly those
      // logs, so an unticked session costs nothing.
      async function loadSessionUsage(ids, force) {
        return requestJson(
          `${ROUTE}/sessions?ids=${encodeURIComponent(ids.join(','))}${force === true ? '&refresh=1' : ''}`,
          20_000,
        )
      }

      // Header-only listing for the picker: no log is read, so opening the
      // picker stays cheap even with a long history.
      async function loadSessionList(currentId) {
        return requestJson(`${ROUTE}/session-list?current=${encodeURIComponent(currentId)}&limit=60`, 15_000)
      }

      // The API-usage tab is opt-in: loading it reads local session logs on the
      // Host and folds them into an all-local overview.
      async function loadApiUsage(force) {
        return requestJson(`${ROUTE}/api-usage${force === true ? '?refresh=1' : ''}`, 30_000)
      }

      // --------------------------------------------------------------- format --
      function formatTokens(value) {
        const number = Number(value)
        if (!Number.isFinite(number) || number <= 0) return '0'
        if (number < 1_000) return String(Math.round(number))
        if (number < 999_950) {
          const scaled = number / 1_000
          return `${scaled >= 100 ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, '')}k`
        }
        const scaled = number / 1_000_000
        return `${scaled >= 100 ? Math.round(scaled) : scaled.toFixed(1).replace(/\.0$/, '')}M`
      }

      function formatAmount(row, copy) {
        if (row === null || row === undefined) return ''
        const amount = Number(row.amount)
        if (!Number.isFinite(amount)) return `${row.amount} ${row.currency}`
        if (row.currency === 'CREDITS') {
          return `${amount.toLocaleString(undefined, { maximumFractionDigits: 2 })} ${copy.currencies.credits}`
        }
        const symbol = row.currency === 'CNY' ? '¥' : row.currency === 'USD' ? '$' : ''
        const digits = Math.abs(amount) < 1 && amount !== 0 ? 4 : 2
        const text = amount.toLocaleString(undefined, { minimumFractionDigits: digits, maximumFractionDigits: digits })
        return symbol.length > 0 ? `${symbol}${text}` : `${text} ${row.currency}`
      }

      function formatPercent(fraction) {
        if (typeof fraction !== 'number' || !Number.isFinite(fraction)) return '—'
        return `${(fraction * 100).toFixed(fraction >= 0.995 ? 0 : 1)}%`
      }

      function isLowBalance(balance, threshold) {
        if (balance === null || balance === undefined || balance.status !== 'ok' || balance.primary === null) return false
        const { currency, amount } = balance.primary
        if (currency !== 'CNY' && currency !== 'USD') return false
        const value = Number(amount)
        return Number.isFinite(value) && value < threshold
      }

      function timeAgo(timestamp, copy) {
        if (typeof timestamp !== 'number' || !Number.isFinite(timestamp)) return '—'
        const seconds = Math.max(0, Math.round((Date.now() - timestamp) / 1_000))
        if (seconds < 15) return copy.justNow
        if (seconds < 3_600) return `${Math.max(1, Math.round(seconds / 60))} ${copy.minutesAgo}`
        return `${Math.max(1, Math.round(seconds / 3_600))} ${copy.hoursAgo}`
      }

      function modelKey(provider, model) {
        return `${String(provider ?? '')}\u0000${String(model ?? '')}`
      }

      // ---------------------------------------------------------------- styles --
      const S = {
        chip: (low) => ({
          display: 'inline-flex',
          alignItems: 'center',
          gap: '6px',
          maxWidth: '100%',
          padding: '3px 9px',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          borderRadius: 'var(--dsw-radius-lg, 12px)',
          background: 'var(--dsw-alias-bg-module-platform)',
          color: low ? 'var(--dsw-alias-label-caution)' : 'var(--dsw-alias-label-secondary)',
          fontSize: '12px',
          lineHeight: '18px',
          cursor: 'pointer',
          fontFamily: 'inherit',
          whiteSpace: 'nowrap',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
        }),
        chipName: {
          maxWidth: '190px',
          overflow: 'hidden',
          textOverflow: 'ellipsis',
          whiteSpace: 'nowrap',
          color: 'var(--dsw-alias-label-primary)',
        },
        chipDot: { color: 'var(--dsw-alias-label-dimmed)' },
        chipBalance: (low) => ({
          color: low ? 'var(--dsw-alias-label-caution)' : 'var(--dsw-alias-label-secondary)',
          fontVariantNumeric: 'tabular-nums',
        }),
        overlay: {
          position: 'fixed',
          inset: 0,
          zIndex: 2_147_000_000,
          display: 'flex',
          alignItems: 'flex-start',
          justifyContent: 'center',
          padding: '24px',
          overflowY: 'auto',
          background: 'var(--dsw-alias-bg-mask-1)',
        },
        dialog: {
          width: 'min(560px, 100%)',
          maxHeight: 'calc(100vh - 48px)',
          display: 'flex',
          flexDirection: 'column',
          overflow: 'hidden',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-lg, 12px)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-primary)',
          boxShadow: '0 24px 64px var(--dsw-alias-bg-mask-1)',
          outline: 'none',
        },
        dialogHeader: {
          display: 'flex',
          alignItems: 'center',
          gap: '10px',
          padding: '14px 16px 10px',
          borderBottom: '0.5px solid var(--dsw-alias-border-l1)',
        },
        dialogBody: {
          padding: '14px 16px 16px',
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          display: 'flex',
          flexDirection: 'column',
          gap: '14px',
        },
        title: { margin: 0, fontSize: '15px', fontWeight: 600, flex: 1 },
        close: {
          width: '26px',
          height: '26px',
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          border: 'none',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'transparent',
          color: 'var(--dsw-alias-label-tertiary)',
          cursor: 'pointer',
          fontFamily: 'inherit',
          fontSize: '16px',
          lineHeight: 1,
        },
        card: {
          padding: '12px 14px',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          borderRadius: 'var(--dsw-radius-lg, 10px)',
          background: 'var(--dsw-alias-bg-layer-2)',
          display: 'flex',
          flexDirection: 'column',
          gap: '8px',
        },
        row: { display: 'flex', alignItems: 'center', gap: '8px' },
        label: { fontSize: '12px', color: 'var(--dsw-alias-label-tertiary)' },
        value: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)' },
        mono: { fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: '12px' },
        big: { fontSize: '22px', fontWeight: 600, lineHeight: '28px', fontVariantNumeric: 'tabular-nums' },
        grid: { display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: '8px' },
        stat: {
          padding: '8px 10px',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
          display: 'flex',
          flexDirection: 'column',
          gap: '2px',
        },
        statValue: { fontSize: '14px', fontWeight: 600, fontVariantNumeric: 'tabular-nums' },
        bar: {
          display: 'flex',
          width: '100%',
          height: '6px',
          overflow: 'hidden',
          borderRadius: '999px',
          background: 'var(--dsw-alias-bg-layer-3)',
        },
        button: (primary) => ({
          display: 'inline-flex',
          alignItems: 'center',
          justifyContent: 'center',
          gap: '6px',
          height: '28px',
          padding: '0 12px',
          border: primary ? 'none' : '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: primary ? 'var(--dsw-alias-brand-primary)' : 'transparent',
          color: primary ? 'var(--dsw-alias-label-primary-foreground)' : 'var(--dsw-alias-label-secondary)',
          fontSize: '12px',
          fontFamily: 'inherit',
          cursor: 'pointer',
        }),
        link: {
          color: 'var(--dsw-alias-brand-primary)',
          fontSize: '12px',
          textDecoration: 'none',
        },
        tabs: { display: 'flex', gap: '4px', borderBottom: '0.5px solid var(--dsw-alias-border-l1)' },
        tab: (active) => ({
          padding: '6px 12px',
          border: 'none',
          borderBottom: active ? '2px solid var(--dsw-alias-brand-primary)' : '2px solid transparent',
          background: 'transparent',
          color: active ? 'var(--dsw-alias-label-primary)' : 'var(--dsw-alias-label-tertiary)',
          fontSize: '12px',
          fontFamily: 'inherit',
          cursor: 'pointer',
        }),
        note: { margin: 0, fontSize: '11px', lineHeight: '17px', color: 'var(--dsw-alias-label-tertiary)' },
        warn: { color: 'var(--dsw-alias-label-caution)', fontSize: '12px' },
        error: { color: 'var(--dsw-alias-state-error-primary)', fontSize: '12px' },
        list: { display: 'flex', flexDirection: 'column', gap: '6px' },
        listRow: {
          display: 'flex',
          alignItems: 'baseline',
          gap: '8px',
          padding: '6px 0',
          borderTop: '0.5px solid var(--dsw-alias-border-l1)',
        },
        grow: { flex: 1, minWidth: 0 },
        picker: {
          display: 'flex',
          flexDirection: 'column',
          gap: '6px',
          padding: '8px 10px',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
        },
        pickerList: {
          display: 'flex',
          flexDirection: 'column',
          maxHeight: '190px',
          overflowY: 'auto',
        },
        pickerRow: {
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          padding: '5px 2px',
          borderTop: '0.5px solid var(--dsw-alias-border-l1)',
          cursor: 'pointer',
        },
        checkbox: { flex: 'none', margin: 0, accentColor: 'var(--dsw-alias-brand-primary)' },
        ellipsis: { overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' },
        switchTrack: (on) => ({
          position: 'relative',
          width: '36px',
          height: '20px',
          padding: 0,
          border: 'none',
          borderRadius: '999px',
          background: on ? 'var(--dsw-alias-brand-primary)' : 'var(--dsw-alias-border-l2)',
          cursor: 'pointer',
          flex: 'none',
        }),
        switchKnob: (on) => ({
          position: 'absolute',
          top: '2px',
          left: on ? '18px' : '2px',
          width: '16px',
          height: '16px',
          borderRadius: '50%',
          background: 'var(--dsw-alias-bg-layer-1)',
          transition: 'left 120ms ease',
        }),
        select: {
          height: '28px',
          padding: '0 8px',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-primary)',
          fontFamily: 'inherit',
          fontSize: '12px',
        },
        pre: {
          margin: 0,
          padding: '10px 12px',
          overflowX: 'auto',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-secondary)',
          fontSize: '11px',
          lineHeight: '17px',
        },
        priceInput: {
          width: '100%',
          minWidth: 0,
          height: '26px',
          padding: '0 6px',
          border: '0.5px solid var(--dsw-alias-border-l2)',
          borderRadius: 'var(--dsw-radius-md, 8px)',
          background: 'var(--dsw-alias-bg-layer-1)',
          color: 'var(--dsw-alias-label-primary)',
          fontFamily: 'inherit',
          fontSize: '11px',
          boxSizing: 'border-box',
        },
        section: { display: 'flex', flexDirection: 'column', gap: '14px', maxWidth: '880px' },
        pageIntro: { margin: 0, fontSize: '14px', lineHeight: '22px', color: 'var(--dsw-alias-label-tertiary)' },
        providerName: { fontSize: '13px', color: 'var(--dsw-alias-label-primary)' },
        providerId: { fontSize: '11px', color: 'var(--dsw-alias-label-tertiary)' },
        badge: (on) => ({
          padding: '1px 7px',
          borderRadius: '999px',
          background: on ? 'var(--dsw-alias-bg-layer-3)' : 'transparent',
          border: '0.5px solid var(--dsw-alias-border-l1)',
          color: on ? 'var(--dsw-alias-label-secondary)' : 'var(--dsw-alias-label-tertiary)',
          fontSize: '11px',
          whiteSpace: 'nowrap',
        }),
      }

      function GaugeIcon() {
        return h('svg', {
          viewBox: '0 0 16 16',
          width: 13,
          height: 13,
          'aria-hidden': true,
          style: { flex: 'none' },
        },
          h('path', { d: 'M2 13V9', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round' }),
          h('path', { d: 'M6 13V5.5', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round' }),
          h('path', { d: 'M10 13V2', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round' }),
          h('path', { d: 'M14 13V7', stroke: 'currentColor', strokeWidth: '2', strokeLinecap: 'round', opacity: '0.45' }),
        )
      }

      function Toggle({ checked, onChange, label }) {
        return h('button', {
          type: 'button',
          role: 'switch',
          'aria-checked': checked,
          'aria-label': label,
          style: S.switchTrack(checked),
          onClick: () => onChange(!checked),
        }, h('span', { style: S.switchKnob(checked) }))
      }

      function sourceLabel(balance, copy) {
        const key = balance?.source ?? 'none'
        return copy.sourceLabels[key] ?? copy.unknown
      }

      function reasonText(balance, copy) {
        if (balance === null || balance === undefined) return copy.reasons['no-source']
        return copy.reasons[balance.reason] ?? copy.reasons['no-source']
      }

      // ------------------------------------------------------------- balance UI --
      function BalanceSection({ data, copy, onRefresh, busy }) {
        const balance = data?.balance ?? null
        const low = isLowBalance(balance, data?.lowBalanceThreshold ?? 10)
        const rows = Array.isArray(balance?.rows) ? balance.rows : []
        const primary = balance?.primary ?? null
        const primaryCurrency = primary?.currency
        const splits = rows.filter(row => row.kind !== 'credits'
          && !(row.kind === 'total' && row.currency === primaryCurrency))
        const showHint = balance === null
          || balance.reason === 'no-source'
          || balance.reason === 'disabled'
          || balance.reason === 'config-invalid'
        const splitLabel = (row) => row.kind === 'total'
          ? row.currency
          : row.kind === 'bonus'
            ? copy.bonus
            : row.kind === 'granted'
              ? copy.granted
              : copy.recharge
        return h('div', { style: S.card },
          h('div', { style: S.row },
            h('span', { style: { ...S.label, flex: 1 } }, copy.balance),
            h('span', { style: S.label }, `${copy.balanceSource}: ${sourceLabel(balance, copy)}`),
            h('button', {
              type: 'button',
              style: S.button(false),
              disabled: busy === true,
              onClick: () => onRefresh(),
            }, busy === true ? copy.refreshing : copy.refresh),
          ),
          balance !== null && balance.status === 'ok'
            ? h(React.Fragment, null,
              h('div', { style: S.row },
                h('span', { style: { ...S.big, color: low ? 'var(--dsw-alias-label-caution)' : undefined } }, formatAmount(primary, copy)),
                low ? h('span', { style: S.warn }, copy.low) : null,
                h('span', { style: { ...S.label, flex: 1, textAlign: 'right' } }, `${copy.updated} ${timeAgo(balance.updatedAt, copy)}`),
              ),
              splits.length > 0
                ? h('div', { style: S.list }, splits.map((row, index) => h('div', { key: `${row.kind}-${row.currency}-${row.amount}-${index}`, style: { ...S.row, justifyContent: 'space-between' } },
                  h('span', { style: S.label }, splitLabel(row)),
                  h('span', { style: { ...S.value, fontVariantNumeric: 'tabular-nums' } }, formatAmount(row, copy)),
                )))
                : null,
              balance.meta?.expiringSoon !== undefined
                ? h('p', { style: S.note }, `${copy.expiringSoon}: ${balance.meta.expiringSoon} ${copy.currencies.credits}`)
                : null,
              balance.meta?.accountName !== undefined
                ? h('p', { style: S.note }, `${copy.account}: ${balance.meta.accountName}`)
                : null,
              balance.meta?.fallbackFrom !== undefined
                ? h('p', { style: S.note }, copy.fallbackNote)
                : null,
              balance.links !== null && balance.links !== undefined
                ? h('div', { style: { ...S.row, gap: '14px' } },
                  balance.links.topUpUrl ? h('a', { style: S.link, href: balance.links.topUpUrl, target: '_blank', rel: 'noopener noreferrer' }, copy.topUp) : null,
                  balance.links.usageUrl ? h('a', { style: S.link, href: balance.links.usageUrl, target: '_blank', rel: 'noopener noreferrer' }, copy.usagePage) : null,
                )
                : null,
            )
            : h(React.Fragment, null,
              h('p', { style: balance?.status === 'error' ? S.error : S.note }, reasonText(balance, copy)),
              showHint ? h('p', { style: S.note }, copy.hintNoSource) : null,
              showHint ? h('p', { style: S.note }, copy.hintCustom) : null,
            ),
        )
      }

      // -------------------------------------------------------------- usage UI --
      function UsageSection({ data, copy, prices }) {
        const usage = data?.usage ?? { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0, calls: 0 }
        const total = Math.max(0, Number(usage.total) || 0)
        // A session can switch models, and each bucket carries its own price, so
        // the money must be summed per bucket instead of applying the current
        // model's price to the whole session.
        const buckets = Array.isArray(data?.byModel) && data.byModel.length > 0
          ? data.byModel
          : [{ ...usage, model: data?.model?.id }]
        const estimate = estimateOf(buckets, prices, data?.model?.id)
        const segments = [
          { key: 'input', value: usage.input, color: 'var(--dsw-alias-brand-primary)' },
          { key: 'cacheRead', value: usage.cacheRead, color: 'var(--dsw-alias-state-success-primary)' },
          { key: 'cacheWrite', value: usage.cacheWrite, color: 'var(--dsw-alias-state-warn-primary)' },
          { key: 'output', value: usage.output, color: 'var(--dsw-alias-label-tertiary)' },
        ]
        return h('div', { style: S.card },
          h('div', { style: S.row },
            h('span', { style: { ...S.label, flex: 1 } }, copy.sessionUsage),
            h('span', { style: S.label }, `${copy.requests}: ${data?.requests ?? 0}`),
          ),
          h('div', { style: S.row },
            h('span', { style: S.big }, formatTokens(total)),
            h('span', { style: S.label }, copy.tokensUnit),
            h('span', { style: { flex: 1 } }),
            h('span', { style: S.label }, `${copy.cacheHit}: ${formatPercent(data?.cacheHitRate)}`),
          ),
          h('div', { style: S.row },
            h('span', { style: { ...S.label, flex: 1 } }, copy.estimatedCost),
            h('span', {
              style: S.value,
              title: estimate !== null && estimate.complete === false ? copy.costPartial : undefined,
            }, estimate === null ? copy.costUnavailable : `${estimateMark(estimate)} ${formatCost(estimate.value)}`),
          ),
          total > 0
            ? h('div', { style: S.bar }, segments.map(segment => segment.value > 0
              ? h('span', {
                key: segment.key,
                title: `${copy[segment.key]}: ${formatTokens(segment.value)}`,
                style: { width: `${Math.max(1, (segment.value / total) * 100)}%`, background: segment.color, height: '100%' },
              })
              : null))
            : null,
          h('div', { style: S.grid },
            h('div', { style: S.stat }, h('span', { style: S.label }, copy.input), h('span', { style: S.statValue }, formatTokens(usage.input))),
            h('div', { style: S.stat }, h('span', { style: S.label }, copy.output), h('span', { style: S.statValue }, formatTokens(usage.output))),
            h('div', { style: S.stat }, h('span', { style: S.label }, copy.cacheRead), h('span', { style: S.statValue }, formatTokens(usage.cacheRead))),
            h('div', { style: S.stat }, h('span', { style: S.label }, copy.cacheWrite), h('span', { style: S.statValue }, formatTokens(usage.cacheWrite))),
          ),
        )
      }

      function ByModelSection({ data, copy, prices }) {
        const rows = Array.isArray(data?.byModel) ? data.byModel : []
        if (rows.length === 0) return null
        const current = data?.model
        return h('div', { style: S.card },
          h('div', { style: S.label }, copy.byModel),
          h('div', { style: S.list }, rows.map(row => {
            // A model can appear once per reasoning effort; mark only the bucket
            // the session is actually using now.
            const sameModel = current !== null && current !== undefined
              && modelKey(row.provider, row.model) === modelKey(current.provider, current.id)
            const active = sameModel
              && (current.reasoningEffort === null || current.reasoningEffort === undefined
                || (row.reasoningEffort ?? null) === current.reasoningEffort)
            const effort = effortLabel(row.reasoningEffort, copy)
            const cost = costOf(row, effectivePrice(row.model, prices))
            return h('div', { key: `${modelKey(row.provider, row.model)}\u0000${row.reasoningEffort ?? ''}`, style: S.listRow },
              h('div', { style: S.grow },
                h('div', { style: { ...S.value, ...S.ellipsis } }, row.modelName || row.model),
                h('div', { style: { ...S.providerId, ...S.ellipsis } }, `${row.providerName || row.provider} · ${row.model}`),
              ),
              effort !== null ? h('span', { style: S.badge(false) }, effort) : null,
              active ? h('span', { style: S.badge(true) }, copy.currentModel) : null,
              h('div', { style: { textAlign: 'right' } },
                h('div', { style: { ...S.statValue, fontSize: '13px' } }, formatTokens(row.total)),
                h('div', { style: S.providerId }, cost === null ? `×${row.calls}` : `≈ ${formatCost(cost)} · ×${row.calls}`),
              ),
            )
          })),
        )
      }

      function sessionCost(session, prices) {
        const buckets = Array.isArray(session?.byModel) && session.byModel.length > 0
          ? session.byModel
          : [session?.usage]
        return estimateOf(buckets, prices, session?.model)
      }

      // The picker lists workspace sessions from headers alone. Nothing here
      // reads a log: a session is only measured once it is ticked.
      function SessionPicker({ picker, copy, selected, currentId, onToggle, onSelectAll, onSelectCurrent, onRetry, onClose }) {
        const rows = Array.isArray(picker.data?.sessions) ? picker.data.sessions : []
        return h('div', { style: S.picker },
          h('div', { style: { ...S.row, flexWrap: 'wrap' } },
            h('span', { style: { ...S.label, flex: 1 } }, copy.pickerTitle),
            h('button', { type: 'button', style: S.button(false), disabled: rows.length === 0, onClick: () => onSelectAll(rows) }, copy.selectAll),
            h('button', { type: 'button', style: S.button(false), disabled: currentId === null, onClick: () => onSelectCurrent(currentId) }, copy.currentOnly),
            h('button', { type: 'button', style: S.button(false), onClick: onClose }, copy.done),
          ),
          picker.error !== null
            ? h('div', { style: S.row },
              h('span', { style: { ...S.error, flex: 1 } }, `${copy.loadFailed}: ${errorText(picker.error, copy)}`),
              h('button', { type: 'button', style: S.button(false), onClick: onRetry }, copy.retry),
            )
            : null,
          picker.loading === true
            ? h('p', { style: S.note }, copy.loadingShort)
            : rows.length > 0
              ? h('div', { style: S.pickerList }, rows.map(session => h('label', { key: session.id, style: S.pickerRow },
                h('input', {
                  type: 'checkbox',
                  style: S.checkbox,
                  checked: selected.includes(session.id),
                  onChange: () => onToggle(session.id),
                }),
                h('span', { style: { ...S.grow, ...S.ellipsis } }, session.title || copy.unnamedSession),
                session.origin === 'subagent' ? h('span', { style: S.badge(false) }, copy.subagent) : null,
                session.id === currentId ? h('span', { style: S.badge(true) }, copy.currentBadge) : null,
                h('span', { style: S.providerId }, timeAgo(session.createdAt, copy)),
              )))
              : picker.error === null && picker.data !== null
                ? h('p', { style: S.note }, copy.pickerEmpty)
                : null,
          h('p', { style: S.note }, copy.pickerHint),
        )
      }

      function SessionsSection({
        sessions,
        error,
        loading,
        copy,
        prices,
        selected,
        currentId,
        picker,
        onToggle,
        onSelectAll,
        onSelectCurrent,
        onRetry,
        onOpenPicker,
        onClosePicker,
        onRefresh,
      }) {
        const rows = Array.isArray(sessions?.sessions) ? sessions.sessions : []
        const totals = sessions?.totals ?? null
        const estimates = rows.map(session => sessionCost(session, prices))
        const totalCost = estimates.reduce((sum, estimate) => (estimate === null ? sum : sum + estimate.value), 0)
        const anyCost = estimates.some(estimate => estimate !== null)
        // An exact "≈" is only honest when every row was priced.
        const totalComplete = estimates.length === rows.length
          && estimates.every(estimate => estimate !== null && estimate.complete === true)
        const empty = selected.length === 0
          ? h('p', { style: S.note }, copy.noSelection)
          : !loading && error === null
            ? h('p', { style: S.note }, copy.noSessions)
            : null
        return h('div', { style: S.card },
          h('div', { style: { ...S.row, flexWrap: 'wrap' } },
            h('span', { style: { ...S.value, flex: 1 } }, copy.sessions),
            h('span', { style: S.label }, `${copy.selectedPrefix} ${selected.length} ${copy.sessionsUnit}`),
            h('button', {
              type: 'button',
              style: S.button(false),
              'aria-expanded': picker.open === true,
              onClick: () => (picker.open === true ? onClosePicker() : onOpenPicker()),
            }, copy.selectSessions),
            h('button', {
              type: 'button',
              style: S.button(false),
              disabled: loading === true || selected.length === 0,
              onClick: () => onRefresh(),
            }, loading === true ? copy.refreshing : copy.refresh),
          ),
          picker.open === true
            ? h(SessionPicker, {
              picker,
              copy,
              selected,
              currentId,
              onToggle,
              onSelectAll,
              onSelectCurrent,
              onRetry: retryPicker,
              onClose: onClosePicker,
            })
            : null,
          h('p', { style: S.note }, copy.sessionsHint),
          error !== null
            ? h('p', { style: S.error }, `${copy.loadFailed}: ${errorText(error, copy)}`)
            : null,
          sessions?.partial === true
            ? h('p', { style: S.warn }, copy.sessionsPartial)
            : null,
          totals !== null
            ? h('div', { style: { ...S.row, padding: '8px 0' } },
              h('span', { style: { ...S.value, flex: 1 } }, copy.sessionTotals),
              h('span', { style: S.label }, `${formatTokens(totals.total)} tokens · ${totals.calls} ${copy.sessionCalls}`),
              h('span', {
                style: S.value,
                title: anyCost && totalComplete === false ? copy.costPartial : undefined,
              }, anyCost ? `${totalComplete ? '≈' : '≥'} ${formatCost(totalCost)}` : copy.costUnavailable),
            )
            : null,
          rows.length > 0
            ? h('div', { style: S.list }, rows.map(session => {
              const cost = sessionCost(session, prices)
              const effort = effortLabel(session.reasoningEffort, copy)
              return h('div', { key: session.id, style: S.listRow },
                h('div', { style: S.grow },
                  h('div', { style: { ...S.value, ...S.ellipsis } }, session.title || copy.unnamedSession),
                  h('div', { style: { ...S.providerId, ...S.ellipsis } },
                    `${session.id === currentId ? `${copy.currentBadge} · ` : ''}${timeAgo(session.updatedAt, copy)} · ${session.modelName || session.model || copy.unknown}${effort === null ? '' : ` · ${copy.effort}: ${effort}`}${session.origin === 'subagent' ? ` · ${copy.subagent}` : ''}`),
                ),
                h('div', { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
                  h('div', { style: { ...S.statValue, fontSize: '13px' } }, formatTokens(session.usage?.total)),
                  h('div', { style: S.providerId }, cost === null ? `${session.usage?.calls ?? 0} ${copy.sessionCalls}` : `${estimateMark(cost)} ${formatCost(cost.value)} · ${session.usage?.calls ?? 0} ${copy.sessionCalls}`),
                ),
              )
            }))
            : empty,
        )
      }

      // ------------------------------------------------------------ api monitor --
      // One aggregate bucket's estimated spend, using the per-model prices the
      // user already configured in Settings.
      function bucketCost(bucket, prices) {
        if (bucket === null || bucket === undefined) return null
        return costOf(bucket, effectivePrice(bucket.model, prices))
      }

      function ApiMonitorSection({ copy, prices }) {
        const [state, setState] = useState({ data: null, error: null, loading: true })
        useEffect(() => {
          let alive = true
          void (async () => {
            try {
              const data = await loadApiUsage(false)
              if (alive) setState({ data, error: null, loading: false })
            } catch (error) {
              if (alive) setState(previous => ({ data: previous.data, error, loading: false }))
            }
          })()
          return () => { alive = false }
        }, [])
        const data = state.data
        const scope = data?.scope ?? null
        const totals = data?.totals ?? null
        const byModel = Array.isArray(data?.byModel) ? data.byModel : []
        const records = Array.isArray(data?.records) ? data.records : []
        const modelCosts = byModel.map(bucket => bucketCost(bucket, prices))
        const totalCost = modelCosts.reduce((sum, cost) => sum + (cost ?? 0), 0)
        const anyCost = modelCosts.some(cost => cost !== null)
        const complete = byModel.length > 0 && modelCosts.every(cost => cost !== null)

        const scopeStats = [
          { label: copy.apiWorkspaces, value: scope?.workspaces ?? 0 },
          { label: copy.apiSessions, value: scope?.sessions ?? 0 },
          { label: copy.apiProviders, value: scope?.providers ?? 0 },
          { label: copy.apiModels, value: scope?.models ?? 0 },
          { label: copy.apiDays, value: scope?.days ?? 0 },
          { label: copy.apiCalls, value: scope?.records ?? 0 },
        ]

        return h('div', { style: S.card },
          h('div', { style: S.row },
            h('span', { style: { ...S.value, flex: 1 } }, copy.apiTitle),
            h('span', { style: S.badge(true) }, copy.apiReadScope),
            h('button', {
              type: 'button',
              style: S.button(false),
              disabled: state.loading === true,
              onClick: () => {
                setState(previous => ({ ...previous, loading: true }))
                void (async () => {
                  try {
                    const page = await loadApiUsage(true)
                    setState({ data: page, error: null, loading: false })
                  } catch (error) {
                    setState(previous => ({ data: previous.data, error, loading: false }))
                  }
                })()
              },
            }, state.loading === true ? copy.refreshing : copy.refresh),
          ),
          h('p', { style: S.note }, copy.apiNote),
          data?.device
            ? h('p', { style: S.note }, `${copy.apiDevice}: ${data.device}`)
            : null,
          state.error !== null
            ? h('p', { style: S.error }, `${copy.loadFailed}: ${errorText(state.error, copy)}`)
            : null,
          data?.partial === true
            ? h('p', { style: S.warn }, copy.apiPartial)
            : null,
          state.loading === true && data === null
            ? h('p', { style: S.note }, copy.loadingShort)
            : scope === null || scope.records === 0
              ? h('p', { style: S.note }, copy.apiNoData)
              : h(React.Fragment, null,
                h('div', { style: S.grid }, scopeStats.map(stat => h('div', { key: stat.label, style: S.stat },
                  h('span', { style: S.label }, stat.label),
                  h('span', { style: S.statValue }, String(stat.value)),
                ))),
                h('div', { style: { ...S.row, padding: '8px 0' } },
                  h('span', { style: { ...S.value, flex: 1 } }, copy.apiTotalTokens),
                  h('span', { style: S.label }, `${formatTokens(totals?.total)} ${copy.tokensUnit}`),
                ),
                h('div', { style: { ...S.row, padding: '0 0 8px' } },
                  h('span', { style: { ...S.value, flex: 1 } }, copy.apiEstimatedSpend),
                  h('span', {
                    style: S.value,
                    title: anyCost && complete === false ? copy.costPartial : undefined,
                  }, anyCost ? `${complete ? '≈' : '≥'} ${formatCost(totalCost)}` : copy.costUnavailable),
                ),
                h('div', { style: S.label }, copy.apiByModel),
                h('div', { style: S.list }, byModel.map((bucket, index) => h('div', { key: `${modelKey(bucket.provider, bucket.model)}\u0000${bucket.reasoningEffort ?? ''}`, style: S.listRow },
                  h('div', { style: S.grow },
                    h('div', { style: { ...S.value, ...S.ellipsis } }, bucket.modelName || bucket.model),
                    h('div', { style: { ...S.providerId, ...S.ellipsis } }, `${bucket.providerName || bucket.provider} · ${bucket.model}`),
                  ),
                  h('div', { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
                    h('div', { style: { ...S.statValue, fontSize: '13px' } }, formatTokens(bucket.total)),
                    h('div', { style: S.providerId }, modelCosts[index] === null
                      ? `${bucket.calls} ${copy.apiCalls}`
                      : `≈ ${formatCost(modelCosts[index])} · ${bucket.calls} ${copy.apiCalls}`),
                  ),
                ))),
                h('div', { style: S.label }, copy.apiRecords),
                h('div', { style: S.list }, records.slice(0, 40).map((record, index) => h('div', { key: `${record.sessionId}-${record.time ?? index}-${index}`, style: S.listRow },
                  h('div', { style: S.grow },
                    h('div', { style: { ...S.value, ...S.ellipsis } }, record.model),
                    h('div', { style: { ...S.providerId, ...S.ellipsis } },
                      `${record.provider} · ${record.cwd ?? copy.apiDevice} · ${record.time ? timeAgo(record.time, copy) : copy.unknown}`),
                  ),
                  h('div', { style: { textAlign: 'right', whiteSpace: 'nowrap' } },
                    h('div', { style: { ...S.statValue, fontSize: '13px' } }, formatTokens(record.total)),
                    h('div', { style: S.providerId }, `${record.calls} ${copy.apiCalls}`),
                  ),
                ))),
              ),
        )
      }

      // ------------------------------------------------------------------ dialog --
      function UsageDialog({ sessionId, data, error, loading, refresh, onClose, copy }) {
        const panelRef = useRef(null)
        const bodyRef = useRef(null)
        const overlayRef = useRef(null)
        const titleRef = useRef(null)
        const prices = usePrices()
        // The panel starts on the session the user is working in. Every other
        // session is opt-in, so opening the dialog never walks the whole corpus.
        const [selected, setSelected] = useState(() => (typeof sessionId === 'string' && sessionId.length > 0 ? [sessionId] : []))
        const [sessions, setSessions] = useState({ data: null, error: null, loading: true })
        const [picker, setPicker] = useState({ open: false, data: null, error: null, loading: false, tried: false })
        const [tab, setTab] = useState('usage')
        const selectionKey = selected.join(',')

        useEffect(() => {
          let alive = true
          if (selected.length === 0) {
            setSessions({ data: null, error: null, loading: false })
            return undefined
          }
          setSessions(previous => ({ data: previous.data, error: null, loading: true }))
          // Debounce so ticking several boxes in a row is one read, not one per
          // click; the Host caches by id set, but each read still touches disk.
          const timer = setTimeout(() => {
            void (async () => {
              try {
                const page = await loadSessionUsage(selected, false)
                if (alive) setSessions({ data: page, error: null, loading: false })
              } catch (error) {
                if (alive) setSessions(previous => ({ data: previous.data, error, loading: false }))
              }
            })()
          }, 250)
          return () => {
            alive = false
            clearTimeout(timer)
          }
        }, [selectionKey])

        useEffect(() => {
          if (picker.open !== true || picker.tried === true || picker.loading === true) return
          setPicker(previous => ({ ...previous, loading: true, tried: true }))
          void (async () => {
            try {
              const page = await loadSessionList(sessionId)
              setPicker({ open: true, data: page, error: null, loading: false, tried: true })
            } catch (error) {
              // Keep the picker usable: the current selection still renders.
              setPicker({ open: true, data: null, error, loading: false, tried: true })
            }
          })()
        }, [picker.open, picker.tried, picker.loading, sessionId])

        const reloadSelected = useCallback(async (force) => {
          if (selected.length === 0) return
          setSessions(previous => ({ ...previous, loading: true }))
          try {
            const page = await loadSessionUsage(selected, force)
            setSessions({ data: page, error: null, loading: false })
          } catch (error) {
            setSessions(previous => ({ data: previous.data, error, loading: false }))
          }
        }, [selectionKey])

        const toggle = useCallback((id) => {
          setSelected(previous => {
            if (previous.includes(id)) return previous.filter(item => item !== id)
            if (previous.length >= MAX_SELECTED) return previous
            return [...previous, id]
          })
        }, [])
        const selectAll = useCallback((rows) => {
          setSelected(rows.slice(0, MAX_SELECTED).map(row => row.id))
        }, [])
        const selectCurrent = useCallback((id) => {
          setSelected(typeof id === 'string' && id.length > 0 ? [id] : [])
        }, [])
        const openPicker = useCallback(() => setPicker(previous => ({ ...previous, open: true })), [])
        const closePicker = useCallback(() => setPicker(previous => ({ ...previous, open: false })), [])
        const retryPicker = useCallback(() => {
          setPicker(previous => ({ ...previous, data: null, error: null, tried: false }))
        }, [])

        const initialScroll = useRef(false)
        useEffect(() => {
          if (initialScroll.current || sessions.data === null) return
          initialScroll.current = true
          if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
          if (overlayRef.current !== null) overlayRef.current.scrollTop = 0
        }, [sessions.data])
        useEffect(() => {
          const previous = globalThis.document?.activeElement
          titleRef.current?.focus?.({ preventScroll: true })
          const reset = () => {
            if (bodyRef.current !== null) bodyRef.current.scrollTop = 0
            if (overlayRef.current !== null) overlayRef.current.scrollTop = 0
          }
          reset()
          const frame = globalThis.requestAnimationFrame?.(reset)
          const onKeyDown = (event) => {
            if (event.key === 'Escape') {
              event.preventDefault()
              onClose()
              return
            }
            if (event.key !== 'Tab') return
            const panel = panelRef.current
            if (panel === null) return
            const focusable = panel.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')
            if (focusable.length === 0) return
            const first = focusable[0]
            const last = focusable[focusable.length - 1]
            if (event.shiftKey && globalThis.document.activeElement === first) {
              event.preventDefault()
              last.focus()
            } else if (!event.shiftKey && globalThis.document.activeElement === last) {
              event.preventDefault()
              first.focus()
            }
          }
          globalThis.document?.addEventListener?.('keydown', onKeyDown, true)
          return () => {
            if (frame !== undefined) globalThis.cancelAnimationFrame?.(frame)
            globalThis.document?.removeEventListener?.('keydown', onKeyDown, true)
            try { previous?.focus?.() } catch { /* detached */ }
          }
        }, [onClose])

        const model = data?.model ?? null
        const usageBody = !data && loading
          ? h('p', { style: S.note }, copy.loadingShort)
          : !data && error
            ? h('div', { style: S.card },
              h('p', { style: S.error }, `${copy.loadFailed}: ${errorText(error, copy)}`),
              h('button', { type: 'button', style: S.button(true), onClick: () => refresh() }, copy.retry),
            )
            : h(React.Fragment, null,
              error !== null ? h('p', { style: S.warn }, copy.stale) : null,
              h('div', { style: S.card },
                h('div', { style: S.row },
                  h('div', { style: S.grow },
                    h('div', { style: S.label }, copy.currentModel),
                    h('div', { style: { fontSize: '17px', fontWeight: 600, lineHeight: '24px', ...S.ellipsis } }, model?.name ?? model?.id ?? copy.chipFallback),
                    h('div', { style: { ...S.providerId, ...S.ellipsis } }, `${model?.providerName ?? copy.unknown} · ${model?.id ?? '—'}`),
                  ),
                  model?.reasoningEffort
                    ? h('span', { style: S.badge(false) }, `${copy.effort}: ${effortLabel(model.reasoningEffort, copy)}`)
                    : null,
                ),
              ),
              h(UsageSection, { data, copy, prices }),
              h(ByModelSection, { data, copy, prices }),
              h(BalanceSection, { data, copy, onRefresh: () => refresh(), busy: loading }),
              h(SessionsSection, {
                sessions: sessions.data,
                error: sessions.error,
                loading: sessions.loading,
                copy,
                prices,
                selected,
                currentId: typeof sessionId === 'string' && sessionId.length > 0 ? sessionId : null,
                picker,
                onToggle: toggle,
                onSelectAll: selectAll,
                onSelectCurrent: selectCurrent,
                onOpenPicker: openPicker,
                onClosePicker: closePicker,
                onRefresh: () => { void reloadSelected(true) },
              }),
              h('p', { style: S.note }, copy.note),
            )
        const body = h(React.Fragment, null,
          h('div', { style: S.tabs },
            h('button', {
              type: 'button',
              style: S.tab(tab === 'usage'),
              'aria-pressed': tab === 'usage',
              onClick: () => setTab('usage'),
            }, copy.tabUsage),
            h('button', {
              type: 'button',
              style: S.tab(tab === 'api'),
              'aria-pressed': tab === 'api',
              onClick: () => setTab('api'),
            }, copy.tabApi),
          ),
          tab === 'api'
            ? h(ApiMonitorSection, { copy, prices })
            : usageBody,
        )

        const overlay = h('div', {
          ref: overlayRef,
          style: S.overlay,
          onMouseDown: (event) => {
            if (event.target === event.currentTarget) onClose()
          },
        }, h('div', {
          ref: panelRef,
          role: 'dialog',
          'aria-modal': 'true',
          'aria-label': copy.dialogTitle,
          tabIndex: -1,
          style: S.dialog,
          onMouseDown: (event) => event.stopPropagation(),
        },
          h('div', { style: S.dialogHeader },
            h('h2', { ref: titleRef, tabIndex: -1, style: { ...S.title, outline: 'none' } }, copy.dialogTitle),
            loading && data ? h('span', { style: S.label }, copy.refreshing) : null,
            h('button', {
              type: 'button',
              style: S.close,
              'aria-label': copy.close,
              onClick: onClose,
            }, '×'),
          ),
          h('div', { ref: bodyRef, style: S.dialogBody }, body),
        ))
        if (typeof ReactDOM?.createPortal === 'function' && globalThis.document?.body) {
          return ReactDOM.createPortal(overlay, globalThis.document.body)
        }
        return overlay
      }

      // ------------------------------------------------------------------- chip --
      function ChipView({ sessionId, appCtx }) {
        const lang = detectLang(appCtx)
        const copy = COPY[lang]
        const prefs = usePrefs()
        const [open, setOpen] = useState(false)
        const pollMs = prefs.autoRefresh
          ? (open ? Math.min(15, prefs.refreshSec) : prefs.refreshSec) * 1_000
          : 0
        const { data, error, loading, refresh } = useSummary(sessionId, lang, pollMs, prefs.enabled)
        const close = useCallback(() => setOpen(false), [])
        if (!prefs.enabled) return null
        const model = data?.model ?? null
        const label = model?.name ?? model?.id ?? copy.chipFallback
        const primary = data?.balance?.status === 'ok' ? data.balance.primary : null
        const low = isLowBalance(data?.balance, data?.lowBalanceThreshold ?? 10)
        const total = data?.usage?.total
        const balanceText = primary !== null ? formatAmount(primary, copy) : null
        const totalText = total !== undefined
          ? formatTokens(total)
          : error !== null && loading !== true
            ? copy.unavailableShort
            : copy.loadingShort
        const chipText = [
          label,
          totalText,
          balanceText,
        ].filter(Boolean).join(' · ')
        // A later refresh can fail while the old numbers stay on screen; say so
        // instead of letting stale figures pass for current ones.
        const stale = error !== null && data !== null
        return h(React.Fragment, null,
          h('button', {
            type: 'button',
            style: S.chip(low),
            title: `${copy.chipTitle}\n${copy.dialogHint}`,
            'aria-label': `${copy.chipOpen} · ${chipText}${stale ? ` · ${copy.stale}` : ''}`,
            'aria-haspopup': 'dialog',
            'aria-expanded': open,
            onClick: () => setOpen(true),
          },
            h(GaugeIcon),
            h('span', { style: S.chipName }, label),
            h('span', { style: S.chipDot }, '·'),
            h('span', null, totalText),
            balanceText !== null
              ? h(React.Fragment, null,
                h('span', { style: S.chipDot }, '·'),
                h('span', { style: S.chipBalance(low) }, balanceText),
              )
              : null,
            error !== null
              ? h('span', { style: S.error, title: stale ? copy.stale : copy.loadFailed, 'aria-hidden': true }, '!')
              : null,
            h('span', { style: S.chipDot, 'aria-hidden': true }, '›'),
          ),
          open
            ? h(UsageDialog, {
              sessionId,
              data,
              error,
              loading,
              refresh,
              onClose: close,
              copy,
            })
            : null,
        )
      }

      // A price input keeps the raw text the user is typing: a controlled number
      // input would rewrite "2." to "2" and move the caret mid-decimal.
      function PriceInput({ value, label, onCommit }) {
        const asText = (next) => (next === undefined || next === null ? '' : String(next))
        const [draft, setDraft] = useState(() => asText(value))
        const focused = useRef(false)
        useEffect(() => {
          if (!focused.current) setDraft(asText(value))
        }, [value])
        return h('input', {
          type: 'number',
          min: '0',
          step: '0.01',
          'aria-label': label,
          style: S.priceInput,
          value: draft,
          onFocus: () => { focused.current = true },
          onChange: (event) => {
            setDraft(event.target.value)
            onCommit(event.target.value)
          },
          onBlur: () => {
            focused.current = false
            setDraft(asText(value))
          },
        })
      }

      // --------------------------------------------------------------- settings --
      function SettingsView({ appCtx }) {
        const lang = detectLang(appCtx)
        const copy = COPY[lang]
        const prefs = usePrefs()
        const prices = usePrices()
        const [providers, setProviders] = useState({ data: null, error: null, loading: true })
        const loadProviders = useCallback(async () => {
          setProviders(previous => ({ ...previous, loading: true }))
          try {
            const response = await fetch(`${ROUTE}/providers`, {
              headers: { accept: 'application/json' },
              cache: 'no-store',
            })
            if (!response.ok) throw new Error(`http-${response.status}`)
            const data = await response.json()
            setProviders({ data, error: null, loading: false })
          } catch (error) {
            // Keep the previous list on screen as a stale result instead of
            // blanking a page the user is reading.
            setProviders(previous => ({ data: previous.data, error, loading: false }))
          }
        }, [])
        useEffect(() => { void loadProviders() }, [loadProviders])
        const update = (patch) => writePrefs({ ...prefs, ...patch })
        const priceModels = []
        const seenModels = new Set()
        for (const provider of providers.data?.providers ?? []) {
          for (const model of provider.models ?? []) {
            if (seenModels.has(model.id)) continue
            seenModels.add(model.id)
            priceModels.push({ id: model.id, name: model.name || model.id, provider: provider.name || provider.id })
          }
        }
        for (const model of Object.keys(prices)) {
          if (seenModels.has(model)) continue
          seenModels.add(model)
          priceModels.push({ id: model, name: model, provider: copy.unknown })
        }
        const setPrice = (model, field, raw) => {
          const value = raw === '' ? undefined : Number(raw)
          const own = { ...(prices[model] ?? {}) }
          if (value === undefined || !Number.isFinite(value)) delete own[field]
          else own[field] = value
          const next = { ...prices }
          if (Object.keys(own).length === 0) delete next[model]
          else next[model] = own
          writePrices(next)
        }
        const resetPrice = (model) => {
          const next = { ...prices }
          delete next[model]
          writePrices(next)
        }
        return h('div', { style: S.section },
          h('h2', { style: { margin: 0, fontSize: '18px', fontWeight: 600 } }, copy.settingsTitle),
          h('p', { style: S.pageIntro }, copy.settingsIntro),
          h('div', { style: S.card },
            h('div', { style: { ...S.row, justifyContent: 'space-between' } },
              h('span', { style: S.value }, copy.showChip),
              h(Toggle, { checked: prefs.enabled, onChange: (value) => update({ enabled: value }), label: copy.showChip }),
            ),
            h('div', { style: { ...S.row, justifyContent: 'space-between' } },
              h('span', { style: S.value }, copy.autoRefresh),
              h(Toggle, { checked: prefs.autoRefresh, onChange: (value) => update({ autoRefresh: value }), label: copy.autoRefresh }),
            ),
            h('div', { style: { ...S.row, justifyContent: 'space-between' } },
              h('span', { style: S.value }, copy.interval),
              h('select', {
                style: S.select,
                'aria-label': copy.interval,
                value: String(prefs.refreshSec),
                disabled: !prefs.autoRefresh,
                onChange: (event) => update({ refreshSec: Number(event.target.value) }),
              }, REFRESH_CHOICES.map(seconds => h('option', { key: seconds, value: String(seconds) }, `${seconds} ${copy.seconds}`))),
            ),
            h('p', { style: S.note }, copy.settingsNote),
            h('p', { style: S.note }, copy.scopeNote),
          ),
          h('div', { style: S.card },
            h('div', { style: S.row },
              h('span', { style: { ...S.value, flex: 1 } }, copy.providers),
              h('button', { type: 'button', style: S.button(false), onClick: () => { void loadProviders() } }, providers.loading ? copy.refreshing : copy.refreshProviders),
            ),
            h('p', { style: S.note }, copy.providersHint),
            providers.error !== null
              ? h('p', { style: S.error }, `${copy.loadFailed}: ${errorText(providers.error, copy)}`)
              : null,
            Array.isArray(providers.data?.providers) && providers.data.providers.length > 0
              ? h('div', { style: S.list }, providers.data.providers.map(provider => h('div', { key: provider.id, style: S.listRow },
                h('div', { style: S.grow },
                  h('div', { style: S.providerName }, provider.name),
                  h('div', { style: S.providerId }, provider.id),
                ),
                h('span', { style: S.badge(provider.balance?.supported === true) },
                  `${copy.balanceSupported}: ${provider.balance?.supported === true ? copy.supported : copy.unsupported}`),
              )))
              : !providers.loading && providers.error === null
                ? h('p', { style: S.note }, copy.noData)
                : null,
          ),
          h('div', { style: S.card },
            h('div', { style: S.label }, copy.priceTitle),
            h('p', { style: S.note }, copy.priceHint),
            priceModels.length > 0
              ? h('div', { style: S.list }, priceModels.map(model => {
                const price = effectivePrice(model.id, prices)
                return h('div', { key: model.id, style: { ...S.listRow, flexDirection: 'column', alignItems: 'stretch', gap: '6px' } },
                  h('div', { style: S.row },
                    h('div', { style: S.grow },
                      h('div', { style: S.value }, model.name),
                      h('div', { style: S.providerId }, `${model.provider} · ${model.id}`),
                    ),
                    h('button', { type: 'button', style: S.button(false), onClick: () => resetPrice(model.id) }, copy.priceReset),
                  ),
                  h('div', { style: { display: 'grid', gridTemplateColumns: 'repeat(4, minmax(0, 1fr))', gap: '8px' } },
                    PRICE_FIELDS.map(field => h('label', { key: field, style: { display: 'flex', flexDirection: 'column', gap: '3px' } },
                      h('span', { style: { ...S.providerId, fontSize: '10px' } }, copy[`price${field[0].toUpperCase()}${field.slice(1)}`] ?? field),
                      h(PriceInput, {
                        value: price?.[field],
                        label: `${model.name} · ${copy.priceTitle} · ${field}`,
                        onCommit: (raw) => setPrice(model.id, field, raw),
                      }),
                    )),
                  ),
                )
              }))
              : h('p', { style: S.note }, copy.noData),
          ),
          h('div', { style: S.card },
            h('div', { style: S.label }, copy.configExample),
            h('pre', { style: S.pre }, `- id: dsh-model-usage
  config:
    balanceSources:
      my-relay:
        kind: http-json
        url: https://relay.example.com/v1/balance
        credentialRef: MY_RELAY_KEY
        auth: bearer
        totalPath: data.balance
        currency: CNY`),
            h('p', { style: S.note }, copy.hintCustom),
          ),
          providers.data?.version
            ? h('p', { style: S.note }, `${copy.version} ${providers.data.version}`)
            : null,
        )
      }

      // ------------------------------------------------------------------ apply --
      return {
        inject: ['slots'],
        apply(ctx) {
          const Chip = (props) => h(ChipView, { ...props, appCtx: ctx })
          const Settings = () => h(SettingsView, { appCtx: ctx })
          try {
            ctx.slots.inject('conversation.composer.dock', () => ctx.slots.register({
              name: 'conversation.composer.dock',
              id: 'model-usage-chip',
              order: CHIP_ORDER,
              inject: (sessionId) => ({ sessionId }),
            }, Chip))
          } catch (error) {
            console.warn('[dsh-model-usage] usage chip slot failed to register:', error)
          }
          try {
            ctx.slots.inject('settings.section', () => ctx.slots.register({
              name: 'settings.section',
              id: SECTION_ID,
              order: 14,
              label: () => COPY[detectLang(ctx)].nav,
            }, Settings))
          } catch (error) {
            console.warn('[dsh-model-usage] settings section failed to register:', error)
          }
        },
      }
    },
  })
})()
