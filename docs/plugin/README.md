# plugin/ — 这个插件怎么跑

回答「它在 DSH 里是什么、占哪些位置、能做和不能做什么」。

| 文档 | 回答什么问题 | 什么时候读 |
| --- | --- | --- |
| [`architecture.md`](architecture.md) | 面板与格子怎么组织、布局怎么存、拖拽怎么判定落点 | 改面板、格子、布局、拖拽前 |
| [`platform-notes.md`](platform-notes.md) | DSH 侧有哪些实测事实与限制，哪些看起来能用其实不能用 | 改插槽、改服务调用、改交接前 |

## 不该放进来

- **过程记录**：哪一轮改了什么、踩了什么坑的经过，写 [`../tasks/`](../tasks/README.md)。
- **版本变化**：写 `CHANGELOG.md`。
- **安装与使用**：写 `README.md`。
- **维护纪律**：写 `AGENTS.md`。
