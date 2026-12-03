import assert from 'node:assert/strict'
import test from 'node:test'
import { apply, ROUTE_PREFIX } from '../index.js'

const event = (type, data) => ({ type, data })

const deepseekEvents = [
  event('model/selection', { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' }),
  event('request/header', { header: { config: { provider: 'deepseek-account', model: 'deepseek-flash', reasoningEffort: 'high' } } }),
  event('assistant/message', { usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200, totalTokens: 350 } }),
]

const apiKeyEvents = [
  event('model/selection', { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' }),
  event('request/header', { header: { config: { provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high' } } }),
  event('assistant/message', { usage: { inputTokens: 100, outputTokens: 50, cacheReadTokens: 200, totalTokens: 350 } }),
]

function callRoute(handler, { method = 'GET', url }) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('route did not answer')), 3_000)
    const res = {
      statusCode: 0,
      headers: {},
      writeHead(status, headers) {
        this.statusCode = status
        this.headers = headers
      },
      setHeader() {},
      end(body) {
        clearTimeout(timer)
        let parsed = null
        if (typeof body === 'string' && body.length > 0) {
          try { parsed = JSON.parse(body) } catch { parsed = body }
        }
        resolve({ status: this.statusCode, headers: this.headers, body: parsed })
      },
      destroy() {},
    }
    handler({ method, url, headers: {} }, res)
  })
}

function makeCtx({ events = deepseekEvents, balance = null } = {}) {
  const state = { balanceCalls: 0, credentialResolveCalls: 0, route: undefined }
  const ctx = {
    effect(fn) {
      const cleanup = fn()
      if (typeof cleanup === 'function') state.cleanup = cleanup
    },
    get(name) {
      return {
        webServer: ctx.webServer,
        connection: ctx.connection,
        sessionQuery: ctx.sessionQuery,
        llm: ctx.llm,
        deepseekAccount: ctx.deepseekAccount,
        credentials: ctx.credentials,
      }[name]
    },
    webServer: {
      getOrigin() { return 'http://127.0.0.1:63910' },
      register(route) {
        state.route = route
        return () => { state.route = undefined }
      },
    },
    connection: {
      requestRejection() { return undefined },
    },
    sessionQuery: {
      observeSession() {
        return Promise.resolve({
          events,
          header: { id: 'session-1' },
          [Symbol.dispose]() {},
        })
      },
      listSessions() {
        return Promise.resolve([
          { header: { id: 'session-1', createdAt: 1, isSeeded: false, cwd: 'C:/work/godot' }, live: true, persisted: true },
          { header: { id: 'session-2', createdAt: 3, isSeeded: false, cwd: 'C:/work/godot' }, live: false, persisted: true },
          { header: { id: 'session-fork', createdAt: 2, isSeeded: true, cwd: 'C:/work/godot' }, live: false, persisted: true },
          { header: { id: 'session-elsewhere', createdAt: 4, isSeeded: false, cwd: 'C:/work/other' }, live: false, persisted: true },
        ])
      },
      readSession(sessionId) {
        return Promise.resolve({ session: { id: sessionId }, events, inheritedEventCount: 0 })
      },
      readTitleSnapshots(sessionIds) {
        return Promise.resolve(sessionIds.map(sessionId => ({
          sessionId,
          status: 'fulfilled',
          value: { session: { id: sessionId }, title: { title: '测试会话', messageSeqs: [], source: 'provider', eventSeq: 1, updatedAt: 2 } },
        })))
      },
    },
    llm: {
      listProviders() {
        return [
          { id: 'deepseek-account', name: 'DeepSeek 账户' },
          { id: 'workbuddy', name: 'WorkBuddy' },
        ]
      },
      async listModels(provider) {
        if (provider === 'deepseek-account' || provider === 'deepseek-official') {
          return [{ id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash' }]
        }
        if (provider === 'workbuddy') return [{ id: 'hy4', name: 'Hy4' }]
        return []
      },
    },
    deepseekAccount: {
      getBalance() {
        state.balanceCalls += 1
        return balance ?? {
          status: 'ready',
          value: [{ currency: 'CNY', balance: '10.00' }],
          bonusWallets: [{ currency: 'CNY', balance: '5.00' }],
        }
      },
      getState() {
        return {
          status: 'credential-stored',
          links: {
            topUpUrl: 'https://platform.deepseek.com/top_up',
            usageUrl: 'https://platform.deepseek.com/usage',
          },
        }
      },
    },
    credentials: {
      async resolve() {
        state.credentialResolveCalls += 1
        return { value: 'test-key-value' }
      },
    },
  }
  return { ctx, state }
}

async function mount(options = {}) {
  const { ctx, state } = makeCtx(options)
  apply(ctx, { refreshMs: 60_000, lowBalanceThreshold: 10 })
  assert.ok(state.route, 'route registered')
  return { ctx, state, handler: state.route.handler }
}

test('summary folds usage, resolves the model name and the account balance', async () => {
  const { handler, state } = await mount()
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1&lang=zh` })
  assert.equal(result.status, 200)
  assert.equal(result.body.model.provider, 'deepseek-account')
  assert.equal(result.body.model.name, 'DeepSeek-V4.1-Flash')
  assert.equal(result.body.usage.total, 350)
  assert.equal(result.body.cacheHitRate, 200 / 300)
  assert.equal(result.body.byModel.length, 1)
  assert.equal(result.body.byModel[0].modelName, 'DeepSeek-V4.1-Flash')
  assert.equal(result.body.balance.status, 'ok')
  assert.equal(result.body.balance.primary.amount, '15.00')
  assert.equal(result.body.balance.rows.length, 3)
  assert.equal(result.body.balance.links.topUpUrl, 'https://platform.deepseek.com/top_up')
  assert.equal(state.balanceCalls, 1)
})

test('balance answers are cached per provider and refresh=1 bypasses the cache', async () => {
  const { handler, state } = await mount()
  await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
  await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
  assert.equal(state.balanceCalls, 1)
  await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1&refresh=1` })
  assert.equal(state.balanceCalls, 2)
})

test('summary rejects a missing or malformed session id', async () => {
  const { handler } = await mount()
  const missing = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary` })
  assert.equal(missing.status, 400)
  const malformed = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=../../etc` })
  assert.equal(malformed.status, 400)
})

test('providers lists every registered route with its balance support', async () => {
  const { handler } = await mount()
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/providers` })
  assert.equal(result.status, 200)
  assert.equal(result.body.providers.length, 2)
  assert.equal(result.body.providers[0].balance.source, 'deepseek-account')
  assert.equal(result.body.providers[0].balance.supported, true)
  assert.equal(result.body.providers[1].balance.source, 'workbuddy')
})

test('sessions reads exactly the requested ids and folds their totals', async () => {
  const { ctx, handler } = await mount()
  const reads = []
  ctx.sessionQuery.readSession = async (sessionId) => {
    reads.push(sessionId)
    return { events: deepseekEvents }
  }
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-1,session-2` })
  assert.equal(result.status, 200)
  assert.deepEqual(reads.sort(), ['session-1', 'session-2'])
  assert.equal(result.body.sessions.length, 2)
  assert.equal(result.body.sessions[0].title, '测试会话')
  assert.equal(result.body.sessions[0].usage.total, 350)
  assert.equal(result.body.sessions[0].byModel[0].reasoningEffort, 'high')
  assert.equal(result.body.totals.total, 700)
  assert.equal(result.body.requested, 2)
  assert.equal(result.body.skipped, 0)
  assert.equal(result.body.partial, false)
})

test('an empty selection reads no log at all', async () => {
  const { ctx, handler } = await mount()
  let reads = 0
  ctx.sessionQuery.readSession = async () => {
    reads += 1
    return { events: deepseekEvents }
  }
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions` })
  assert.equal(result.status, 200)
  assert.equal(reads, 0, 'the panel must not read every log to render an empty selection')
  assert.deepEqual(result.body.sessions, [])
  assert.equal(result.body.totals, null)
  assert.equal(result.body.reason, 'no-selection')
})

test('a fork-inherited session is skipped instead of double counting', async () => {
  const { ctx, handler } = await mount()
  const reads = []
  ctx.sessionQuery.readSession = async (sessionId) => {
    reads.push(sessionId)
    return { events: deepseekEvents }
  }
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-fork,session-1` })
  assert.deepEqual(reads, ['session-1'])
  assert.equal(result.body.sessions.length, 1)
  assert.equal(result.body.skipped, 1)
})

test('a malformed or overlong id list is refused', async () => {
  const { handler } = await mount()
  const bad = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=../etc` })
  assert.equal(bad.status, 400)
})

test('the session list is scoped to the current workspace and reads no log', async () => {
  const { ctx, handler } = await mount()
  let reads = 0
  ctx.sessionQuery.readSession = async () => {
    reads += 1
    return { events: deepseekEvents }
  }
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/session-list?current=session-1` })
  assert.equal(result.status, 200)
  assert.equal(reads, 0)
  assert.equal(result.body.workspace, 'C:/work/godot')
  assert.equal(result.body.currentId, 'session-1')
  // session-elsewhere belongs to another workspace and session-fork inherits a prefix.
  assert.deepEqual(result.body.sessions.map(session => session.id), ['session-2', 'session-1'])
  assert.equal(result.body.sessions[0].title, '测试会话')
  assert.equal(result.body.total, 2)
})

test('without a current session the list covers every workspace', async () => {
  const { handler } = await mount()
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/session-list` })
  assert.equal(result.body.workspace, null)
  assert.deepEqual(result.body.sessions.map(session => session.id), ['session-elsewhere', 'session-2', 'session-1'])
})

test('an unreadable session log yields a partial answer and is retried next time', async () => {
  const { ctx, handler } = await mount()
  let reads = 0
  ctx.sessionQuery.listSessions = () => Promise.resolve([
    { header: { id: 'session-ok', createdAt: 2, isSeeded: false, cwd: 'C:/work' } },
    { header: { id: 'session-broken', createdAt: 1, isSeeded: false, cwd: 'C:/work' } },
  ])
  ctx.sessionQuery.readSession = async (sessionId) => {
    reads += 1
    if (sessionId === 'session-broken') throw new Error('unreadable log')
    return { events: deepseekEvents }
  }
  const first = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-ok,session-broken` })
  assert.equal(first.status, 200)
  assert.equal(first.body.partial, true)
  assert.deepEqual(first.body.sessions.map(session => session.id), ['session-ok'])
  const firstReads = reads
  // A partial answer must not be cached for a minute, or the missing session
  // disappears from the panel until the cache expires.
  const second = await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-ok,session-broken` })
  assert.ok(reads > firstReads, 'a partial answer is read again')
  assert.equal(second.body.sessions.length, 1)
})

test('a complete session answer is cached for the same selection', async () => {
  const { ctx, handler } = await mount()
  let reads = 0
  ctx.sessionQuery.readSession = async () => {
    reads += 1
    return { events: deepseekEvents }
  }
  await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-1` })
  await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-1` })
  assert.equal(reads, 1)
  await callRoute(handler, { url: `${ROUTE_PREFIX}/sessions?ids=session-2` })
  assert.equal(reads, 2, 'a different selection is not served from the other cache entry')
})

test('the trust fence runs first and non-GET methods are refused', async () => {
  const { ctx, handler } = await mount()
  ctx.connection.requestRejection = () => 403
  const refused = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
  assert.equal(refused.status, 403)
  ctx.connection.requestRejection = () => undefined
  const post = await callRoute(handler, { method: 'POST', url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
  assert.equal(post.status, 405)
})

test('an unknown balance shape becomes an error result, not a crash', async () => {
  const { handler } = await mount({ balance: { status: 'ready', value: [], bonusWallets: [] } })
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
  assert.equal(result.status, 200)
  assert.equal(result.body.balance.status, 'error')
  assert.equal(result.body.balance.reason, 'invalid-response')
})

test('a WorkBuddy session reads the local read-only credit route', async () => {
  const events = [
    event('model/selection', { provider: 'workbuddy-global', model: 'hy4' }),
    event('request/header', { header: { config: { provider: 'workbuddy-global', model: 'hy4' } } }),
    event('assistant/message', { usage: { inputTokens: 10, outputTokens: 5 } }),
  ]
  const originalFetch = globalThis.fetch
  let requested
  globalThis.fetch = async (input) => {
    requested = String(input)
    return new Response(JSON.stringify({ credits: { total: 1072, expiringSoon: 12 } }), {
      status: 200,
      headers: { 'content-type': 'application/json' },
    })
  }
  try {
    const { handler } = await mount({ events })
    const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
    assert.equal(result.status, 200)
    assert.equal(result.body.model.provider, 'workbuddy-global')
    assert.equal(result.body.balance.status, 'ok')
    assert.equal(result.body.balance.primary.amount, '1072')
    assert.match(requested, /\/plugins\/dsh-connect-workbuddy\/usage\?region=global$/)
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a rejected API key falls back to the signed-in account balance', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('{"error":"invalid key"}', {
    status: 401,
    headers: { 'content-type': 'application/json' },
  })
  try {
    const { handler } = await mount({ events: apiKeyEvents })
    const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
    assert.equal(result.body.balance.status, 'ok')
    assert.equal(result.body.balance.source, 'deepseek-account')
    assert.equal(result.body.balance.primary.amount, '15.00')
    assert.equal(result.body.balance.meta.fallbackFrom, 'deepseek-api-key')
    assert.equal(result.body.balance.meta.keyReason, 'credential-rejected')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('a rejected API key with no signed-in account keeps the key error', async () => {
  const originalFetch = globalThis.fetch
  globalThis.fetch = async () => new Response('{"error":"invalid key"}', { status: 401 })
  try {
    const { ctx, handler } = await mount({ events: apiKeyEvents })
    ctx.deepseekAccount.getBalance = () => null
    const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
    assert.equal(result.body.balance.status, 'error')
    assert.equal(result.body.balance.source, 'deepseek-api-key')
    assert.equal(result.body.balance.reason, 'credential-rejected')
  } finally {
    globalThis.fetch = originalFetch
  }
})

test('api-usage folds all local sessions into one overview', async () => {
  const { ctx, handler } = await mount()
  // Two billed sessions plus a fork that must not double count.
  ctx.sessionQuery.listSessions = () => Promise.resolve([
    { header: { id: 'session-1', createdAt: 2, isSeeded: false, cwd: 'C:/work/a' } },
    { header: { id: 'session-2', createdAt: 1, isSeeded: false, cwd: 'C:/work/b' } },
    { header: { id: 'session-fork', createdAt: 3, isSeeded: true, cwd: 'C:/work/a' } },
  ])
  let forkRead = 0
  ctx.sessionQuery.readSession = async (sessionId) => {
    if (sessionId === 'session-fork') forkRead += 1
    return {
      events: [
        event('request/header', { header: { config: { provider: 'deepseek-account', model: 'deepseek-flash' } } }),
        event('assistant/message', { usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } }, 1_700_000_000_000),
      ],
    }
  }
  const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/api-usage` })
  assert.equal(result.status, 200)
  assert.equal(forkRead, 0, 'fork-inherited logs are excluded')
  assert.equal(result.body.scope.sessions, 2)
  assert.equal(result.body.scope.workspaces, 2)
  assert.equal(result.body.totals.total, 30)
  assert.equal(result.body.totals.calls, 2)
  assert.equal(result.body.byModel[0].modelName, 'DeepSeek-V4.1-Flash')
  assert.equal(result.body.records.length, 2)
  assert.equal(result.body.partial, false)
  assert.ok(typeof result.body.device === 'string' && result.body.device.length > 0)
})

test('api-usage refresh bypasses its cache', async () => {
  const { ctx, handler } = await mount()
  let reads = 0
  ctx.sessionQuery.listSessions = () => Promise.resolve([
    { header: { id: 'session-1', createdAt: 1, isSeeded: false, cwd: 'C:/work' } },
  ])
  ctx.sessionQuery.readSession = async () => {
    reads += 1
    return { events: deepseekEvents }
  }
  await callRoute(handler, { url: `${ROUTE_PREFIX}/api-usage` })
  await callRoute(handler, { url: `${ROUTE_PREFIX}/api-usage` })
  assert.equal(reads, 1)
  await callRoute(handler, { url: `${ROUTE_PREFIX}/api-usage?refresh=1` })
  assert.equal(reads, 2)
})

test('a DeepSeek API-key session sends the credential only in the request header', async () => {
  const originalFetch = globalThis.fetch
  let authorization
  globalThis.fetch = async (_input, init) => {
    authorization = init?.headers?.authorization
    return new Response(JSON.stringify({
      balance_infos: [{ currency: 'CNY', total_balance: '7.50', topped_up_balance: '7.50', granted_balance: '0.00' }],
    }), { status: 200, headers: { 'content-type': 'application/json' } })
  }
  try {
    const { handler } = await mount({ events: apiKeyEvents })
    const result = await callRoute(handler, { url: `${ROUTE_PREFIX}/summary?sessionId=session-1` })
    assert.equal(authorization, 'Bearer test-key-value')
    assert.equal(result.body.balance.status, 'ok')
    assert.equal(result.body.balance.primary.amount, '7.50')
    assert.equal(JSON.stringify(result.body).includes('test-key-value'), false)
  } finally {
    globalThis.fetch = originalFetch
  }
})
