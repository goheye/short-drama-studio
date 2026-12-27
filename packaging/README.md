# 桌面工作台发行

[版本决策](../docs/adr/0029-桌面版本与发布.md) · [合入与发布确认](../docs/adr/0032-合入与发布确认.md) · [客户端需求](../docs/requirements/REQUIREMENTS.md) · [发布技能](../.agents/skills/desktop-release/SKILL.md) · [Actions](../.github/workflows/desktop.yml)

## 一次发布要留下什么

| 在哪里找 | 记录什么 |
|---|---|
| Milestone、Issue 与 Project | 版本范围、负责人、依赖、当前状态、复测条件。已合入但未交付的事项留在待发布 |
| PR、ADR 与 CHANGELOG | 代码变动、取舍和用户能看到的变化 |
| 发布计划和候选报告 | 批准依据、范围、版号、SHA、平台、计划指纹、Run ID、尝试次数、草稿及附件 ID、字节数、SHA-256、报告指纹与验收结论 |
| Git Tag、GitHub Release | 固定提交、用户说明及与候选相同的安装包。预发布带 Prerelease 标识 |
| 国内渠道与任务验收 | HTTPS 下载复核、签名、客户端检测结果、安装后版本与数据保留情况 |

## 开发和计划

仓库根目录执行 `make install`、`make audit`、`make check`。通过 `make start` 打开独立窗口。Node 24.9 以上，构建机必须使用目标架构的 Node。应用会随包提供该运行时。用户只需自行安装 Agent。开发验包用 `make package-desktop`。应用数据和程序分开存放。

[常规 CI](../.github/workflows/ci.yml)覆盖 PR 和主分支。业务改动默认不制作安装包。修改宿主、电子签名公钥、安装与更新、桌面依赖或验包脚本时才额外跑桌面检查。同一 PR 连续推送时，常规 CI 和桌面验包分别取消过期运行。主线检查和手动候选不参与取消。路径随工程布局一起维护。PR 不保存分发工件、不创建 Release、不推送更新。单独推 Tag 也不会发版。

选定 Milestone 后，核对上个实际 Tag 到主线的差异，确认范围和遗漏。开普通短期分支修改 `apps/workbench/package.json` 的 version，运行 `npm install --package-lock-only --ignore-scripts` 同步根锁文件。在 [CHANGELOG](../CHANGELOG.md) 中用唯一的二级标题记录版本，如 `## 1.0.0-beta.1 · 桌面内测候选`，标题下用 1–20 条短横线列表写用户说明，每条不超过 300 字。后续版本新增标题。标记候选不代表已经上线，已发布状态查 Release 和渠道。

## 官方构建配置

按[配置隔离决定](../docs/adr/0031-配置管理与环境隔离.md)，首次候选前创建 GitHub Actions 的 `official` Environment，限制为 master 分支。在该环境的 Variables 中分别设置以下公开地址。不要在仓库或组织级设置同名变量。勿填写令牌、账号、查询参数或片段。

| 名称 | 合成示例 | 使用位置 |
|---|---|---|
| WORKBENCH_CLOUD | `https://service.example.org` | 同步、反馈服务根地址 |
| WORKBENCH_UPDATES | `https://feed.example.org/updates/desktop/` | 客户端、打包元数据及获批发布的渠道根目录，不含平台 |

两项地址都要使用 HTTPS。构建时按 [Fetch 禁用端口表](https://fetch.spec.whatwg.org/#port-blocking)检查端口，例如 25 会被拒绝。默认 443 和 8443 等允许的端口可用。此检查不验证网络可达性。

迁移时沿用已安装客户端的实际地址和目录。仅手动主线候选构建步骤设置 WORKBENCH_OFFICIAL=1，校验失败即停止。客户端从应用包内部读取更新地址。开发、第三方和 PR 默认不带地址，打包元数据仅使用保留的 .invalid 占位，更新关闭。CI 不自动检查更新，Windows 走读主动请求本机临时服务。

## 维护机配置

发布与反馈整理共用 [SWAS 配置示例](../deploy/cloud/deploy.env.example)。维护机将其复制到 `~/.config/chuhai-release/deploy.env`，填入目标实例和地域，权限设为 600。也可直接提供 RELEASE_INSTANCE 与 RELEASE_REGION。仓库内不存生产实例编号和私钥。只读候选核对、CI 与离线演练无需生产配置。

## 只在本机演练

运行 `node scripts/tests/release-rehearsal.mjs`。独立进程使用临时密钥和合成安装包，拦截 Git、GitHub、上传和网络调用。覆盖两次复验间的变化、临时文件替换、渠道并发和部分发布。Linux 在临时目录实际运行 flock、摘要比对和原子切换，其他平台模拟锁行为。此测试已纳入 `make audit`，无法证明远端权限或线上可用性。

## 首次预发布前的云端核对

旧反馈服务只接受三段数字版本。首发前按[云端说明](../apps/cloud/README.md)单独部署支持预发布版本的反馈服务，并确认反馈包、诊断报告和事件均能接收 beta 与 rc。只更新桌面会导致提交被拒。使用隔离环境与合成资料验收，未单独批准不部署或投递真实反馈。后续改变版本格式时，同时核对更新清单、运行时和云端契约。

## 按需批准发布

每次合入后按[协作指南](../CONTRIBUTING.md#合入后汇报)主动建议发布时机。建议与批准分开，计划内构建和发布共用一次批准。

负责人明确批准发布版本、平台及范围，例如「批准将 PR #123 和 #124 作为 1.2.0 发布到 Windows x64」。批准合入、规划版本、单独构建或试装均不授权发布。只有构建请求时跳过发布计划，完成下方构建和只读报告即停。

1. 维护端 Agent 记录批准依据。核对每个 PR 的最终审查、批准与实际合入提交。用 `git log --first-parent "$LAST_TAG..$SHA"` 和 `git diff "$LAST_TAG" "$SHA"` 对照上次实际发布至当前 master 的完整变化，包括版本 PR 和附带改动。首次发行核对完整基线。不得漏项、夹带或仅凭 PR 号推断内容。
2. 核对 Milestone、版本、锁文件、CHANGELOG 与合入后的主线 CI。将批准范围固定到唯一完整 SHA。在干净、可信且检出该提交的维护机工作区运行下方命令。VERSION 来自批准记录，SHA 来自上述核对。保留输出的 plan 为 PLAN，仅限本次使用。指纹绑定版本、平台、提交、说明、公钥、official 两项地址、部署目标和上一份渠道清单的原文摘要，不读取签名私钥。

默认升级要求 HTTPS 返回 200，上一份清单验签通过、平台一致且新版本递增。已有渠道返回 404 必须停止。仅当批准范围明确包含首次启用该平台、核实没有该平台发布历史且目标目录不存在或为空时，在下方计划命令和后续 `--publish` 命令末尾都加 `--first`。首发要求公网清单返回 404，计划的 previous 为 null。无法确认历史时禁止用首发模式绕过检查。

~~~sh
node scripts/publish-desktop.mjs --plan windows-x64 "$VERSION" "$SHA"
~~~

维护端按批准计划手动启动构建。若已有单独试装的原件，只有负责人明确批准发布覆盖该版本、平台和范围，且能核实该原件及环境时才可沿用，保留原报告指纹，跳过重建。以下任一步发现范围、版本、提交、环境或原件变化，检查失败或状态不明，立即停止并报告。禁止刷新指纹绕过差异、自动重试或重建替换。

## 构建和验收

版本 PR 经过批准并合入后，按计划执行下列命令。核实仓库、分支、本次触发对应的唯一 Run ID、尝试次数和提交，不能直接选最近一次运行。手动构建会先跑完整 CI，通过后在原生 Windows x64 Runner 验包，公开仓库同时验证 macOS Apple Silicon。Windows 原件存入发布草稿 candidate-运行编号-尝试次数。仅使用本次全流程成功的草稿。失败或废弃的草稿不能发布，清理前另行确认。

~~~sh
gh workflow run desktop.yml -R goheye/short-drama-studio --ref master
gh run list -R goheye/short-drama-studio --workflow desktop.yml --event workflow_dispatch --limit 5
gh run watch "$RUN_ID" -R goheye/short-drama-studio --exit-status
~~~

Windows 安装文件为 ScriptAdapt-Setup.exe。内测首次手动安装，不迁移网页宿主数据。Windows 无发布者证书时须披露 SmartScreen 风险。公开仓库使用 macos-latest，限定 ARM64，检查应用与随包 Node 架构、挂载及启动。Mac 仅验包，分发前需补验签名、公证和更新。不构建 Intel 包。

Windows Runner 先验证静默首装拒绝占用目录，再用旧版卸载记录模拟并存。交互首装从启动安装器计时到点击完成后安装器退出，排除测试布置、拒装、启动探针和同版操作。核对路径与旧版提示后点击安装，保留完成页默认设置，点击完成并验证「首装默认打开」。确认该实例退出并核对桌面快捷方式后，重新运行同一安装包，检查打开、修复和卸载选项，点击继续验证「同版打开」。

两次启动分别检查点击后新开的主窗口、由该进程启动的随包 Node 服务和额外终端。隐藏控制台也可能有 conhost 进程，用独立探针检查控制台窗口可见性，并用普通 Node 控制台做对照。每次只清理 Runner 专用安装目录下的本次进程树，确认工作台和服务均退出。两次均通过后才由 Playwright 独立启动走读，避免其他启动掩盖失败。

Windows 升级演练只在临时 Runner 中运行。安装目录和测试副本都放在 RUNNER_TEMP。系统临时目录可能在另一块盘，跨盘重命名会报 EXDEV。使用独立测试安装副本、临时公钥与本机回环服务，模拟低版本收到原始候选包，验证用户点击前不下载、安装重启以及项目目录保留。它无法证明国内网络与生产密钥，也无法代替两个真实发布版本之间的升级。单独记录真机 Agent、关窗任务、剪贴板、退出保护、冷启动、安装耗时和平台权限等未验项目。

## Windows 安装排障

- 用户看到浏览器时，先区分旧网页入口与新版安装是否成功。在开始菜单搜索「出海改编工作台（桌面版）」，也可重新运行同版安装包，选择打开。若应用文件缺失，选择修复。检查 Windows 已安装的应用中的版本号。旧的任务栏固定项由用户取消后重新固定，安装器不操作用户固定列表。
- 旧网页版默认安装目录为 %LOCALAPPDATA%\Programs\ChuhaiAdaptWorkbench，项目目录为 %LOCALAPPDATA%\ChuhaiAdaptWorkbench。两者不同。不要建议手动清空目录。卸载旧版前确认资料已备份。
- 新版继续使用原 appId 和当前用户安装范围。普通安装用 NSIS 引导页，首次选择父目录后追加专用子目录。维护和更新沿用注册位置。旧 beta.1 客户端传入 --updated 时也走静默更新。未发布的候选出现问题时按[停止与恢复](#停止与恢复)处理，不能发布旧草稿。

## 只读候选报告

在可信、干净且检出对应 SHA 的工作区安装依赖。先核对 Run 的 headSha 和代码评审记录。以下命令只读取 GitHub 信息，下载到临时目录并计算指纹，不读取签名私钥。

~~~sh
node scripts/publish-desktop.mjs "$RUN_ID" windows-x64
~~~

[报告工具](../scripts/publish-desktop.mjs)核对来源、分支、提交、记录、工件和 Runner 日志中的摘要。保留首次报告的 fingerprint 为 FINGERPRINT。维护端比对计划、实际合入范围、用户变更、运行与草稿身份、原件摘要、必需检查及未验风险。已获发布批准且全部相符，直接继续，无需构建后再次请示。指纹不能代替授权。

## 获批发布与恢复

在相同提交执行 `node scripts/publish-desktop.mjs "$RUN_ID" windows-x64 --publish "$FINGERPRINT" "$PLAN"`。需已登录的 gh、Workbench CLI 和 RELEASE_KEY 指向的 Ed25519 私钥，默认 ~/.config/chuhai-release/signing.pem。私钥只在签名机使用。客户端信任的公钥随包提供。不要把密钥内容写进命令、日志或 GitHub。禁止给 PR 或 CI 传递维护凭据。

1. 再次下载原工件，固定 Run 尝试次数读取日志并比对报告指纹。签名前和公开前分别复验计划、当前 master、工作区、部署目标、上一份清单、Tag 空闲状态、成功运行、草稿和唯一附件的身份、大小与摘要。维护机 gh 需能读取 official 环境的 WORKBENCH_UPDATES 和 WORKBENCH_CLOUD，规范化后与构建时的地址摘要比对。
2. 原地公开后读回 Release 的身份、版本、附件和摘要，复查 Tag 指向。此时仓库读者可以下载。GitHub 查询和公开请求之间没有跨资源的原子锁，操作期间不得并行改动主线、配置或草稿。
3. [上传适配器](../scripts/publish-workbench.mjs)写入公开目录 /srv/chuhai-updates/desktop/平台/版本。安装包和元数据从本地、上传暂存到公网回读都与验收摘要比对。再次核对公网旧清单，对平台目录取得非阻塞排他锁，在锁内复验安装文件和旧清单原文摘要。首发仅允许本次新建的版本目录存在。锁内校验并原子切换 latest.json，再从公网回读，与内存保留的签名原文逐字节比对并验签。服务器需支持 flock，所有写入者须遵循相同锁定规则。
4. 核对[签名清单](../apps/workbench/desktop/manifest.ts)、版本和附件摘要。客户端首次启动及每 6 小时检查，也可手动检查。点击后下载，编辑、写入、同步或任务占用时保留待安装状态。真实旧桌面版升级复测通过后才记录升级闭环。

## 停止与恢复

1. 任何差异、失败、锁冲突或结果不明立即停止。保留原件、报告与运行记录，不重建替换、不重发、不清理、不覆盖 Tag 或清单。
2. 先只读核对草稿、Tag、Release 及附件，再核对国内版本目录、公网清单、签名和下载摘要。公开请求超时不能推断未发布，锁命令失联不能推断未切换。分别报告已完成步骤、可下载的文件、客户端可见版本和未知项。GitHub 已公开而国内渠道未核实，按部分发布处理。
3. 排查原因并报告修复方案。变更计划须重新获得发布批准。已公开的版号不得复用，修复经审查后用更高版本，已安装设备不降级。

Issue 记录候选、签名结论、渠道 URL、验证设备和剩余风险。只关闭达到交付条件的 Issue。核对 Project 与 Milestone 后结束发布。发版不替代用户反馈复测。
