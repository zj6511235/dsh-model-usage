# dsh-model-usage — 实现细节

## 目标与非目标

**目标**：在不发起模型请求的前提下，回答「当前模型是谁、这次会话用了多少 token、哪个推理挡位、这个供应商还剩多少余额、这些会话大约烧了多少钱」。

**非目标**：不做精确账单、不代理供应商请求、不保存凭据。费用是按用户可编辑单价换算的估算值。

## 组成

```
dsh-model-usage/
  index.js          Host 半：路由、日志折叠、余额解析、缓存
  lib/usage.js      纯函数：Session 日志 → token 用量 + 分模型拆分
  lib/overview.js   纯函数：多个 Session 日志 → API 用量监控总览
  lib/balance.js    纯函数：供应商余额响应 → 统一行模型
  client.js         浏览器半：输入框胶囊、详情弹窗、设置页
  cordis.patch.yml  DSH bundle 补丁
  locale/*.json     插件页标题、描述、详情文档路径
  docs/DETAIL*.md   插件详情页：只有一行功能图，中英各一份
  docs/preview.svg  详情页功能图（无文字，明暗主题通用）
  docs/ARCHITECTURE.md  本文：实现与路由契约
  icon.svg          插件图标
```

Host 半 `inject = ['webServer', 'connection', 'sessionQuery']`：分别提供路由、浏览器信任栅栏、受支持的会话读取。`deepseekAccount`、`credentials`、`llm` 通过 `ctx.get` 懒获取，缺失时降级而不是阻止挂载。

## Host 路由契约

前缀：`/dsh-model-usage/v1`。所有响应 `cache-control: no-store`。

### `GET /summary?sessionId=<id>&lang=zh|en&refresh=1`

```json
{
  "version": "0.3.0",
  "sessionId": "…",
  "generatedAt": 1760000000000,
  "model": {
    "provider": "deepseek-official",
    "providerName": "DeepSeek",
    "id": "deepseek-flash",
    "name": "DeepSeek-V4.1-Flash",
    "reasoningEffort": "high"
  },
  "usage": {
    "input": 1200,
    "output": 3400,
    "cacheRead": 8000,
    "cacheWrite": 0,
    "total": 12600,
    "calls": 4
  },
  "cacheHitRate": 0.8696,
  "requests": 5,
  "byModel": [
    {
      "provider": "deepseek-official",
      "providerName": "DeepSeek",
      "model": "deepseek-flash",
      "modelName": "DeepSeek-V4.1-Flash",
      "reasoningEffort": "high",
      "input": 1200,
      "output": 3400,
      "cacheRead": 8000,
      "cacheWrite": 0,
      "total": 12600,
      "calls": 4,
      "cacheHitRate": 0.8696
    }
  ],
  "balance": {
    "status": "ok",
    "source": "deepseek-api-key",
    "rows": [
      { "kind": "total", "currency": "CNY", "amount": "42.10" },
      { "kind": "recharge", "currency": "CNY", "amount": "40.00" },
      { "kind": "granted", "currency": "CNY", "amount": "2.10" }
    ],
    "primary": { "kind": "total", "currency": "CNY", "amount": "42.10" },
    "updatedAt": 1760000000000,
    "reason": null,
    "links": { "topUpUrl": "…", "usageUrl": "…" },
    "meta": null
  },
  "lowBalanceThreshold": 10
}
```

`balance.status`：

- `ok`：`rows` 非空，`primary` 为首选总额。
- `unavailable`：这个环境没有可用的余额来源；`reason` 是稳定代码。
- `error`：查询执行了但失败；`reason` 是稳定代码。

浏览器只根据 `reason` 代码查本地化文案，不依赖 Host 返回自然语言。

### `GET /providers`

返回 DSH 当前注册的全部 provider、模型列表与余额接入状态。用于设置页证明「自定义接入的模型也被检测到」、并给单价编辑器提供模型清单；不触发余额请求。

```json
{
  "version": "0.3.0",
  "providers": [
    {
      "id": "deepseek-official",
      "name": "DeepSeek",
      "models": [{ "id": "deepseek-flash", "name": "DeepSeek-V4.1-Flash" }],
      "balance": { "supported": true, "source": "deepseek-api-key", "region": null, "reason": null }
    }
  ]
}
```

### `GET /session-list?current=<id>&limit=1..80`

会话选择器的候选列表。**只读 header，不读任何日志**：`listSessions()` 一次列出全部会话，按当前会话的 `cwd` 过滤到同一工作区，再按创建时间倒序取前 `limit` 个。

```json
{
  "version": "0.3.0",
  "generatedAt": 1760000000000,
  "workspace": "C:\\Users\\me\\project",
  "currentId": "…",
  "sessions": [
    { "id": "…", "title": "模型API消耗查看插件开发", "createdAt": 1760000000000, "origin": null, "current": true }
  ],
  "total": 12,
  "truncated": false
}
```

- `workspace` 来自当前会话 header 的 `cwd`；没有 `current` 或该会话没有 `cwd` 时返回 `null`，此时列表覆盖全部工作区（不再做跨工作区过滤）。
- fork 继承的会话（`header.isSeeded === true`）不进入候选：它的用量会把父会话的请求再计一次。
- 标题来自 `readTitleSnapshots` 批量折叠，失败只是没有标题，不影响列表。
- 这个路由不折叠用量：打开选择器不会产生任何日志读取。

### `GET /sessions?ids=<id,id,…>&refresh=1`

只读取 `ids` 明确列出的会话，最多 24 个。**没有 `ids` 就一个日志都不读**，直接返回 `reason: "no-selection"`。

```json
{
  "version": "0.3.0",
  "generatedAt": 1760000000000,
  "sessions": [
    {
      "id": "…",
      "title": "模型API消耗查看插件开发",
      "createdAt": 1760000000000,
      "updatedAt": 1760000000000,
      "origin": null,
      "provider": "deepseek-official",
      "providerName": "DeepSeek",
      "model": "deepseek-flash",
      "modelName": "DeepSeek-V4.1-Flash",
      "reasoningEffort": "low",
      "usage": { "input": 1, "output": 2, "cacheRead": 3, "cacheWrite": 0, "total": 6, "calls": 1 },
      "cacheHitRate": 0.75,
      "byModel": [{ "provider": "deepseek-official", "model": "deepseek-flash", "reasoningEffort": "low", "total": 6, "calls": 1 }]
    }
  ],
  "totals": { "input": 1, "output": 2, "cacheRead": 3, "cacheWrite": 0, "total": 6, "calls": 1 },
  "totalsCacheHitRate": 0.75,
  "requested": 1,
  "skipped": 0,
  "partial": false
}
```

- 默认（浏览器打开面板时）`ids` 只有当前会话；其它会话由用户在「选择会话」里勾选后才加入。
- `listSessions()` 仍会调用一次（header-only），用于补 `createdAt`、`origin`，并剔除 `isSeeded` 的 fork；被剔除的数量记在 `skipped`。
- 读取并发上限 6，单会话 5 秒超时，整页预算 12 秒；超出预算或失败的会话计入 `partial`，其余照常返回。
- `partial: true` 时合计不完整，界面会提示；部分结果不写入缓存，下一次打开会重试。
- 缓存键是排序后的 id 列表，不同选择互不影响；60 秒缓存只存完整结果，`refresh=1` 绕过。
- `ids` 里非法的片段会被丢弃；整个参数没有留下任何合法 id 时返回 400。

### `GET /api-usage?refresh=1`

「API 监控」页签的数据源。**显式选择加入**：打开该页签时才读取本机会话日志。官方 API 没有按用户/设备查询用量的接口，所以这里只聚合本机 DSH 会话日志，界面明确标注「仅本机」。

流程：`listSessions()` 取 header（只元数据）→ 过滤 `isSeeded` fork、按创建时间倒序取前 `OVERVIEW_MAX_SESSIONS=200` 个 → 并发上限 6、单会话 5 秒超时、整页预算 20 秒读日志 → `lib/overview.js` 折叠成逐条记录与按 provider / model / day / workspace / session 的聚合。最多保留 5000 条明细，但聚合覆盖全部记录。

```json
{
  "version": "0.3.0",
  "generatedAt": 1760000000000,
  "device": "my-pc",
  "partial": false,
  "inspected": 12,
  "scope": { "records": 40, "providers": 2, "models": 3, "sessions": 12, "workspaces": 4, "days": 7, "firstTime": 1760000000000, "lastTime": 1760086400000 },
  "totals": { "input": 1, "output": 2, "cacheRead": 3, "cacheWrite": 0, "calls": 40, "total": 6, "sessions": 12, "workspaces": 4 },
  "byModel": [{ "provider": "deepseek-official", "model": "deepseek-chat", "modelName": "DeepSeek-V4.1-Flash", "providerName": "DeepSeek", "total": 6, "calls": 40, "sessions": 12, "workspaces": 4 }],
  "byProvider": [],
  "byDay": [],
  "byWorkspace": [],
  "bySession": [{ "sessionId": "…", "title": "…", "cwd": "…", "time": 1760000000000, "total": 6, "calls": 40, "sessions": 1, "workspaces": 1 }],
  "records": [{ "sessionId": "…", "cwd": "…", "time": 1760000000000, "provider": "…", "model": "…", "input": 1, "output": 2, "total": 6, "calls": 1 }],
  "lowBalanceThreshold": 10
}
```

- `partial: true` 表示部分日志超时，聚合可能不完整，界面提示刷新；部分结果不写缓存。
- 完整结果缓存 60 秒，`refresh=1` 绕过。
- fork 继承的日志被排除，避免把父会话的请求重复计费。
- `device` 取自 `node:os.hostname()`，只作为「本机设备」标签，不含任何凭据。

### 方法、信任与长度

- 先调用 `connection.requestRejection(req)`；不可用时 fail-closed 403。
- 仅 GET/HEAD；其它方法 405 且不读请求体。
- 查询参数只有固定字段，`sessionId` 限定 `[A-Za-z0-9._:-]{1,160}`。
- 不接收请求体；响应体由 Host 生成。
- 异常只记录 `error.code` / `error.name`，不记录消息、响应体或凭据。

## 用量折叠

`lib/usage.js` 是纯函数，输入事件数组，输出：

1. `request/header`：记录该请求实际使用的 `{provider, model, reasoningEffort}`。
2. `model/selection`：记录用户最新选择，可能尚未被请求使用。
3. `assistant/message`：读取 `data.usage`。四个计数字段按契约互斥：
   - `inputTokens`：未缓存输入
   - `outputTokens`：输出
   - `cacheReadTokens` / `cacheWriteTokens`：缓存读取/写入
   - `totalTokens`：供应商给出的总额；存在且合法时用作总额，否则用四项之和

`requests` 取实际带 `usage` 的 `assistant/message` 条数，与 `usage.calls` 一致；日志被压缩或恢复后，`request/header` 可能不完整，因此不再用它计数。

归属使用**请求头**（真正跑过的模型），标题使用**最新选择**（切换后立即显示新模型）。分模型桶的键是 `provider + model + reasoningEffort`，因此同一模型的 low/high 挡位各占一行，不会混在一起。切换后新模型显示 0、旧模型保留已产生的用量，二者都出现在分模型列表中。

缓存命中率 = `cacheRead / (input + cacheRead + cacheWrite)`；无输入时返回 null，界面显示 `—`。

## API 监控总览

`lib/overview.js` 是纯函数，输入多个 `{id, cwd, events}` 会话条目：

1. `foldUsageRecords`：逐条遍历事件，遇到 `request/header` 记下真正跑过的模型，遇到带 `usage` 的 `assistant/message` 产生一条记录（sessionId、cwd、时间、provider/model/effort、四个 token 计数、total、calls）。只有选择的 `model/selection` 而没有实际请求不会产生记录。
2. `aggregateOverview`：按 provider、model(+effort)、本地日、工作区、会话分桶，每桶累计 token/calls 并统计不同会话数与不同工作区数；`scope` 给出记录数、供应商/模型/会话/工作区/天数与时间范围。
3. `foldOverview` 把聚合与明细拼起来；明细最多返回 `maxRecords` 条，但聚合覆盖全部记录，避免「截断的明细误导合计」。

浏览器侧把每个模型桶按设置里的单价换算成估算花费：与现有费用逻辑一致，只有全部桶都有单价才用 `≈`，否则 `≥`；金额求和按模型桶而非「总 token × 单一单价」。

**边界**：官方 API 没有按用户/设备查询用量的接口，这个总览只代表本机，界面和文档都明确标注，不把它当作跨设备账单。

## 余额来源解析

`lib/balance.js#balanceSourceFor` 的顺序：

1. 用户 `balanceSources` 覆盖（`null`/`false`/`{kind:'none'}` 可关闭）。
2. `deepseek-account` → 账户服务。
3. `deepseek-official` / `deepseek` → 官方 API Key 余额。
4. `workbuddy` / `workbuddy-global` → 本机 WorkBuddy 状态路由。
5. 其它 → `none`。

### DeepSeek 账户

`ctx.deepseekAccount.getBalance(clientMetadata)` 返回 `ready` 时把 `value`（充值钱包）与 `bonusWallets`（赠送钱包）归一为：每币种一条 `total`，随后是 `recharge` / `bonus` 明细。`getState().links` 提供充值/用量页链接。

### DeepSeek API Key

`ctx.credentials.resolve(apiKeyEnv)` 取值，`GET {deepseekBaseUrl}/user/balance`，请求头 `Authorization: Bearer …`。401/403 → `credential-rejected`。密钥不缓存、不返回、不记录。

只读 Key（例如仅用于推理、不带余额权限）被拒绝时，Host 会继续读取同一账户的平台余额，返回 `source: "deepseek-account"`，并用 `meta.fallbackFrom = "deepseek-api-key"`、`meta.keyReason` 标明这是回退结果；界面会注明「显示的是同一 DeepSeek 账户的平台余额」。如果账户也未登录，则保留原来的 Key 错误。

### WorkBuddy

通过 `ctx.webServer.getOrigin()` 拼出本机 URL，`GET /plugins/dsh-connect-workbuddy/usage?region=cn|global`（该路由 `auth: anonymous` + loopback 校验）。只取 `credits.total`、`credits.expiringSoon`、`credits.nearestExpiryMs` 与选中账号名。404 → 未安装；403 → 路由拒绝；其它非 2xx → `http`。

### 自定义 `http-json`

配置验证在请求前完成：HTTPS（或 loopback HTTP）、不允许 URL 内凭据与 fragment、必须提供 `totalPath`、`auth` 与 `credentialRef` 必须匹配。金额取 `totalPath` 指向的数值或数字字符串。

## 费用估算

费用不来自供应商账单，也不是 Host 计算：它完全在浏览器里按用户可编辑的单价换算。

- 单价保存在 `localStorage` 的 `dsh-model-usage.pricing.v1`，按模型 id 记录，单位「元 / 百万 tokens」，字段为 `input`、`cacheRead`、`cacheWrite`、`output`。
- DeepSeek 线路带参考价 `{input: 2, cacheRead: 0.2, cacheWrite: 2, output: 3}`，可在设置页修改或恢复。
- 其它模型默认无单价：面板显示「未配置」，不会用 0 冒充免费。
- 单个 bucket 的费用 = `Σ(tokens / 1e6 × 单价)`。
- **会话费用按 bucket 汇总**，不是「会话总 token × 当前模型单价」：一个会话里切换过模型时，每个模型用自己的单价，最后相加；金额只在至少一个 bucket 有单价时显示，否则仍是「未配置」。
- 只有每个 bucket 都有单价时才用 `≈`；缺任意一个就用 `≥`（实际金额更高），避免用不完整的小计冒充全额。
- 全部会话合计 = 各会话费用之和。
- 界面统一用 `≈ ¥x.xx` 标注这是估算；小于 0.01 元显示 `<¥0.01`。

## 缓存

- Host 余额缓存按 provider 维度，默认 60 秒；成功结果按 `refreshMs`，失败结果最多 15 秒，避免失败风暴。
- 并发请求共享同一个 in-flight promise；`refresh=1` 绕过缓存。
- 模型显示名缓存 5 分钟；`listModels` 超过 1.5 秒未返回时回退到 model id，绝不阻塞用量数字。
- `/sessions` 缓存 60 秒，键是排序后的所选 id；打开面板只读当前会话，点「刷新」或 `refresh=1` 重读所选会话；`partial: true` 的结果不写缓存。
- 浏览器侧 `summary` 缓存 5 秒，多个挂载点共享。

## 浏览器半

- `conversation.composer.dock`（session scope）注册胶囊；`inject(sessionId)` 取得会话 id。
- `settings.section` 注册设置页；两者都用 `ctx.slots.inject` + `ctx.slots.register`，卸载即移除。
- 详情用 `ReactDOM.createPortal` 挂到 `document.body`，避免被 dock 的堆叠上下文裁剪；Esc 关闭、Tab 环回、关闭后归还焦点。
- 样式只使用 `--dsw-alias-*` 与 `--dsw-radius-*` token；不使用宿主 Client 包作为模块。
- 轮询在 `document.visibilityState !== 'visible'` 时跳过；定时器随组件卸载清理。
- 界面文案跟随 `ctx.locale` 快照（`zh` / `en`），没有 locale 服务时用 `navigator.language` 兜底；两套文案随 `client.js` 一起加载，运行期不再拉资源。
- 设置页单价输入保留用户正在输入的原文（`PriceInput` 内部草稿态），否则 `type=number` 的受控输入会把「2.」改写成「2」并把光标顶走；失焦后回填已提交的值。
- 「按模型拆分」只在 provider、model、推理挡位三者都匹配时标注「当前模型」，同一模型的高低挡位不会一起被标亮。
- 会话消耗只来自用户勾选的会话：打开面板时只读当前会话，其它会话要靠「选择会话」勾选才读；选择器本身只读 header，勾选前不产生任何日志读取。读不到部分日志时显示 `partial` 提示，而不是把缺失的会话当成 0；合计标签用「会话合计」而不是「全部」。
- 金额只有在**每个** bucket 都有单价时才用 `≈`；只要有一个 bucket 未配置单价就用 `≥`，并在悬停提示里说明「只统计已配置单价的模型」。按模型行仍各自显示自己的单价状态，避免用小计冒充全额。
- 读数在轮询失败但仍有上次结果时显示 `!` 标记，并把 `copy.stale` 写进 `aria-label`，避免过期数字被当成当前值；读数带 `aria-haspopup="dialog"` 和一个 `›` 视觉提示，读屏器听到的是「打开模型用量详情」。
- 读取失败的文案走 `errorText()` 映射（`HTTP n` / 超时 / 网络 / 未知），不再把 `AbortError`、`TypeError` 直接卖给用户；失败时不再同时渲染「还没有可统计的会话」这种空状态，provider 列表也保留上一次结果。
- 详情弹窗限制为 `calc(100vh - 48px)`，滚动发生在 body 而不是整个弹窗，关闭按钮始终留在视野内；设置页的刷新间隔下拉带 `aria-label`。

## 失败代码

| 代码 | 含义 |
|---|---|
| `signed-out` | DeepSeek 账户未登录 |
| `credential-missing` | 该线路没有配置凭据 |
| `credential-store-missing` | 凭据服务缺失 |
| `credential-rejected` | 供应商拒绝凭据 |
| `request-failed` | 账户服务返回 failed |
| `timeout` / `network` | 余额请求超时或网络失败 |
| `http` | 非 2xx |
| `invalid-response` | 响应无法解析或缺少金额 |
| `not-installed` | 对应服务/插件未安装 |
| `source-unavailable` / `source-blocked` | 本地余额路由缺失或拒绝 |
| `config-invalid` | 自定义来源配置不合法 |
| `no-source` / `disabled` | 未配置或已关闭 |
| `no-provider` | 会话尚未选择模型 |

## 测试

`test/usage.test.mjs`、`test/balance.test.mjs`、`test/overview.test.mjs`、`test/host.test.mjs`、`test/client.test.mjs` 使用 Node 内置 `node:test`，无第三方依赖：

- 用量折叠：多模型、缓存字段、缺失 usage、总量优先、推理挡位分桶。
- API 监控折叠：逐条记录归属、按 provider/model/工作区/天/会话聚合、明细上限不影响合计、空会话。
- 余额归一化：账户双钱包、API Key 余额、WorkBuddy 积分、自定义点路径、非法配置。
- Host 路由：mock context 走完整 `apply()`，覆盖 summary、providers、方法闸、sessionId 校验、余额缓存、错误映射，以及 `/sessions` 的“只读所选 id”、空选择不读日志、fork 跳过、缓存与 `partial` 不缓存，`/session-list` 的工作区过滤与 header-only 读取，还有 `/api-usage` 的本机聚合、fork 排除、缓存与 `refresh=1`。
- Client 模块：用桩 `__ModuleLoader__`、React 与 `slots` 载入 `client.js`，验证模块 id、两个插槽的注册参数、胶囊首屏文案、设置页文案、中英文案键集合一致，以及浏览器不再请求「读全部会话」。

真实渲染（布局、主题、滚动）、真实供应商余额与 WorkBuddy 路由属于安装后的人工验证项。运行方式：

```sh
node --check index.js && node --check client.js && node --check lib/overview.js
node test/usage.test.mjs
node test/balance.test.mjs
node test/overview.test.mjs
node test/host.test.mjs
node test/client.test.mjs
```

`npm test` 会以子进程方式跑完五个文件；在受限沙箱里 `node --test` 无法 spawn 子进程时，可直接运行上面的单文件命令。

`.github/workflows/validate.yml` 在 push 与 PR 上跑同一套检查（清单字段、`node --check`、四个测试文件），所以仓库首页的 CI 徽章与上面的本地命令等价。

## 兼容性

- 依赖 DSH 的 `webServer.register`、`connection.requestRejection`、`ctx.sessionQuery.observeSession`、`ctx.slots`。这些在 0.2.2-rc.5 已确认存在。
- `getBalance` / `credentials.resolve` / `llm.listProviders` 都是可选服务；缺失时对应余额显示不可用，胶囊仍可显示 token。
