# GitHub Trending AI 每日追踪

## 工作流信息
- **n8n ID:** cD9h2OAuFYLkJzCb
- **调度:** 每日 9:00 (cron: `0 9 * * *`)
- **执行超时:** 600秒 (10分钟)
- **状态:** ✅ 运行中

## 架构（v1.5.1 — 动态候选池 + 统一索引 + 主通道送达，2026-08-31）

```
定时/手动 → 配置/互斥锁 → 一次加载两张表的 Repo ID/仓库名索引 → GitHub Search(经典五层动态游标) → 去重/翻译/写表 → 飞书主通知+ntfy辅助 → GitHub Search(新锐7天主池+30天补位池动态游标) → 去重/翻译/写表 → 飞书主通知+ntfy辅助
```

**串行设计（v1.3 起在连接图中实际生效）：**
- 经典分支先跑完 → 新锐分支才开始
- 新锐分支只在经典分支完成通知后启动
- GitHub 403/429、5xx 和网络错误最多重试 3 次，并按 `Retry-After` 或指数退避等待
- 推荐配置 GitHub Token；未配置时不发送空 `Authorization` 请求头

**分支说明:**
- **经典分支：** 五层非重叠 stars 查询，增加 `2000..4999` 成长层和 `500..1999` 潜力层；每层保存动态页游标，单次目标写入 5 条
- **新锐分支：** 优先使用近 7 天 `stars:101..9999` 主池，再用近 30 天 `stars:30..9999` 补位池，二次检查 AI 相关性，单次目标写入 5 条
- 候选仍不足时不会重复写入历史项目；通知会显示候选数、未入库数和不足原因
- 去重服务不可用时停止写入并告警，避免把未知数据当成新数据
- 翻译失败不阻断流程，回退英文原文并在通知中显示异常
- 两张多维表格在执行开始时只读取一次，优先按稳定的 `GitHub Repo ID`、兼容按仓库全名统一去重
- 工作流带 12 分钟 TTL 互斥锁，重叠触发会在产生副作用前停止
- 写表成功但飞书、ntfy 均失败时，最多保留 500 个项目到通知 outbox；下次生产执行每批最多补发 20 个，成功后仅移除本批

## 快速开始

### 1. 导入工作流

1. 打开 n8n → Workflows → Import from File
2. 选择 `01-github-trending.json`
3. 导入后不会自动激活，需要手动激活

### 2. 配置环境变量

```bash
# 复制环境变量模板
cp env.example .env

# 编辑 .env，填入真实值
vim .env
```

需要配置的变量：

| 变量 | 说明 | 获取方式 |
|------|------|---------|
| `N8N_01_FEISHU_APP_ID` | 飞书应用 App ID | [飞书开放平台](https://open.feishu.cn/app) 创建应用 |
| `N8N_01_FEISHU_APP_SECRET` | 飞书应用 App Secret | 同上，应用凭证页面 |
| `N8N_01_FEISHU_WEBHOOK` | 飞书群机器人 Webhook | 群设置 → 群机器人 → 添加自定义机器人 |
| `N8N_01_FEISHU_BITABLE_ID` | 多维表格 Token | 表格 URL 中 `/base/` 后面的部分 |
| `N8N_01_FEISHU_TABLE_CLASSIC` | 经典项目表 ID | 多维表格中创建数据表后获取 |
| `N8N_01_FEISHU_TABLE_TRENDING` | 新锐项目表 ID | 同上 |
| `N8N_01_OLLAMA_HOST` | Ollama 服务地址 | 部署 Ollama 的机器 IP |
| `N8N_01_OLLAMA_PORT` | Ollama 服务端口 | 默认 11434 |
| `N8N_01_GITHUB_TOKEN` | GitHub API Token | GitHub Settings → Developer settings → PAT |
| `N8N_01_WEBHOOK_TOKEN` | 预留 Webhook 请求令牌 | 当前 Webhook 节点默认禁用 |
| `N8N_01_OLLAMA_MODEL` | Ollama 翻译模型（可选） | 默认 `qwen2.5:3b` |
| `N8N_01_TRANSLATION_BATCH_SIZE` | 单次翻译文本数（可选，1–10） | 默认 `3` |
| `NTFY_URL` | ntfy 服务地址 | 自建 ntfy 地址 |
| `NTFY_TOPIC` | ntfy topic | 推送目标 topic |
| `NTFY_USER` / `NTFY_PASS` | ntfy Basic Auth | 账号/密码 |

### 3. 注入环境变量到 n8n

n8n 通过 docker-compose 的 `env_file` 读取环境变量：

```bash
# 将 .env 复制到 docker-compose 目录
cp .env /data/z7ping/1-compose/n8n-workflow.env

# 重建 n8n 容器（restart 不会重载 env_file）
cd /data/z7ping/1-compose && docker compose up -d --force-recreate n8n
```

### 4. 配置飞书应用权限

飞书应用需要以下权限（在飞书开放平台 → 应用 → 权限管理中开启）：

- `bitable:app` — 多维表格读写
- `im:message:send_as_bot` — 发送消息（Webhook 方式不需要）

### 5. 部署 Ollama（可选，用于翻译）

如果不需要中文翻译，可以跳过。翻译失败会 fallback 到英文原文。

```bash
# 安装 Ollama
curl -fsSL https://ollama.com/install.sh | sh

# 拉取模型
ollama pull qwen2.5:3b

# 启动服务（监听所有网络接口）
OLLAMA_HOST=0.0.0.0 ollama serve
```

## 手动触发

在 n8n 编辑器中使用“手动触发”，或等待每日定时执行。Webhook 节点从 v1.5.1 起默认禁用；如确需恢复，应先配置长随机令牌并重新完成并发与响应超时验收。

⚠️ **每次触发都会完整执行并发送通知。** 互斥锁会拦截重叠执行，但仍不建议在定时任务附近反复手动触发。

## 数据表结构

### 经典表
| 字段 | 类型 | 说明 |
|------|------|------|
| 项目名 | 文本 | GitHub full_name |
| GitHub Repo ID | 文本 | GitHub 稳定仓库 ID，用于改名后仍可幂等去重 |
| Stars | 数字 | Star 数量 |
| 描述 | 文本 | 英文描述 |
| 中文描述 | 文本 | Ollama 翻译 |
| 链接 | 超链接 | GitHub URL |
| 语言 | 文本 | 主要语言 |
| 拉取日期 | 日期 | 数据采集日期 |

### 新锐表
同经典表结构，额外包含项目创建日期。

## 飞书通知

- 卡片颜色: 紫色 (violet)
- 展示: 每类目标 5 个项目 + 候选/去重统计 + 翻译状态 + 写入状态 + 执行耗时
- 每个项目显示: ⭐星数 · +天数 `语言` + 中文描述
- 通知通道：飞书是业务主通道，ntfy 是辅助通知；飞书失败时执行不会被 ntfy 成功伪装为完整成功

## 常见问题

### 新锐分支返回 HTTP 403/429
**原因：** GitHub Search API 独立限额或触发次级限流。
**解决：** v1.4 已串行，并处理 `Retry-After` 与 `X-RateLimit-Reset`；仍出现时检查 `N8N_01_GITHUB_TOKEN`、响应中的限流信息和同实例其他 GitHub 查询。

### 经典项目或新锐项目偶尔为空
**原因：** 通常不是 GitHub 没有项目，而是当前候选池已全部存在于经典/新锐表，或新锐项目被相关性规则过滤。

**v1.5 处理：** 经典扩展到成长项目补位层；新锐使用近 7 天主池和近 30 天低星补位池。GitHub 限流等待和单次请求均设为最多 15 秒，避免扩池后长时间卡住。仍不足 5 条时明确报告候选数、未入库数和原因，不用重复项目硬凑数量。

### 翻译不生效（中文描述 = 英文描述）
**原因:** Ollama 服务不可用，fallback 到英文原文。
**排查:** 检查 `N8N_01_OLLAMA_HOST` 是否可达，Ollama 是否运行。

### 飞书表格写入失败
**原因:** 飞书应用权限不足或密钥错误。
**排查:**
1. 检查 `.env` 中 `FEISHU_APP_SECRET` 是否为真实值（不是 `***`）
2. 用 curl 测试: `curl -s -X POST 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal' -H 'Content-Type: application/json' -d '{"app_id":"YOUR_ID","app_secret":"YOUR_SECRET"}' | jq '.code'`
3. 返回 `0` 表示密钥正确

### n8n MCP 工具无法触发内网 webhook
**原因:** MCP 工具 SSRF 安全策略拦截内网 IP。
**解决:** 在 `~/.hermes/config.yaml` 的 n8n MCP 配置中添加 `WEBHOOK_SECURITY_MODE: permissive`，然后重启 Gateway。

## 变更记录
- 2026-07-06: v4 — 串行架构，修复并行导致的 HTTP 403 rate limit
- 2026-06-25: 迁移 Ollama 到 87 GPU 服务器
- 2026-06-17: v3 — 双分支架构，新锐8条+耗时展示，经典通知禁用
- 2026-06-15: v2 — 初版双分支
