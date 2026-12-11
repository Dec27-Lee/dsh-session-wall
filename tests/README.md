# 判据与变异测试

两套命令，一个目的：**证明改对了，而不是看起来像改对了**。

```bash
npm test                 # 行为判据，全绿才算通过
npm run test:mutations   # 变异反证，全部捕获才算通过
```

判据绿只说明「当前实现符合预期」；变异红才说明「这条判据真的在测它声称测的东西」。
**新规则必须配变异反证**——做不红等于没判据。

## 1. 为什么不用测试框架

面板要挂载真实 React 树、要模拟 pointer 事件、要有 `localStorage` 和不存在的网络。
引入框架只会多一层配置，而这两套脚本各跑一个独立 Node 进程就够了。

依赖只有 `happy-dom` 和调用方自己的 React（按绝对路径 `require`）。

## 2. 两类文件

| 后缀 | 作用 | 通过标准 |
| --- | --- | --- |
| `*-check.cjs` | 行为判据：挂载面板或直接调函数，断言结果 | 进程 exit 0 |
| `*-mutations.cjs` | 变异反证：改坏 `lib/client.js` 一处，要求对应判据变红 | 每条都红 |
| `all-checks.cjs` | 依次跑全部 `*-check` | 全部 exit 0 |
| `all-mutations.cjs` | 依次跑全部 `*-mutations` | 全部捕获 |

每个文件是独立进程，有独立的 happy-dom 与插件实例，**一个失败不会污染下一个**。

## 3. 当前登记

| 判据 | 覆盖 | 变异 |
| --- | --- | --- |
| `render-check` | 面板能渲染、空墙不是自绘卡片 | — |
| `picker-check` | 选择弹窗的搜索、键盘、归档过滤 | `picker-mutations` |
| `rerender-check` | 工具栏状态变化不重建会话子树 | — |
| `rail-click-check` | 点链接走交接而不是格内打开 | `rail-click-mutations` |
| `entry-check` | 侧栏入口的顺序与页头返回按钮 | `entry-mutations` |
| `layout-check` | 列/格结构与分裂语义 | `layout-mutations` |
| `create-path-check` | 新建失败、超时、重复会话的提示 | `create-path-mutations` |
| `reuse-check` | 复用空白会话的处理 | `reuse-mutations` |
| `notice-place-check` | 提示条的显示、关闭与移除 | `notice-place-mutations` |
| `empty-wall-check` | 空墙就是产品自己的空白对话页 | `empty-wall-mutations` |
| `pick-placement-check` | 选中已有会话的落位 | `pick-placement-mutations` |
| `drag-check` | 拖拽四边/中心落点、预览尺寸、互换 | `drag-mutations` |
| `workspace-switch-check` | 切工作区不离开墙、不重建、交接放行 | `workspace-switch-mutations` |
| `archive-check` | 归档后该格从墙上消失，且只移除被归档的那些 | `archive-mutations` |
| `pane-menu-check` | 格子 ⋯ 菜单的动作、图标、重命名弹窗与失败提示 | `pane-menu-mutations` |
| `sidebar-drop-check` | 从侧栏拖会话进墙：四边插入、中心替换、已在墙上则移动、取消清预览 | `sidebar-drop-mutations` |
| `session-panel-check` | 格内面板：三栏内容、三档回退、点色、排序、折叠、随开关订阅 job 流 | `session-panel-mutations` |

新增判据时在这张表里加一行；新增变异套件时同时确认 `all-mutations.cjs` 的清单里有它。

## 4. 写判据的硬规则

1. **断言要测业务行为**，不只是「发生了什么」。业务逻辑变了却仍不失败的测试是错的测试。
2. **真红过才算数**：写完变异跑一遍，必须是红的。跑不红就删掉那条变异，
   并在注释里写明为什么测不到——**留着比没有更糟**，它会给人一种已经被覆盖的错觉。
3. **先确认锚点存在**：变异用文本替换，锚点随代码改动失效。
   锚点找不到时报 `SKIP (anchor missing)`，不能当成通过。
4. **happy-dom 的局限要先验证再依赖**：
   - 它不解析 `<style>`，`getComputedStyle` 拿不到 CSS 值——纯视觉属性（圆角、颜色）
     无法用判据锁住，不要硬写。
   - 组件卸载与 `setTimeout` 的先后顺序和浏览器不同，涉及时序的缺陷要靠真机确认。
   - `renderToString` 不执行 effect，服务端渲染判据只能停在初始态。
5. **预置状态要避开自动建会话**：挂载面板会触发空墙自动建会话，写布局前先塞好 `localStorage`，
   断言用相对数量（`before + 1`）而不是绝对数量。
6. **锚点要对得上行尾**：仓库用 `.gitattributes` 把文本文件固定成 LF，锚点按普通 `\n` 写就能
   对上。脚本仍然会先把源码归一化再匹配、按原文件的风格写回——那是防御，不是多余：本机
   `core.autocrlf=true`，一旦 `.gitattributes` 被绕过（换机器、换工具），多行锚点就会静默失配，
   变异变成 `SKIP`，等于这一条根本没测。
7. **中途被打断要能自愈**：Ctrl-C 或工具超时会让源码停在变异状态。每个脚本事先注册了 `exit`
   钩子兜底还原；`all-mutations.cjs` 开跑前若发现遗留的 `client.backup.js`，会先用它复原再开始，
   并打印 `recovered lib/client.js from an interrupted run`。

## 5. 改完必须做什么

```bash
node --check lib/client.js      # 语法
npm test                 # 判据全绿
npm run test:mutations   # 变异全部捕获
```

三条都过才能说改完了。任何一条没过，贴输出。
