import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BalanceShapeError,
  balanceSourceFor,
  isLoopbackHostname,
  normalizeAccountWallets,
  normalizeDeepSeekApiKeyBalance,
  normalizeHttpBalance,
  normalizeWorkBuddyCredits,
  pickPath,
  validateHttpBalanceSpec,
} from '../lib/balance.js'

test('account wallets become a total plus recharge and bonus rows', () => {
  const result = normalizeAccountWallets(
    [{ currency: 'CNY', balance: '10.50' }],
    [{ currency: 'CNY', balance: '5.25' }],
  )
  assert.deepEqual(result.primary, { kind: 'total', currency: 'CNY', amount: '15.75' })
  assert.deepEqual(result.rows, [
    { kind: 'total', currency: 'CNY', amount: '15.75' },
    { kind: 'recharge', currency: 'CNY', amount: '10.50' },
    { kind: 'bonus', currency: 'CNY', amount: '5.25' },
  ])
})

test('account wallets reject an empty or malformed answer', () => {
  assert.throws(() => normalizeAccountWallets([], []), BalanceShapeError)
  assert.throws(() => normalizeAccountWallets([{ currency: 'CNY', balance: 'NaN' }], []), BalanceShapeError)
})

test('DeepSeek API-key balance keeps total, top-up and granted amounts', () => {
  const result = normalizeDeepSeekApiKeyBalance({
    is_available: true,
    balance_infos: [{ currency: 'CNY', total_balance: '42.10', topped_up_balance: '40.00', granted_balance: '2.10' }],
  })
  assert.equal(result.primary.amount, '42.10')
  assert.deepEqual(result.rows.map(row => row.kind), ['total', 'recharge', 'granted'])
  assert.throws(() => normalizeDeepSeekApiKeyBalance({}), BalanceShapeError)
})

test('WorkBuddy credits expose total, expiring amount and the selected account', () => {
  const result = normalizeWorkBuddyCredits({
    credits: { total: 1072, expiringSoon: 12, nearestExpiryMs: 1_800_000_000_000 },
    accounts: [{ accountName: 'local', selected: true }, { accountName: 'other', selected: false }],
  })
  assert.deepEqual(result.rows, [{ kind: 'credits', currency: 'CREDITS', amount: '1072' }])
  assert.equal(result.primary.amount, '1072')
  assert.equal(result.meta.expiringSoon, '12')
  assert.equal(result.meta.accountName, 'local')
  assert.throws(() => normalizeWorkBuddyCredits({ credits: {} }), BalanceShapeError)
})

test('pickPath reads own properties and array indexes only', () => {
  const value = { data: { wallets: [{ total: '7.00' }] } }
  assert.equal(pickPath(value, 'data.wallets.0.total'), '7.00')
  assert.equal(pickPath(value, 'data.missing'), undefined)
  assert.equal(pickPath(value, 'toString'), undefined)
})

test('custom http balance uses the configured path and currency', () => {
  const result = normalizeHttpBalance({ data: { balance: 12.5 } }, { totalPath: 'data.balance', currency: 'USD' })
  assert.deepEqual(result.primary, { kind: 'total', currency: 'USD', amount: '12.5' })
  assert.throws(() => normalizeHttpBalance({}, { totalPath: 'data.balance' }), BalanceShapeError)
})

test('http balance source validation rejects unsafe destinations', () => {
  assert.equal(validateHttpBalanceSpec({
    url: 'https://relay.example.com/v1/balance',
    totalPath: 'data.balance',
    credentialRef: 'MY_KEY',
    auth: 'bearer',
  }), null)
  assert.equal(validateHttpBalanceSpec({ url: 'http://127.0.0.1:3000/balance', totalPath: 'total' }), null)
  assert.equal(validateHttpBalanceSpec({ url: 'http://example.com/balance', totalPath: 'total' }), 'config-invalid')
  assert.equal(validateHttpBalanceSpec({ url: 'https://user:pass@example.com/', totalPath: 'total' }), 'config-invalid')
  assert.equal(validateHttpBalanceSpec({ url: 'https://example.com/', totalPath: 'total', auth: 'bearer' }), 'config-invalid')
  assert.equal(isLoopbackHostname('localhost'), true)
  assert.equal(isLoopbackHostname('127.0.0.1'), true)
  assert.equal(isLoopbackHostname('10.0.0.1'), false)
})

test('provider source mapping covers defaults and overrides', () => {
  assert.equal(balanceSourceFor('deepseek-account', {}).kind, 'deepseek-account')
  assert.equal(balanceSourceFor('deepseek-official', {}).kind, 'deepseek-api-key')
  assert.deepEqual(balanceSourceFor('workbuddy-global', {}), { kind: 'workbuddy', region: 'global' })
  assert.equal(balanceSourceFor('my-relay', {}).kind, 'none')
  assert.equal(balanceSourceFor('my-relay', {
    'my-relay': { kind: 'http-json', url: 'https://relay.example.com/balance', totalPath: 'total' },
  }).kind, 'http-json')
  assert.equal(balanceSourceFor('my-relay', { 'my-relay': null }).kind, 'none')
  assert.equal(balanceSourceFor('my-relay', { 'my-relay': { kind: 'nope' } }).kind, 'invalid')
})
