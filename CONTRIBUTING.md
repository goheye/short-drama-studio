# 工作台研发协作

个人开发环境、自动化和合入前核对见[研发环境与自动化](docs/engineering/研发环境与自动化.md)。

从[协作规则](AGENTS.md)和[治理方案](docs/engineering/研发治理与迁移.md)开始。用户反馈留在产品渠道，开发者用脱敏复现信息创建研发任务。Project 的 Status 记录当前进度，[需求库](docs/requirements/REQUIREMENTS.md)记录长期行为，[ADR](docs/adr/README.md)记录重要取舍。

## 认领与隔离

在任务中写明负责人、允许改动的范围、验收办法和依赖。一次只由一个会话写入同一工作区。共享协议或数据库变更先协调顺序。进度统一在[项目看板](https://github.com/goheye/short-drama-studio/projects)维护，具体流转见[治理方案](docs/engineering/研发治理与迁移.md)。任务分支采用 `类型/编号-英文短名`。工作区支持显示名时使用 `#编号 中文目标`。在 Orca 中从主工作区创建直属子工作区，显式指定 Git 基线 origin/master 与任务分支，创建时关联 Issue，开 PR 后关联实际 PR 并核对。仅依赖其他任务的工作区再嵌套。父子展示层级和 Git 基线分别设置。主工作区不挂临时任务。下方 Git 命令供未使用 Orca 的开发者使用，两种方式任选其一。

以下命令以任务 123 为例，在仓库根目录执行。替换编号与分支名，先核对基线。当前任务有已批准的前置分支时使用对应提交，避免丢失依赖。

```sh
git fetch origin master
git worktree add -b feat/123-import ../wb-123 origin/master
cd ../wb-123
make install
make build
```

桌面测试使用独立用户数据目录和合成项目。在 apps/workbench 下执行 npm run test:desktop。不得使用真实项目和云端账号。

## 提交与审查

1. 在工作区执行 `make audit`、`make check`、`git diff --cached --check`。按[体验验收](docs/design/工作台体验设计.md)和[发行手册](packaging/README.md)补充变更相关验证。
2. 通过 PR 说明关联任务、实际结果、风险和未验项。需要发布的任务用 `Refs #123`，合并后跟踪至发布。调研或文档验收完成可用 `Closes #123`。
3. 独立 Agent 或负责人按[审查与复核](docs/engineering/研发环境与自动化.md#独立审查与复核)核对真实差异与最新 SHA。阻断项解决前不合并。CI 缺失、失败、审查提交已过期或合并基线有相关改动时，重新验证。维护者负责最终把关。
4. 从可信工作区执行 `node scripts/pr-check.mjs 123 已审完整SHA`。汇报 PR 链接、基线与头 SHA、变更、风险、验收结果与未验项，等负责人明确批准该 PR。保留批准对应的记录。
5. 每次换头都要独立复审最新 SHA。仅同步 master 时，按[同步核对](docs/engineering/研发环境与自动化.md#合入前检查)运行 `node scripts/pr-check.mjs 123 最新已审SHA --sync 原基线SHA 原批准头SHA`。证明补丁未变、无额外改动且复审与当前基线 CI 通过才沿用原批准。实质变化或无法证明时重新确认。
6. 合入前再运行适用的核对命令。以 PR #123 为例，执行 `gh pr checks 123 -R goheye/short-drama-studio` 和 `gh pr view 123 -R goheye/short-drama-studio --json headRefOid,baseRefName,baseRefOid,reviewDecision`。确认目标为 master，baseRefOid 与最新复审、CI 核对的完整基线 SHA 及 `gh api repos/goheye/short-drama-studio/git/ref/heads/master --jq .object.sha` 一致，headRefOid 等于最新已审完整 SHA。变化或不明即停。获准后执行 `gh pr merge 123 -R goheye/short-drama-studio --squash --match-head-commit 最新已审完整SHA`。该参数仅锁定头提交。禁止自动合入。合入不触发发布。
7. 合入执行者负责下列收尾。发布类任务合入后转为待发布。按[两次确认的决定](docs/adr/0032-合入与发布确认.md)，负责人另行批准发布版本、平台与范围后由维护端执行。记录渠道、版本、构建与验证结果后再关闭。

## 维护工程经验

交付前检查用户行为、技术决策、操作流程、回归证据有没有随代码一起变化。按[治理规则](docs/engineering/研发治理与迁移.md#工程经验如何保留)更新对应入口。给影响发版的 Issue 指定 Milestone，实际发布遵循[版本决策](docs/adr/0029-桌面版本与发布.md)和[发行手册](packaging/README.md)。

依赖其他 PR 的任务，开发时明确父分支。父 PR 合入前不向它合并子任务。保留原基线 SHA，父 PR Squash 合入后仅重放子任务提交，复核对 master 的实际差异、PR 状态和检查。改过的 SHA 必须重新审查。若基线分支已自动删除，核对是否需要重开 PR，不丢失原审查链接。

## 工作区收尾

| 核对对象 | 操作 |
|---|---|
| 合入与同步 | 核对 PR 已合入 master、合入提交已进入主线、对应主分支 CI 成功。主工作区干净时快进同步。CI 失败先跟进，不能覆盖本地修改。 |
| 遗留工作 | 对照 PR 最终 head SHA 与本地、远端分支尖端。核对未推送提交、暂存、未跟踪及忽略文件、运行中会话和子工作区。区分可重建依赖与项目数据。发现额外工作、关联不明、明确留存或仍有依赖时保留并报告。 |
| 清理 | 对获准清理的任务，从其他工作区通过原管理工具移除，普通 Git 示例为 `git worktree remove ../wb-123`。再核实本地和远端任务分支。GitHub 已开启合入后自动删除源分支，可能早于主线 CI 完成。平台已清理的部分只核实，未清理的按授权处理。 |
| 回查 | 确认主工作区仍在、没有遗留任务关联，记录 PR、检查结果、未清理原因及 Issue 后续。无需为等待发布保留旧工作区，后续修复另建分支。 |

Squash Merge 后原提交可能不在主线祖先链上。不能仅靠分支名、Issue 关闭或 Git 的 merged 标记判定可删。核对 PR 关联、最终提交和合入记录。如有疑问保留现场，不用强制移除绕过保护。详见[人工合入决定](docs/adr/0026-研发任务与人工合入.md)。
