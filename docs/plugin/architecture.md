# 架构

浏览器半边全部在 `lib/client.js`（单文件），宿主半边 `lib/index.js` 是空实现，不提供服务与配置。

## 1. 三个插槽

| 插槽 | 类型 / 作用域 | 放什么 |
| --- | --- | --- |
| `main`（`key: session-wall`） | keyed，主面板 | 整个墙：工具栏 + 网格 |
| `session-wall.cell` | 本插件自有、`single`、`scope: session` | 一个格子的内容（平台对话正文） |
| `sidebar.panellist` | 侧栏入口 | 「会话墙」这一行，`order: 5` |

另有三个只在特定时刻画东西的登记：`conversation.session.header.actions`（上报当前会话 id，
本身渲染 `null`）、`conversation.header.leading`（交接后的「会话墙」返回按钮）、
`sessions / uiWorkspace / sidebarRight / layout` 四个服务注入。

**`renderSlot(key)` 必须来自声明了该 key 的同一个 factory**，否则拿不到。

侧栏顺序：`order` 升序（`ui-sidebar/lib/client.js:575`）。「插件」声明 `0` 且被三处硬编码
钉死在第一位（`:26`、`:471`、`:482`），所以本插件用 `5` 排在它之后、「自动化任务」`10` 之前。

## 2. 布局模型

存储只有一个键 `dsh-session-wall.v1`，值是 `{ columns: [[id, ...], ...] }`：外层是列，内层是列里从上到下的会话 id。
旧格式 `{ ids, columns: n }` 在读取时经 `reflow` 迁移。

上限 `MAX_CELLS = 9`、`MAX_COLUMNS = 6`。**布局纯手动**：没有列数步进、没有自动排布、不测宽度。

三个改动入口，互相不可替代：

| 动作 | 结果 |
| --- | --- |
| `⇥` 向右分裂 | 在目标列**右侧新开一列**，放新建会话 |
| `⇩` 向下分裂 | 插进目标格的**同一列**、紧挨其下，放新建会话 |
| 拖拽 | 按落点重排已有格子（见第 4 节） |

分裂新建的会话继承被分裂格的工作区。到 6 列上限后，新建动作落到最右一列再加一格，
不会变成点不动的按钮。

## 3. 每格是什么

一个格子 = 自带标题栏 + 平台渲染的对话正文（`conversation.content` factory，`variant: 'embedded'`）。

- 视图固定为 `chat`，格子**不画视图页签**：视图切换走会话自己的 `selectView`，
  只在主面板成立，格内画了也切不动（见 `platform-notes.md` 第 4 节）。
- 格子自绘标题栏而不复用官方页头：平台把整页外壳声明为单占用槽，第三方再声明会被拒绝。
- 每格 `React.memo`，`contain: layout paint`。

### 标题栏控件

从左到右：状态点、标题、拖拽把手（`sw-grip`，只有悬浮标题栏时才出现）、`⇥` 向右分裂、
`⇩` 向下分裂、`↗` 在主面板打开、`▤` 会话面板、`⋯` 会话菜单、`×` 移除。

`▤` 与 `⋯` 相邻，因为两者都开弹层（读 / 操作成对），离开类的 `↗`、`×` 跟它们分开。

### 会话面板（`▤`）

按需弹层，内容是**环境**（工作目录）、**子智能体**（每行：状态点、名字、耗时）与
**后台任务**，即平台会话面板的三栏。

**没有复用平台的面板本体**，因为它逐格拿不到：

- 面板是 `conversation.chat.aside` 的唯一占用者（`ui-chat/contract/slots.ts:447`
  声明为 `single`），第三方再登记只能顶掉它；
- 打开面板的状态在 `dsh-client-ui-session-panel` 的闭包里（`visibility.ts:37` 起），
  没有 `provide` 成服务，插件调不到；
- 开关只登记在 `conversation.session.header.utilities`，而格子渲染的
  `conversation.content` factory 的 children 里没有页头（`ui-conversation/apply.ts:344`），
  所以格子连开关都不会出现。

改为读同一批 store 自绘，数字与平台面板一致：

| 值 | 来源 |
| --- | --- |
| 工作目录 | `projectionsBySession[id].values.workingDirectory` → 行摘要 `projectionValues.workingDirectory` → `byId[id].cwd` → 所在工作区 `path` |
| 子智能体清单 | 同上的 `subagentCatalog` |
| 运行中 / 已完成 / 耗时 | 子会话行摘要 `projectionValues.subagentTiming`（`settledMs` + 未闭合 turn 的 `now - since`），完成标记取 `lastTurnCompleted` |
| 后台任务 | `ctx.jobs.state` 的 `rows[sessionId]`，经 `ctx.jobs.watchRows(sessionId)` 打开 |

前三档回退是必须的：已打开的会话有整套投影，只在墙里列出的会话只能拿到行摘要，两者取的值相同。
`state === 'idle'` 与「确实没有子智能体」分开显示——把没读过说成空列表是给错答案，不是少给答案。

排序：运行中在前，其余按最近活动倒序（与平台分栏一致）。外部任务（`mode: 'external'`）
不列——它们没有本地子会话。**行不可点**：打开子会话要么离开墙、要么占一格，
都不属于一个摘要浮层，画了就是假按钮。

**后台任务不在投影里**：它是 `ctx.jobs` 服务持有的名册，且只有被观察的会话才有名册
（`watchRows` 返回释放函数）。所以订阅跟着浮层开关走：打开时开流、关闭时释放——
九格全开着面板的墙不该挂九条 job 流。`ctx.jobs` 经 `ctx.get` 取而非声明 inject，
宿主没装 job controller 时墙照常激活，只是没有这一栏。

每行：状态点、命令、耗时，进行中的行在命令下方带生产者给的进度或结束原因。
点色沿用平台语义——`running` 进行中、`completed` 且退出码非 0 或 `killed`/`stopping`
为警告色（命令自己报失败 / 按请求结束）、`failed` 为错误色。排序同平台：进行中在前
（新开的在前），已结束按结束时间倒序。分组各显示五行，多出的写成「还有 N 个」而不是
静默截断——一个数能和平台对上，比多画五行更省地方。

浮层定位在格子内（`.sw-cell` 的 `contain: paint` 使它同时是包含块和裁剪边界），
所以它不会溢出到相邻格子。按 Esc 或按到别的格子关闭；在**本格正文里**按不算关闭——
那是在干活，不是在收起面板。

`⋯` 菜单把平台的会话操作就地搬进格子：重命名、置顶／取消置顶、分叉、复制 ID、归档。
它只列**平台真有的**动作——`uiWorkspace` 上的 `renameSession` / `pinSession` / `forkSession` /
`archiveSession`；第三方插件提供的「标为未读」之类不在其中，列了就是假动作。
重命名走自绘 `RenameDialog`（预填当前名、全选、回车提交、Esc 取消）；**不能用
`window.prompt`**，Electron 里它被禁用，点了没有任何反应。

菜单与工具栏菜单共用 `useDismissOnOutside`：关闭只发生在菜单之外，自身行上的按下不算，
否则行会在自己的 `click` 触发前被卸载，看起来像点不动。

### 归档联动

`WallPanel` 订阅 `archivedSessionIds`，把已归档的会话从 `columns` 里摘掉，空列一并去掉。
只摘被归档的那些；摘空了就退回空墙（即产品自己的空白对话页）。

### 两条拖拽通路

格子的重排与「从侧栏拖进来」共用同一套落点几何（`dropZoneAt` / `dropZoneRect`）和同一个
蓝框预览（`.sw-drop`），但事件来源不同：

| 通路 | 事件 | 入口 | 落点状态 |
| --- | --- | --- | --- |
| 格子重排 | pointer（`pointermove` / `pointerup`） | `drag.sessionId` | `dragLatest` 引用 |
| 侧栏拖入 | HTML5 DnD（`dragover` / `drop`） | `dataTransfer` 的 `text/plain` | `externalLatest` 引用 |

两者都靠一个 ref 而不是 state 决定松手时用哪个落点：state 只负责画预览，ref 是提交时的真相。
侧栏那条通路额外要求「离开墙就清 ref、`drop` 时再按坐标校验一次」，否则节流会让墙外松手沿用
墙内的落点。`drag.external` 标记让内部那条 effect 跳过这种拖拽（它没有源格子）。

落点的语义差异只有一处：内部 `over` 是互换两格；外部 `over` 是让外来会话占用那一格，
被顶掉的那个回到侧栏（数据不丢）。落到同一边时两者行为一致。

### 三个阶段

`CellBody` 按会话状态给平台三档 phase：

| phase | 条件 |
| --- | --- |
| `settling` | 空白 + `openState === 'loading'` + 摘要未知 |
| `hero` | 空白且已就绪（显示问候页与工作区选择） |
| `active` | 其余 |

`settling` 期间平台用 `visibility: hidden` 藏输入区。**切换工作区时那块空档来自这里**，
不是组件重建——新会话的数据还没到，任何实现都躲不过（详见 `platform-notes.md` 第 5 节）。

## 4. 拖拽几何

照搬 herdr（`src/layout.rs`）的判定，落到本仓库的「列 × 列内格」模型：

```
EDGE_SHARE = 4          // 距边 < 跨度 1/4 → 贴边
LEAST_SPLIT_WIDTH = 24  // 窄于此不提供左右切
LEAST_SPLIT_HEIGHT = 10 // 矮于此不提供上下切
```

`dropZoneAt(rect, point)` 量四条边到指针的距离，按**跨越的跨度取占比**，筛掉该方向切不动的，
取最近的一条；占比 < `1/EDGE_SHARE` 才算贴边，否则是 `over`（互换）。

`dropZoneRect(rect, zone)` 返回该落点要占的矩形，**预览框与实际落位共用它**，
所以看到什么就落到什么。

| 落点 | 结果 |
| --- | --- |
| `left` / `right` | 在目标列左/右侧开一列 |
| `top` / `bottom` | 插进目标所在列，紧挨其上/下 |
| `over` | 两格互换位置 |

拖拽判定用 `dragLatest`（pointermove 时写）作为松手时的真相，`setDrag` 只驱动预览绘制。

## 5. 交接

格内点文件链接、变更卡片、外部链接时，该会话在主面板打开，并把这次调用重放给平台右侧栏——
右侧栏是全局唯一一条、只服务主面板当前会话，格内拿不到（详见 `platform-notes.md` 第 2 节）。

`wallReturn` 记下被交接的会话 id，会话页头据此显示「会话墙」返回按钮。

## 6. 保持在前

切工作区时平台会 `selectPanel(null)` 把主面板切走。本插件订阅 `layout.panelInfo`，
在被切走时**同步**把它写回 `session-wall`：写回发生在 React 渲染之前，`activePanelId`
的净变化为零，`main` 插槽不换条目，墙与会话状态都保住。

- 只对「按下点在墙内」的导航生效（`pressedInsideWall`，由 document 捕获阶段的 pointerdown 记录）；从侧栏点会话不拦。**不要用时间窗判断来源**：点完格子再点侧栏是一气呵成的动作，远在 3 秒内，用时钟代理位置会把这次点击误判成墙内操作，结果墙上某格被换成用户只想打开的那个会话。
- 交接（`wallReturn`）放行一次，且读取即消费，下一次切工作区仍然拦住。
- 延迟恢复会让墙卸载重挂、所有格子重建——那是对的做法但错的手感，已改掉。

## 7. 性能约定

1. 按格订阅：每格只订阅自己那一行摘要，选择器只返回原始值。
2. 网格与工具栏解耦：格子 `React.memo`，工具栏状态变化不碰会话子树。
3. 弹窗隔离：候选只挂载前 `PICKER_LIMIT = 40` 行，过滤在 `useMemo` 里。
4. 每格 `contain: layout paint`。
5. 列容器 `key` 用位置，不用首格 id——否则一次重排整列重建。
