# AGENTS.md — 给 AI 的上下文

本仓库是 `dsh-session-wall`：一个 DSH 客户端插件，把多个会话并排放在一屏里，每格都能直接对话。

## 文档分工（先看这里再动手）

| 文件 | 读者 | 写什么 |
| --- | --- | --- |
| `README.md` | 使用者 | 这个插件解决什么问题、怎么装、怎么用 |
| `AGENTS.md`（本文件） | 维护者（AI） | 技术概览、开发规范、维护约束、文档分工 |
| `CHANGELOG.md` | 使用者 | 版本变化 |
| `docs/README.md` | 维护者 | 按任务选择入口的路由表 + 各份文档分别写什么 |
| `docs/plugin/` | 维护者 | 插件怎么跑：架构与布局模型、DSH 侧实测事实与限制 |
| `docs/tasks/` | 维护者 | 任务台账，过程记录 |
| `tests/README.md` | 维护者 | 判据与变异测试怎么组织、怎么写、怎么跑 |

**写新内容前先判断它属于哪一格**，不要往本文件继续堆——它只放「维护者必须知道的公共约束」。
具体设计进 `docs/plugin/`，过程记录进 `docs/tasks/`。

## 起手必读（按序）

1. `docs/plugin/architecture.md` — 面板与格子怎么组织、布局与拖拽怎么判定
2. `docs/plugin/platform-notes.md` — 平台有哪些实测限制，**哪些看起来能用其实不能用**
3. `tests/README.md` — 怎么证明改对了

第 2 份尤其重要：本插件的多数曲折都来自平台行为与直觉相反（服务是只读代理、
右侧栏全局唯一、`selectPanel(null)` 会卸掉当前面板）。照直觉写必然返工。

## 任务台账（接到任务的第一件事）

任务先有文档再动手，不是做完再补。接到任何新增、修复、排查、设计、实现或续接任务后，
**在写第一行代码前**：先按 [`docs/README.md`](docs/README.md) 的路由表找到该读的文档，
再用 [`docs/tasks/INDEX.md`](docs/tasks/INDEX.md) 判断有没有相关任务——命中就续接原任务（不新建 ID），
没命中就新建任务文档、写下需求与技术设计再开工。

文档结构（需求描述 / 技术设计 / 实施计划）、实施计划按轮追加的规则、命名与索引维护，
全部只在 [`docs/tasks/README.md`](docs/tasks/README.md)，本文件不重复抄写。

文档是**上下文的落点**：会话里只记任务 ID 和索引行，设计与决策都进文档；换会话或上下文被压缩后
靠读文档恢复，不靠回忆。临时进度记在 todo 板，设计与证据必须进文档——板子会丢，文档不会。

## 硬规则

- **不改 DSH 内核**。插件只通过公开的插槽与服务接入；内核缺什么，写到
  `docs/plugin/platform-notes.md` 当作已知限制，不在插件里绕过去。
- **不碰共享服务的内部**：`ctx.get()` 拿到的是只读代理，改写它静默无效（见 `platform-notes.md` 第 1 节）。
  要影响平台行为，只用订阅与公开 API。
- **`renderSlot(key)` 必须来自声明了该 key 的同一个 factory**，否则拿不到。
- **`inject` 要声明所有实际用到的服务**。漏一个就是 `cannot get property "x" without inject`，
  而且插件会静默不激活——比报错更难查。
- **`lib/client.js` 是构建态的浏览器 bundle**：不用 TypeScript、不用打包，改完刷新页面即生效
  （桌面 profile 对本插件用 `link:`，源码目录就是加载源）。
- **`.temp/` 只放临时产物**，随时可删。判据与变异测试在 `tests/`，不要放回 `.temp/`。
- **未经用户允许不提交、不推送、不建分支**。改完只汇报。
- 发布包由 `package.json` 的 `files` 白名单决定，新增必须随包分发的文件要同步加进去。

## 平台契约（实测，别照直觉猜）

插槽作用域、服务可用性、主面板归属、交接链路，全是本机实测得来的事实。
**改任何插槽或服务调用前先读 [`docs/plugin/platform-notes.md`](docs/plugin/platform-notes.md)**；
发现新的平台事实也写回那份文档，不写进本文件。

## 版本与变更日志

`CHANGELOG.md` 是版本日志。用户确认可以提交时，在提交前为本次变更**一次写定**一个小版本记录，
与代码同批提交；不得写「待提交」，不得提交后补写或为补写另建提交。

- 每次提交合并成一个小版本；本地未提交修改不产生版本记录。
- 仓库还没有提交时，第一次提交产出唯一一条初始版本，不保留从未发布过的中间版本号。
- 版本标题只能写纯版本号（`## 0.1.0`），不得写预发、正式、分支或 SHA；
  `CHANGELOG.md` 最新版本与 `package.json` 的 `version` 同号。
- 版本号小步走：修一处上 `0.1.x`，不因为改得多就跳版。
- 按实际 diff 逐项覆盖本次每个独立、可感知的变化，不得只把提交标题改写成一条。
- 条目写用户视角：能完成什么操作、看见什么结果、避开什么问题；不写类名、函数、测试、构建细节。
- 多个独立变化拆成多条，同一功能不重复描述；标签只有［新增］［优化］［修复］，按此顺序排。
- 不写发布日期、验证结论、部署说明、风险、维护规则或实现过程——验证结论写 `docs/tasks/`。

## 发布

仓库用 `.gitattributes` 把文本文件固定成 LF。本机 `core.autocrlf=true` 会把检出的文件变成
CRLF，源码看着没变，但按行比对的地方会集体失配——变异脚本的锚点就因此静默变成 `SKIP`，
看着跑过其实没测。**不要删这个文件，也不要为了「看着干净」去改行尾。**

主渠道是 **npm**，不是 GitHub 源。原因：`github:` 源要求安装机直连 `github.com`（pnpm 要发
`HEAD` 请求），中国大陆通常超时；npm 包名走 npm 镜像源，秒级完成。同一份代码不必两条渠道都发。

### 用脚本发布，不要手工拼命令

```bash
# 先预演：跑全部校验、打印计划、什么都不改
node scripts/release.mjs --bump patch --note "修复 xxx"

# 确认无误后再发
node scripts/release.mjs --bump patch --note "修复 xxx" --yes
```

`--bump patch|minor|major` 或 `--version x.y.z`；`--note` 可重复，每条进 CHANGELOG 一行；
`--no-publish` 只提交和打 tag 不发布。

脚本按顺序做这些事，任一步失败就地停住并打印回退命令：

1. 前置校验——在 `master`、工作区干净、与 `origin/master` 同步、tag 未被占用、
   该版本不在 registry 上、npm token 与 GitHub 凭据就位
2. `npm test` + `npm run test:mutations` + `node --check`
3. 改 `package.json` 版本、在 `CHANGELOG.md` 顶部插入新节
4. 提交 → 打 tag → 推送（可回退，附命令）
5. `npm publish`（不可回退）
6. **带 token 查 registry，确认这个版本真的能装**——`npm publish` 的退出码和 202 响应都
   不能证明发布了；匿名查询走 CDN 缓存，可能几分钟都看不到新版本
7. 建 GitHub Release

第 6 步最多等 5 分钟。**等不到不会让脚本失败**：包已经发出去了，公开视图滞后是 CDN 的事，
把这种情况报成失败会让调用方以为要回滚。此时脚本照常建 Release，并在结尾多打一行
`NOT yet confirmed installable`——看到这行就代表要过一会儿再核对，不能对外说已上线。

等待时长可覆盖（便于验证超时分支本身）：

```bash
RELEASE_VERIFY_TIMEOUT_MS=600000 node scripts/release.mjs …
```

### 一条命令不行就别绕过去

- **不要跳过脚本直接 `npm publish`。** 那会绕过工作区干净、版本未被占用、测试通过这三道闸。
- 脚本报错时先读它的回退命令，不要手工「补一下」——半成品状态比失败更难收拾。
- 发布脚本只覆盖发布。日常改动照常 `git commit`，不必发版本。

### 版本号与 CHANGELOG

- 修一处 bug 上 `patch`，加功能上 `minor`；用户看不见的改动（脚本、测试、文档）**不必发版本**。
- CHANGELOG 条目写用户看到的变化，不写类名、函数、测试或构建细节。
- 同版本号不可重发，旧版本无法删除。

### 一次性配置（已就位，不必重做）

```bash
npm publish     # publishConfig 已把 registry 固定为 npmjs，不受全局 npmmirror 影响
```

- `publishConfig.registry` 写死在 `package.json`，所以不必每次传 `--registry`；本机全局 registry
  指向 `registry.npmmirror.com`，那是只读镜像，直接 `npm publish` 会失败。
- 认证来自 `~/.npmrc` 里按 `//registry.npmjs.org/:_authToken` 绑定的 token，不需要 `npm login`。
- `peerDependencies` 只放 `react`。**不要放 `@deepseek-ai/*` 的私有包**：`@deepseek-ai/cordis`
  在 npm 上是 restricted 包，`autoInstallPeers: true` 的用户会安装失败。
- GitHub Release 与 tag 仍然发，作为源码归档与变更说明。

### 发完之后

镜像源（`registry.npmmirror.com`）比官方源晚几分钟到几十分钟。刚发完就让用户在 DSH 里
点「更新」，可能装的还是旧版；需要立刻验新版时可指定官方源：

```bash
pnpm add dsh-session-wall@x.y.z --registry=https://registry.npmjs.org/
```

## 验证

- **新规则必须配变异反证**：只写判据不写变异，等于没证明判据在测它声称测的东西。
- 变异跑不红就删掉那条，并在注释里写明为什么测不到——留着的是假绿，比没有更糟。
- **判据绿不等于功能能用。** 判据跑在 happy-dom + 假 ctx 上，证明的是「代码按预期执行」，
  不是「界面上真的有效」。涉及真实 DOM、真实服务、真实事件的改动，**必须真机点一遍再看结果**，
  自己看到效果之前不说「已修好」。本项目在「点击标记已读」上正是靠假数据自证，
  连续 5 次宣称修好而实际无效。
- 变异会改 `lib/client.js`，结束时必须确认已还原；中途打断先查备份。
- **改中文文本文件用 `edit` / `apply_patch`，不要用 PowerShell 的 `Get-Content | Set-Content`**：
  Windows PowerShell 按 GBK 解码 UTF-8，写回就是不可逆乱码。非要用脚本就走 node（`fs` 默认 UTF-8）。

改完跑：

```bash
node --check lib/client.js
npm test
npm run test:mutations
```

三条都过才能说改完了。判据与变异的组织、happy-dom 的已知局限见 [`tests/README.md`](tests/README.md)。
