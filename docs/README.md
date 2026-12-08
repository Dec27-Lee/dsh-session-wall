# 文档索引

`docs/` 放**需要展开写**的东西。入口文件（`README.md` / `AGENTS.md` / `CHANGELOG.md`）
只放读者必须知道的公共约束，具体内容进这里。

本仓库是一个 DSH 客户端插件，不是多模块产品，所以分组比参考项目少：只有
「这个插件怎么跑」与「哪件事做过什么」两类。

| 分组 | 回答什么问题 | 什么时候读 |
| --- | --- | --- |
| [`plugin/`](plugin/README.md) | 它**怎么接进 DSH**、能用哪些平台能力、边界在哪 | 改面板、改格子、改插槽、改交接前 |
| [`tasks/`](tasks/README.md) | 某件事**做过什么、验收了什么** | 接到任何任务的第一件事 |

## 1. 按任务选择入口

| 当前任务 | 必须读取 | 发生变化时必须更新 |
| --- | --- | --- |
| 任意新增、修复、排查、设计、实现或续接任务 | [`tasks/README.md`](tasks/README.md)、[`tasks/INDEX.md`](tasks/INDEX.md) 和命中的任务文档 | 任务索引、范围、状态、验收标准、文档元数据 |
| 加格子、改布局模型、改拖拽落点 | [`plugin/architecture.md`](plugin/architecture.md) | 该文档的布局与几何小节 |
| 改插槽注册、改主面板归属、格子里放什么 | [`plugin/platform-notes.md`](plugin/platform-notes.md) | 该文档的插槽与实测事实小节 |
| 改交接（文件链接 / 变更卡片 / 外部链接） | [`plugin/platform-notes.md`](plugin/platform-notes.md)、[`plugin/architecture.md`](plugin/architecture.md) | 交接链路与右侧栏约束 |
| 改测试、加判据、加变异 | [`../tests/README.md`](../tests/README.md) | 测试登记表与任务文档 |
| 发版本、写 CHANGELOG | [`../AGENTS.md`](../AGENTS.md) 的版本与变更日志节 | `CHANGELOG.md` 与 `package.json` |

不知道应该读哪份资料时先看本表，**不要全文扫描 `docs/`**。

## 2. 各份文档写什么

| 文档 | 读者 | 内容 |
| --- | --- | --- |
| [`plugin/architecture.md`](plugin/architecture.md) | 维护者 | 布局模型、槽位占用、拖拽几何、性能约定 |
| [`plugin/platform-notes.md`](plugin/platform-notes.md) | 维护者 | DSH 侧实测事实：插槽、服务、可用 API、踩过的坑 |
| [`tasks/README.md`](tasks/README.md) | 维护者 | 任务台账规则：检索顺序、三段结构、编号、命名、头部模板、索引维护 |
| [`tasks/INDEX.md`](tasks/INDEX.md) | 维护者 | 任务清单，一行一个任务，看总览用 |

## 3. 写新内容前

1. **先判断它属于哪个分组**（看上面第一张表）。能被现有文档吸收的，不新开文件。
2. 文件名用**语义**命名，小写连字符，不加数字编号；阅读顺序由各组的 `README.md` 给出。
3. 在所属分组的 `README.md` 表里加一行（写清「什么时候读 / 内容边界」）；影响任务类型的，同时补第 1 节路由表。
4. 过程记录不写进这些文档，写进 [`tasks/`](tasks/README.md)。
5. 新开分组目录时要同时写它的 `README.md`：这份目录回答什么问题、按什么顺序读、什么不该放进来。
