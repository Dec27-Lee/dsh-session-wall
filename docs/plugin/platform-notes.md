# DSH 侧实测事实

这里的每一条都是在本机 DSH 上验证过的**事实**，不是从平台文档推断的。改任何插槽、
服务调用或交接逻辑前先读这一页；发现新事实写回这里，不要写进 `AGENTS.md`。

行号对应本机 npm CLI 包 `node_modules/@deepseek-ai/dsh-client-*`，版本升级后需复核。

## 1. 服务是只读代理，不能改

`ctx.get(name)` 返回的**不是**原始服务实例，而是 `cordis-client-runner` 里的
`guardedService()`（`client.js:235`）——一个只定义了 `get` 的 `Proxy`：

```js
return new Proxy(service, { get(target, prop) { ... } })
```

**赋值会被静默丢弃**，不报错。所以「改写共享服务的方法」这条路线走不通，写了也等于没写。

另外产品内部用的是 `this.ctx.layout.xxx`，指向真实控制器，和你拿到的代理不是同一个对象。

## 2. 右侧栏是全局唯一一条

平台右侧栏只服务**主面板当前选中的会话**：它的 tab store 只为那个会话 adopt，
其它会话写入静默失效。会话墙是全局面板，此时平台侧栏没有会话，写操作直接抛
`sidebarRight: no session surface is mounted`。

结论：格子内不可能有可用的右侧栏，链接必须走**交接**（在主面板打开该会话，再重放调用）。

## 3. 主面板渲染由 `panelInfo.activePanelId` 决定

```js
// ui-layout/lib/client.js:119
renderSlot("main", {}, { entryKey: usePanelInfo((info) => info.activePanelId) ?? "conversation" })
```

`main` 是 keyed 槽：`activePanelId` 一变，就换成另一个 entry，**当前面板整个卸载**。
要保住墙（及其内部所有格子状态），只能在 `activePanelId` 被观察前把它写回。

`panelInfo` 是公开的 snapshot store（`layout.panelInfo`）；`set()` 会**同步**通知所有监听者，
早于 React 渲染——这是唯一能做到「净变化为零」的时机。

## 4. 视图切换只在主面板成立

会话页签走 `selectView` → `activateView` → `uiConversation.binding(sessionId).activate(view)`
（`ui-conversation/lib/client.js:19980` 一带）。

格子里另起一份 binding 只是本地 store，没有被真正渲染的地方读——画了页签也切不动。
所以格内固定 `chat`，切换交给 `↗` 到主面板。

## 5. 切工作区 = `openWorkspace` = 换主面板

```js
// ui-conversation/lib/client.js:19980
selectWorkspace: (workspaceId) => workspaceNavigation.openWorkspace(workspaceId, ...)

// ui-workspace/lib/client.js:1674
if (panel === "reveal") this.ctx.layout.selectPanel(null);
```

`openWorkspace` 会 `connectBlank` 新建（或复用该工作区的空白）会话，然后 `selectPanel(null)`
把它显示到主面板。墙在上面时这一下就是把墙顶掉。

`connectBlank` **会复用工作区里已有的空白会话**，所以同一个工作区连点两次「新建」拿到同一个 id。

**注意**：这件事在官方对话页里是对的（它就是要切到新会话），只在本插件里需要拦住。

### 切换后的空档是数据等待，不是重建

`settling` 由 `ui-conversation/lib/client.js:17609` 决定：

```js
const settling = sessionId !== undefined &&
  (shellPhase === 'blank' && openState === 'loading' && summaryBlank !== true
   || parentAvailabilityPending)
```

为真时输入区被 `visibility: hidden`。新会话数据没到之前，格子必然是空的。
格内正文已经保住了（同一组件实例），空档来自这里。

## 6. 页头插槽拿不到会话 id

| 插槽 | 作用域 | 有 `sessionId` |
| --- | --- | --- |
| `conversation.session.header.actions` | `session` | 有 |
| `conversation.header.leading` | `root` | **没有** |

「返回会话墙」按钮要待在标题左侧，那是 `leading`；但它拿不到 id。
所以用一个无渲染的上报组件（`conversation.session.header.actions`）把当前会话 id 写进
`headerSession`，`leading` 再据此决定显不显示。

## 7. 平台外壳是单占用槽

`main.conversation` 被声明为单占用，第三方插件再声明会被拒绝
（`slot "<key>" is already declared`），并连带让 conversation 整包加载失败。

这就是格子只能「自绘标题栏 + 平台对话正文」，不能原样嵌官方页头的原因。

## 8. 侧栏「插件」不可收起

`ui-sidebar/lib/client.js` 三处硬编码 `id === "plugins"`：

- `:26` `setPinned` 直接 return —— 不能被取消固定
- `:471` 主列表筛选时放行 —— 永远显示
- `:482` 从「更多」菜单里排除 —— 没有入口收它

排序是 `order` 升序（`:575`），没有任何排序 API，**插件顺序只能靠各自声明的 `order` 协商**。

## 9. 空墙自动建会话

墙为空时本插件会 `connectWorkspace` 建一个空白会话当门面，让它看起来就是产品的空白对话页。
写测试时要注意：挂载面板就会产生这个会话，预置布局要避开它的干扰。

## 10. 未读标志：读得到，清不掉

侧栏的绿点是「这一轮跑完了、你还没看」的提醒。它对应 `ui-session` 内部的
`completionUnread` 集合，只在两种时机变化：

- 会话跑完一轮、且它当时**不是**主面板当前会话 → 加上（`ui-session/lib/client.js:953`）
- `reconcileStatus` 跑到它、且它是主面板当前会话 → 去掉（`:965`）

而「是不是主面板当前会话」= `retainedBy.mainView > 0`（`:974`）。

**读得到**：状态通过 `slots.provideRoot({ hooks: { sessionStatus } })` 暴露成 root hook，
root 作用域的插槽能拿到 `useSessionStatus`。侧栏和插件看到的是同一份数据。

**清不掉**：插件 `ctx.sessions.retain(id, { source: 'mainView' })` 会把 `mainView` 写进
`sessions.list` 的 `retainedBy`（可读回验证），但产品的未读逻辑并不因此变化。对照实验：
点侧栏那一行（产品自己的打开路径）绿点立刻消失；从插件 retain 同一会话、账本已显示
`{"sessionWall":1,"mainView":1}`，绿点不动。即插件拿到的 `ctx.sessions` 与产品内部使用的
不是同一个 store 实例，插件写入对产品不可见。

**结论**：不改内核就无法从插件侧标记会话已读。顺带两个必须记住的坑：

- `ctx.uiSession.sessionStatus` 会抛 `cannot get property ... without inject`；
  把 `'uiSession.sessionStatus'` 这种带点的名字写进 `inject` **也无效**——守卫按裸属性名匹配
  （`cordis/lib/index.js:676`），dotted key 永远不命中。
- 不要把 `onFocusCapture` 接到「标记已读」上。格子挂载或只是获得焦点就被当成「正在查看」，
  结果是**墙上的会话跑完再也不出现绿点**——比原缺陷更糟。

## 11. 插件从哪来：npm 包名优先，GitHub 源在中国大陆会卡死

「添加插件」接受四类 spec（`dsh-plugin-manager/lib/index.js:73` `parseInstallSpec`）：
npm 包名、GitHub 仓库地址、本地绝对路径、`.tgz` 直链。实测四种格式解析都通过。

但对国内用户，**只有 npm 包名是可靠的**：

- `github:` 源由 pnpm 直接访问 `github.com`。实测本机 `HEAD https://github.com/...` 超时 20 秒，
  而同一个请求走代理 `127.0.0.1:7897` 只要 0.9 秒。没有代理的用户必然装不上。
- 界面上的「改用国内镜像」**救不了这个问题**：`githubRecoveryRegistry`（`dsh-client-ui-plugin-manager/lib/client.js:790`）
  只在 `failure.failedAt === "spec-host"` 且失败类型是 `network`/`timeout` 时出现，它做的是把
  registry 换成 npmmirror——而 npmmirror 只镜像 npm 包，不代理 GitHub 仓库。
- 换成 npm 包名后走镜像源，秒级完成。

**`.git` 与 GitHub 源的两个额外代价**：git 源安装的是整个仓库（本仓库 56 个文件，含 `tests/`、
`docs/`），且 pnpm lock 会把 spec 钉死在某个 commit（`codeload.github.com/.../tar.gz/<sha>`），
之后改源码不会自动生效，必须重装。

## 12. 侧栏会话行自带拖拽，拖出的是会话 id

产品的侧栏会话行已经是 `draggable`，并且把会话 id 放进了拖拽数据
（`ui-workspace/lib/client.js`，行组件的 `onDragStart`）：

```js
onDragStart: (e) => {
  e.dataTransfer.effectAllowed = "move"
  e.dataTransfer.setData("text/plain", node.id)
  drag.start()
}
```

可拖的条件是 `draggable = drag !== void 0 && !row.blank && !row.archived`：空白会话与已归档会话
拖不动，其余都能拖。

所以**不需要改动侧栏**就能接住它：墙在 `document` 上监听 `dragover` / `drop`，从
`event.dataTransfer.getData('text/plain')` 取 id 即可。两条必须注意的：

- 只有 `dragover` 里调了 `preventDefault()`，浏览器才会派发 `drop`。但**指针离开墙时必须停止
  preventDefault**，否则会抢走别人的 drop 目标（比如侧栏自己的排序）。
- 指针离开墙后要**清掉已记录的落点**。`dragover` 是节流的，`drop` 可能和「移出墙外」落在同一帧，
  所以 `drop` 里还要按坐标再校验一次——只靠 `dragover` 的清空会漏。
