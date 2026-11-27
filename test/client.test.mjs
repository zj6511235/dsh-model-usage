import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'

/**
 * The browser half is a single module registered into the page's module table.
 * Running it here with a stub loader and a stub React proves the module still
 * registers the same slots and renders the chip and the settings page without a
 * browser — the parts that would otherwise only fail after installation.
 */
const source = readFileSync(new URL('../client.js', import.meta.url), 'utf8')

function loadClient() {
  const modules = new Map()
  const previous = globalThis.__ModuleLoader__
  globalThis.__ModuleLoader__ = { load(definition) { modules.set(definition.id, definition) } }
  try {
    new Function(source)()
  } finally {
    if (previous === undefined) delete globalThis.__ModuleLoader__
    else globalThis.__ModuleLoader__ = previous
  }
  assert.equal(modules.size, 1, 'client.js registers exactly one module')
  return [...modules.values()][0]
}

const React = {
  createElement: (...args) => ({ args }),
  Fragment: Symbol('Fragment'),
  useState: (value) => [typeof value === 'function' ? value() : value, () => {}],
  useEffect: () => {},
  useRef: (value) => ({ current: value }),
  useCallback: (fn) => fn,
}
const ReactDOM = { createPortal: (node) => node }

/** Every element of one tag, expanding wrapper components like the renderer would. */
function elements(node, tag, out = []) {
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) elements(child, tag, out)
    return out
  }
  if (Array.isArray(node.args)) {
    const [type, props, ...children] = node.args
    if (typeof type === 'function') {
      elements(type(props ?? {}), tag, out)
      return out
    }
    if (type === tag) out.push(node)
    for (const child of children) elements(child, tag, out)
  }
  return out
}

function factory(definition) {  return definition.factory((id) => {
    if (id === 'react') return React
    if (id === 'react-dom') return ReactDOM
    throw new Error(`unexpected module: ${id}`)
  })
}

function makeApp() {
  const registered = []
  return {
    registered,
    app: {
      locale: { getSnapshot: () => ({ id: 'zh-CN' }) },
      slots: {
        inject(name, register) {
          assert.equal(typeof name, 'string')
          assert.equal(typeof register, 'function')
          register()
        },
        register(slot, component) {
          registered.push({ slot, component })
        },
      },
    },
  }
}

/** Every string leaf of the element tree produced with the stub `createElement`. */
function texts(node, out = []) {
  if (typeof node === 'string') {
    out.push(node)
    return out
  }
  if (node === null || node === undefined || typeof node !== 'object') return out
  if (Array.isArray(node)) {
    for (const child of node) texts(child, out)
    return out
  }
  if (Array.isArray(node.args)) {
    const [type, props, ...children] = node.args
    // The registered slot component wraps one view; expand it like the renderer would.
    if (typeof type === 'function') {
      texts(type(props ?? {}), out)
      return out
    }
    for (const child of children) texts(child, out)
  }
  return out
}

test('the client module registers the composer chip and the settings section', () => {
  const definition = loadClient()
  assert.equal(definition.id, 'dsh-model-usage')
  const client = factory(definition)
  assert.deepEqual(client.inject, ['slots'])
  const { app, registered } = makeApp()
  client.apply(app)
  assert.equal(registered.length, 2)
  assert.deepEqual(registered.map(entry => entry.slot.name), ['conversation.composer.dock', 'settings.section'])
  assert.deepEqual(registered.map(entry => entry.slot.id), ['model-usage-chip', 'model-usage'])
  assert.equal(registered[0].slot.inject('session-1').sessionId, 'session-1')
  assert.equal(registered[1].slot.label(), '模型用量')
})

test('the chip renders the model placeholder while the first read is in flight', () => {
  const definition = loadClient()
  const client = factory(definition)
  const { app, registered } = makeApp()
  client.apply(app)
  const Chip = registered[0].component
  const tree = Chip({ sessionId: 'session-1' })
  const output = texts(tree)
  assert.ok(output.includes('模型用量'), 'falls back to the readout name')
  assert.ok(output.includes('统计中…'), 'shows the loading label before data arrives')
  assert.ok(output.includes('›'), 'shows that the readout opens something')
  const button = elements(tree, 'button')[0]
  assert.equal(button.args[1]['aria-haspopup'], 'dialog')
  assert.match(button.args[1]['aria-label'], /^打开模型用量详情 · 模型用量 · 统计中…$/)
})

test('the settings page renders its title and switches', () => {
  const definition = loadClient()
  const client = factory(definition)
  const { app, registered } = makeApp()
  client.apply(app)
  const Settings = registered[1].component
  const output = texts(Settings({}))
  assert.ok(output.includes('模型用量'))
  assert.ok(output.includes('在输入框下方显示用量胶囊'))
  assert.ok(output.includes('这些开关仅保存在本机浏览器中。'))
  assert.ok(output.some(text => text.includes('默认只读当前会话')), 'the settings page states the read scope')
})

/** Every key path of a copy table, so the two languages can be compared. */
function copyKeys(block) {
  // The block opens with its own `zh:` / `en:` marker, which is not a copy key.
  return (block.match(/^\s+([A-Za-z][A-Za-z0-9]*):/gm) ?? [])
    .map(line => line.trim().replace(/:$/, ''))
    .slice(1)
}

test('both languages expose the same copy keys, including the session picker', () => {
  const definition = loadClient()
  const client = factory(definition)
  const { app, registered } = makeApp()
  client.apply(app)
  const Settings = registered[1].component
  const zh = texts(Settings({}))
  assert.equal(zh.includes('选择会话'), false, 'the picker copy belongs to the dialog, not the settings page')
  assert.ok(zh.some(text => text.includes('默认只读当前会话')), 'the settings page states the read scope')
  const zhStart = source.indexOf('      const COPY = {')
  const enStart = source.indexOf('        en: {')
  const end = source.indexOf('      // ----------------------------------------------------------------- prefs --')
  assert.ok(zhStart >= 0 && enStart > zhStart && end > enStart)
  const zhBlock = source.slice(zhStart, enStart)
  const enBlock = source.slice(enStart, end)
  const picker = ['selectSessions', 'selectAll', 'currentOnly', 'currentBadge', 'noSelection', 'pickerHint', 'scopeNote']
  for (const key of picker) {
    assert.ok(zhBlock.includes(`${key}:`), `zh copy has ${key}`)
    assert.ok(enBlock.includes(`${key}:`), `en copy has ${key}`)
  }
  assert.deepEqual([...new Set(copyKeys(zhBlock))].sort(), [...new Set(copyKeys(enBlock))].sort(), 'zh and en carry the same keys')
})

test('the browser never asks the Host to read every session log', () => {
  assert.equal(source.includes('/sessions?limit='), false)
  assert.ok(source.includes('/session-list?current='), 'the picker uses the header-only listing')
  assert.ok(source.includes("encodeURIComponent(ids.join(','))"), 'the spend request names its ids')
})
