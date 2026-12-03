# dsh-model-usage

[![validate](https://github.com/zj6511235/dsh-model-usage/actions/workflows/validate.yml/badge.svg)](https://github.com/zj6511235/dsh-model-usage/actions/workflows/validate.yml)

> 在 DSH 对话输入框下方常驻一枚读数：**当前模型 + 本会话 token 消耗 + 供应商余额**。切换模型自动跟随，点开可看分模型明细、推理挡位、按需勾选的会话消耗与费用估算。

这是一个 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）插件包。它只读本机会话日志与供应商的只读余额接口，不发起任何模型请求，也不读取或输出凭据内容。

## 为什么需要它

DSH 的单条回复能看到 token，但用户真正想知道的是：

- 我现在用的是哪个模型？这次会话一共烧了多少 token？
- 缓存命中了多少？输入、输出、缓存读取、缓存写入各占多少？
- 切换过模型之后，每个模型分别消耗了多少？
- 我的 DeepSeek 账户 / API Key / WorkBuddy 积分还剩多少？

`dsh-model-usage` 把这些放进一个不打扰输入的胶囊里，并提供一个可关闭的详情面板。

## 功能

- **输入框下方常驻读数**：`DeepSeek-V4.1-Flash · 12.4k · ¥42.10`，带一个 `›` 提示可以点开；低于阈值时读数变暖色。刷新失败但仍有上次结果时读数带 `!` 标记，提示这是上次的数据，而不是悄悄显示过期金额。
- **自动跟随模型切换**：读数取会话里最新的模型选择；切换后下一次刷新即显示新模型，旧模型的消耗仍保留在分模型列表里。
- **本会话 token 明细**：输入（未缓存）、输出、缓存读取、缓存写入、合计、请求数、缓存命中率，附带构成条。
- **分模型拆分**：同一会话里切换过的每个 provider/model 都有独立行，按总 token 排序；同一模型的不同推理挡位（low / medium / high）分开统计。
- **按需勾选的会话消耗**：详情面板默认只读**当前会话**。点「选择会话」会列出**当前工作区**的其它会话（只读 header，不读日志），可以单个勾选或一次全选，只有勾中的会话才会被读取并计入「会话合计」；不勾选就一个日志都不读。fork 继承的会话不会出现在列表里，避免重复计费。
- **费用估算**：按「每百万 token 单价」把 token 换算成金额；DeepSeek 线路自带参考价，可在设置中逐模型修改，其它模型未填单价时显示「未配置」，不会编造金额。会话里切换过模型时，各模型按自己的单价分别计算后相加；只要有模型没填单价，金额前会显示 `≥`（实际更高）而不是 `≈`。
- **余额**：
  - DeepSeek 账户：读取平台充值余额与赠送余额（通过 DSH 账户服务）。
  - DeepSeek API Key：调用官方 `GET /user/balance`，展示总额、充值、赠送。若该 Key 只有推理权限、余额接口返回 401/403，会自动改用同一账户的平台余额，并在面板中标注来源，而不是直接报错。
  - WorkBuddy 国内版 / 国际版：读取本机 WorkBuddy 插件的只读状态路由，展示剩余积分与 3 天内到期积分。
  - 任意自定义 provider：通过插件配置 `balanceSources` 指向一个只读 JSON 接口。
- **API 用量监控（详情弹窗新页签）**：点开胶囊后切到「API 监控」，会把**本机全部会话**的计费调用聚合成一张总览：
  - 使用范围：工作区数、会话数、供应商数、模型数、活跃天数、调用次数；
  - 累计 token 与按你设置单价换算的估算花费；
  - 按模型 / 工作区 / 会话拆分，以及逐条调用记录（时间、模型、来源、token、次数）；
  - 明确标注「仅本机」，不发起模型请求，不读取任何凭据。
- **设置页**：`设置 → 模型用量`，可开关胶囊、调整自动刷新间隔、查看 DSH 已注册的全部模型来源及其余额接入状态，并编辑每个模型的估算单价。
- **零依赖、零模型调用**：Host 半只使用 Node 内置能力与 DSH 既有服务。

## 安装

在 DSH 中打开 **插件 → 添加插件**，选择本目录，或安装发布包：

```text
dsh-model-usage
```

也可以先 `git clone https://github.com/zj6511235/dsh-model-usage`，再把「添加插件」指向克隆下来的目录。

安装后无需重启；新会话或刷新页面即可看到输入框下方的读数。设置页入口在 **设置 → 模型用量**。

插件以本地目录链接安装时，改完文件后：浏览器**刷新页面**即可载入新的 `client.js`；Host 半（`index.js`、`lib/`）需要**重启 DSH** 才会生效。

## 数据从哪来

| 数据 | 来源 | 性质 |
|---|---|---|
| 当前模型 | 会话日志中最后的 `model/selection` / `request/header` | 精确 |
| token 消耗 | `assistant/message` 事件里供应商上报的 `usage` | 供应商原始数字 |
| 请求数 | 带 `usage` 的 `assistant/message` 条数 | 精确（按实际计费调用计） |
| 余额 | 供应商只读接口 | 供应商实时返回 |
| 费用 | token × 设置中的单价 | **估算**，非供应商账单 |

**token 没有估算。** 插件不会用字符数猜 token；供应商没上报的用量就不计入。费用是按单价换算出的参考值，实际扣费以供应商账单为准。数字与控制台的差异可能来自：作用域（本机会话）、账户多端使用、供应商结算延迟，或单价与真实价格不一致。

## 余额来源

| Provider | 行为 |
|---|---|
| `deepseek-account` | DSH 账户服务读取充值钱包与赠送钱包 |
| `deepseek-official` / `deepseek` | 从凭据存储读取 `DEEPSEEK_API_KEY`，调用官方 `/user/balance` |
| `workbuddy` / `workbuddy-global` | 读取本机 WorkBuddy 插件的 `/plugins/dsh-connect-workbuddy/usage?region=...` 只读路由 |
| 其它 | 默认「未配置余额查询」，token 消耗照常统计 |

WorkBuddy 那条路由属于另一个插件，未安装时这里会明确显示「余额路由不可用」，不会伪造一个 0。

## 自定义余额接口

任何自建中转或第三方 provider，只要有一个返回 JSON 的只读余额接口，都可以在 `cordis.patch.yml` 的插件行里补充：

```yaml
- id: dsh-model-usage
  config:
    balanceSources:
      my-relay:
        kind: http-json
        url: https://relay.example.com/v1/balance
        credentialRef: MY_RELAY_KEY
        auth: bearer              # bearer | x-api-key | none
        totalPath: data.balance   # 点路径，支持数组下标
        currency: CNY
        timeoutMs: 8000
```

`credentialRef` 指向 DSH 凭据存储中的键名；密钥只在 Host 内存中用于请求头，不会返回浏览器、不会写日志。`http-json` 只接受 HTTPS；HTTP 仅允许 loopback 地址。

## 配置项

| 字段 | 默认值 | 含义 |
|---|---|---|
| `refreshMs` | `60000` | Host 侧余额缓存时长，15 秒 – 10 分钟 |
| `lowBalanceThreshold` | `10` | 低于该金额时读数显示暖色（仅 CNY/USD） |
| `apiKeyEnv` | `DEEPSEEK_API_KEY` | DeepSeek API Key 线路的凭据引用 |
| `deepseekBaseUrl` | `https://api.deepseek.com` | API Key 余额接口的源站 |
| `workbuddyBasePath` | `/plugins/dsh-connect-workbuddy/usage` | WorkBuddy 只读状态路由 |
| `balanceSources` | `{}` | provider → 自定义余额来源 |

浏览器侧偏好（是否显示胶囊、自动刷新、刷新间隔）只保存在本机 `localStorage`。

### 费用单价

单价同样保存在本机 `localStorage`，按模型 id 记录，单位是「元 / 百万 tokens」，包含 `input`、`cacheRead`、`cacheWrite`、`output` 四项：

- DeepSeek 模型带一组参考价（输入 2、缓存读 0.2、缓存写 2、输出 3），可在设置页直接改。
- 其它模型默认没有单价，显示「未配置」，不会用 0 冒充免费。
- 修改后立即重算，不需要刷新页面。

## 隐私与安全

- 不采集遥测，不向本插件作者或任何第三方上传数据。
- 读取范围由你决定：读数只读当前会话的日志；详情面板的「会话消耗」默认也只读当前会话，其它会话必须勾选后才读，选择器本身只读 header。读取都发生在本机，不产生模型调用，也不消耗 token。
- 余额请求只发往：DSH 账户服务配置的平台、`api.deepseek.com`、本机 WorkBuddy 路由，或用户自己配置的 URL。
- API Key / 账户令牌只在 Host 内存中出现，用于请求头；响应、异常、日志里都不包含它们。
- 浏览器只访问本插件的同源路由，路由先经过 `connection.requestRejection`，只允许 GET/HEAD。
- 插件不写任何文件。

## 已知限制

- **官方 API 看不到「谁在用」**：DeepSeek 官方 API 只提供账户余额（`GET /user/balance`），没有公开的「按用户 / 设备 / 密钥查询用量明细」接口。因此「同一个 API 有多少个人 / 多少台电脑在调用、各自的用量」**无法**从官方 API 获取。「API 监控」页签统计的只是**装了这个插件的本机** DSH 会话日志；其他人 / 其他电脑的调用除非也上报到同一个你能读取的地方，否则看不到。
- **单独会话不是全部**：读数只跟随当前打开的会话；详情面板里的「会话消耗」默认也只读当前会话，需要看别的会话时在「选择会话」里勾选——选择器只读 header，勾选之前不会读任何日志。
- **会话消耗按所选读取**：一次最多读 24 个勾选的会话，单个 5 秒超时、整页 12 秒预算；读到一半超时会标注「部分会话日志读取超时」，合计只包含已读到的会话，刷新即可重试。
- **会话费用按模型分别计价**：一个会话里切换过模型时，各模型桶用自己的单价相加；只给部分模型填了单价时，未填单价的桶不参与计算。
- **余额是供应商口径**：账户余额可能因签到、赠送、退款、其他设备消费而变化，插件只展示查询那一刻的值。
- **API Key 余额只覆盖官方源站**：中转站的余额接口请在 `balanceSources` 里配置。
- **WorkBuddy 余额依赖另一个插件**：对方路由改名或未安装时，这里会显示不可用。
- **费用是估算**：按你填写的单价换算，不是供应商账单；单价过时或填错会直接反映在金额上。
- **子代理会话**：和其它会话一样出现在「选择会话」列表里并标注「子代理」，不与父会话合并；不勾选就不会被读取。

## 开发与测试

```sh
node --check index.js
node --check client.js
node --test test/*.test.mjs
```

纯逻辑测试覆盖用量折叠、API 监控聚合、余额归一化、来源映射与 Host 路由；`test/client.test.mjs` 用桩 `__ModuleLoader__` 载入 `client.js`，验证两个插槽的注册与首屏文案，不需要浏览器。真实渲染与真实供应商余额属于安装后的人工验证项。若运行环境不允许 `node --test` 派生子进程，可直接运行 `node test/usage.test.mjs`、`node test/balance.test.mjs`、`node test/overview.test.mjs`、`node test/host.test.mjs`、`node test/client.test.mjs`。架构与路由契约见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)；插件详情页的配图在 [docs/preview.svg](docs/preview.svg)。

## License

MIT © 2026 zj6511235
