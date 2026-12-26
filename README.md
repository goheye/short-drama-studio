# 短剧出海改编工作台 · Short Drama Studio

[操作与配置](apps/workbench/README.md) · [业务需求](docs/requirements/REQUIREMENTS.md)

导入 Word → 审阅原剧 → 审阅改编蓝本 → 启动写作 → 核对、复制或下载中文剧本和 Excel 映射表。超过 60 集时，生成蓝本前需确认连续删集方案。

[桌面架构](docs/adr/0028-独立桌面应用.md) · [版本规划](docs/adr/0029-桌面版本与发布.md) · [发行手册](packaging/README.md)

研发入口见[协作指南](CONTRIBUTING.md)、[架构审计](docs/engineering/架构审计-2026-12-25.md)与[研发治理和迁移提案](docs/engineering/研发治理与迁移.md)。

## 工程导航

| 目录 | 职责 |
|---|---|
| [apps/workbench](apps/workbench/) | 独立桌面应用、编剧流程与本机 Agent 适配 |
| [apps/cloud](apps/cloud/) | 可选的同步与反馈服务 |
| [packages](packages/) | 客户端和服务端共享协议 |
| [deploy](deploy/) 与 [packaging](packaging/) | 部署模板和发行操作 |
| [docs](docs/) | 需求、设计、架构决策与验证依据 |

Windows x64 为当前分发目标。macOS 仅验证 Apple Silicon，签名、公证和分发尚未完成。公开仓库从干净基线起步，早期记录链接可能仅对原维护者可见。详见[项目身份与历史边界](docs/adr/0030-公开仓库与项目身份.md)。

## 本地启动

使用 Node.js 24.9 以上。构建、导入与离线测试无需个人配置，默认不连接云端或更新服务。调用模型前需配置 DSH、Codex 或 Claude Code。在「设置」中检测并选择本机内核。导入在本机完成，启动生产任务、发送助手消息、生成方案或试写时，所选内核会使用对应的项目资料。

```sh
make install
make start
```

再次启动使用 make start。已运行时会聚焦主窗口。

## 开发

[三个业务模块及其确认边界](docs/adr/0014-三个业务模块与确认版本.md) · [模块交接测试](apps/workbench/tests/modules.test.ts)

- [应用与测试](apps/workbench/) 集中在一个目录。执行 `make check` 构建并运行离线测试及浏览器走读，需 Chrome，可设置 `CHROME_BIN`。执行 `make audit` 检查需求与验收依据、文档链接。
- [整体设计](docs/design/工作台整体技术设计.md) · [执行与交付契约](docs/design/工作台执行与交付契约.md) · [决策记录](docs/adr/README.md)
- 用户资料位于桌面应用用户目录的 library。旧版 runs/ 和 archives/ 不会被自动迁移或删除。
