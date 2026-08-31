---
name: z7ping-n8n-general
description: "n8n 工作流设计、修改、评审、加固与验证的通用工程规范。适用于节点图、Code/HTTP/Webhook/Schedule/Merge、错误处理、幂等重试、时区及安全部署；这是 Hermes 单文件兼容入口。"
version: 2.0.0
author: z7ping
license: MIT
metadata:
  hermes:
    tags: [n8n, workflow, automation, reliability, security, validation]
---

# n8n 工作流工程（Hermes 兼容入口）

完整规范位于 [`n8n-workflow-engineering/SKILL.md`](./n8n-workflow-engineering/SKILL.md)。执行 n8n 设计、修改、评审或部署任务前，先读取该入口，并按任务需要读取它链接的参考文档。

如果运行环境不能继续读取相对文件，至少遵守以下边界：

- 以真实业务结果为准，不以 JSON 可导入、节点绿色或日志成功代替最终验收。
- 必填配置在副作用前失败；不要把 `YOUR_*` 占位符作为运行时默认值。
- 区分 HTTP 状态、服务业务码、空数据、部分成功和最终送达状态。
- 有副作用的 Webhook 在任何外部调用前鉴权；重试必须有上限、退避和停止条件。
- 先设计幂等再重试写操作；只有目标结果真正送达后才记录“已处理”。
- 明确连接图的串行/并行、Merge 输入、HTTP 响应覆盖上下文、时区、日期窗口和执行超时。
- 外部内容进入 LLM 或 Markdown 前视为不可信；结构化批量输出数量不匹配时整体回退。
- 分开报告静态验证、只读烟测、n8n 导入、真实副作用、激活、提交/tag 和各远端推送状态。

通用静态扫描：

```bash
node skills/n8n-workflow-engineering/scripts/validate-workflows.js <workflow-or-directory>
```

项目可以在通用扫描之上增加自己的节点连接、环境变量和业务状态断言。
