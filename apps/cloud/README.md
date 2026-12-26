# 个人同步服务

内测使用单进程 Node.js、SQLite 和本地磁盘。服务管理账号、项目目录及完整快照。工作台负责理解剧本、运行 Agent 和恢复数据。参见 [ADR-0019](../../docs/adr/0019-单用户接力同步与完整项目快照.md)。

## 本地开发

使用 Node.js 24.9+。在仓库根运行 `make install` 安装两个应用的依赖。以下命令使用 Bash。

```bash
export CLOUD_DATA="$HOME/.local/share/chuhai-local-test"
npm start --prefix apps/cloud
```

默认仅监听 127.0.0.1:4181。另一个终端设置相同的 CLOUD_DATA，创建测试用户。密码通过标准输入传递，至少 10 位，重置时追加 `--reset` 并重新登录所有设备。

```bash
read -rsp '初始密码 ' pw
printf %s "$pw" | node apps/cloud/app/create-user.ts testuser
unset pw
make build
WORKBENCH_CLOUD=http://127.0.0.1:4181 npm start --prefix apps/workbench -- --user-data-dir="$(mktemp -d)"
```

## 内测部署

[部署文件](../../deploy/cloud/) 使用 Debian systemd。服务源码和锁定的生产依赖放在 /opt/chuhai-sync/apps/cloud，保留 /opt/chuhai-sync/packages/sync-contracts。服务用户 chuhai-sync 无登录权限。生产账号命令在 /opt/chuhai-sync 下以该用户执行，使用 CLOUD_DATA=/var/lib/chuhai-sync。项目数据库和快照文件需要一起备份。首版没有异地备份，保留本机项目。

- chuhai-sync 只监听回环 TCP 4182。此前的 4181 仅供原型本机验证，数据目录独立，不参与公网路由。
- chuhai-edge 运行 Caddy，仅将 TCP 443 的 HTTPS 请求转给同步服务。证书和私钥由 cert-install 复制到该服务的私有状态目录。首次签发使用 Certbot standalone、IP 地址和 shortlived 配置，TCP 80 留给 HTTP-01 验证。
- chuhai-renew.timer 每 6 小时调度一次续期检查。成功续期后重新加载 Caddy。安装或升级 [续证单元](../../deploy/cloud/chuhai-renew.service)前，在服务器创建仅 root 可写的 `/etc/chuhai/renew.env`，写入 `CERT_NAME=实际证书名称`，以 Certbot 已有记录为准。缺值时单元停止，避免误续其他证书。迁移时核对证书、Caddy 和[官方构建变量](../../packaging/README.md)。服务端无云厂商 SDK。
- 管理员用 `systemctl status chuhai-sync chuhai-edge chuhai-renew.timer` 查看状态。健康探针为 `GET /health`。不要把工作台令牌或账号密码写入部署文件。

## 数据与行为

登录令牌有效期 90 天。服务端仅保存令牌摘要及带盐密码散列。项目以账号和稳定标识查找，同名项目不会自动合并。目录只列出已有完整快照的项目。上传请求携带 If-Match，服务检查清单、路径、大小、摘要和基础版本，在事务中条件更新。旧版本返回 409。每项目保留最近 5 份快照。压缩包上限 128 MiB，展开上限 192 MiB。服务器不提供端到端加密，有权限的服务器管理员能够读取项目资料。

`make check` 包含本机双目录接续、断网补传、冲突恢复和浏览器走读，不向公网发送数据。外部联调只允许隔离的合成项目和专用测试账号。

## 更新和反馈

桌面预发布版上线前需同步部署含 version.ts 的完整 packages/feedback-contracts 和 modules/feedback.ts。使用合成 beta、rc 版本核对反馈、诊断和事件，旧服务将拒绝这些版本。

Caddy 将 /updates/ 映射到 /srv/chuhai-updates/，发布见[操作说明](../../packaging/README.md)。反馈运行在独立的 [systemd 单元](../../deploy/cloud/chuhai-feedback.service)，只监听回环 4183，通过回环 4182 校验令牌。反馈进程无权读取项目、密码和同步数据库。两个接口分别限额，代理必须覆盖来源头，不得透传客户端声称的来源。

| 接口 | 身份与限额 | 结果 |
|---|---|---|
| POST /api/feedback | 必须登录，每账号每小时 20 条，40,000 字节 | 原有诊断白名单，保存在反馈服务，不创建 Issue |
| POST /api/feedback/intake | 登录后每账号每小时 20 条。匿名每来源每小时 5 条、全站匿名每小时 60 条。请求最大 4,500,000 字节 | SQLite 提交后返回 201 与编号，由维护者端按批整理。带无效令牌返回 401，不降级匿名 |

来源仅保留带密钥的摘要。每次提交最多一张 JPEG，编码后不超过 4 MiB。所有未到期截图的编码合计上限 256 MiB，超限返回 413，可移除截图后提交。全部附件、现场诊断及来源在 30 天后按小时清除。待投递的脱敏描述保留至投递成功，保留反馈编号、提交摘要值、投递记录用于查重。原始账号、诊断、截图均不写入 GitHub。同编号同内容返回 200，诊断滚动变化不影响重试，保留首次收到的诊断。同编号内容不同返回 409。

### 反馈收件箱

按下方第 1 步部署服务，保留旧诊断入口。当前不设置 GitHub App 环境变量或私钥。只允许一种消费者，切换前先停止另一种并核对未确认记录。部署需按变更流程备份 SQLite，验证 Caddy 后重启反馈服务并重载代理。

按[维护机配置](../../packaging/README.md)设置 SWAS 目标。在可信家庭服务器的仓库根目录使用 Node 24.9+、已授权的 Workbench CLI 和 gh。反馈脚本仅依赖 Node 内置模块及仓库源码，无需安装 npm 依赖。原始反馈仅留在上海实例。维护端只向公开任务库提交经过脱敏、可合成复现的问题，禁止复制用户原话。旧私库的回执不能用公开库编号补记，读取服务挂载空间后以反馈服务账号处理 SQLite。服务未运行时停止。不要在未经审查的分支运行，脚本不会改变凭据自身的权限。

~~~sh
node scripts/feedback-triage.mjs check
node scripts/feedback-triage.mjs list
node scripts/feedback-triage.mjs uncertain
~~~

check 返回 0 可处理、1 无新件、2 配置、连接或执行失败。定时预检查只在 0 时启动。list 只返回最早 20 条待处理摘要，uncertain 单独列出回执待核实项。held 列出人为暂存项（due 为最大安全整数），resume 恢复。列表可加偏移量。切换直投前先核实并处理暂存项。按[整理 Skill](../../.agents/skills/feedback-triage/SKILL.md)用 submit 逐组预览，维护者确认后才可使用 submit 加预览指纹发布，GitHub 编号为正表示已建单或补证，0 表示咨询无需建单。提交前事务占用整组。明确拒绝退回队列，回执丢失保留待核实。核对实际标记后用 recover 补记。若已确认从未写入，暂停整理后按下方 retry-confirmed-missing 运维步骤逐个恢复。不要自动重置。

### 历史私库的 GitHub App 直投（停用，禁止对公开仓库启用）

1. 在 /opt/chuhai-feedback 下保留仓库相对结构。复制 packages/feedback-contracts、apps/cloud 下的 package.json、package-lock.json、app/feedback.ts、modules/{feedback,intake}.ts、infrastructure/{reports,intake,github}.ts。进入该 apps/cloud 目录执行 `npm ci --omit=dev`。同时更新 systemd 单元及 [Caddyfile](../../deploy/cloud/Caddyfile)，升级前备份原 reports.sqlite。服务沿用原 StateDirectory，重启后自动建新表。只运行一个投递进程。
2. 专用 GitHub App 仅安装到 goheye/script-adapt，授予 Issues 读写和必需的 Metadata 读取。无需 Webhook、Contents、Actions 或用户登录授权。建议预建 source:user、type:bug/ux/quality/feature/question/other、area:home/source/plan/script/delivery/settings 各标签。提交被 422 拒绝时会再尝试一次不带标签的创建。
3. 将 App 的 PEM 私钥放在 /etc/chuhai/feedback-app.pem，仅 root 可读。使用 `systemctl edit chuhai-feedback` 增加以下覆盖项，替换两个数字占位值。安装 ID 和 App ID 是不同的配置。私钥不进入仓库及日志。

```ini
[Service]
Environment=FEEDBACK_APP_ID=12345
Environment=FEEDBACK_INSTALLATION_ID=67890
LoadCredential=github-app.pem:/etc/chuhai/feedback-app.pem
```

4. 发布时重载 systemd、重启反馈服务并重载已验证的 Caddy 配置。缺少 App 配置时仍可接收并排队，服务输出提醒。配置后重启即可补投。每次创建前检查目标仓库名和私有状态。成功回执仅表示已持久接收，不表示 GitHub 已成功创建。

### 云端直投排查

在服务器上以有权限的账号执行。show 仅限获授权的排障，可能包含截图。不要转发原始输出。pending 只显示未确认的编号、失败次数和投递状态。

```bash
sudo /opt/node/bin/node /opt/chuhai-feedback/apps/cloud/app/feedback.ts pending
sudo /opt/node/bin/node /opt/chuhai-feedback/apps/cloud/app/feedback.ts show REPORT_ID
```

网络检查失败或 GitHub 明确拒绝时自动退避重试，间隔从一分钟递增到一小时。POST 后丢失响应或进程中断时 uncertain 为 1，只核对最近 100 条 Issue 或 PR 中的编号，避免重复创建。长期未确认时先在私库搜索反馈编号，包含关闭的 Issue。只有确定未创建，且已停止反馈进程后，才能用同一路径执行 `retry-confirmed-missing REPORT_ID` 再启动。已创建但编号标记被改动时请恢复首行的 `<!-- feedback:REPORT_ID -->`。超过最近 100 条时需要人工核实，不要盲目重投。
