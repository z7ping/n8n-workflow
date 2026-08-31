const fs = require('fs');

const workflowFiles = [
  '01-github-trending/01-github-trending.json',
  '02-tech-crunch/02-tech-crunch.json',
];

const errors = [];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function fail(file, message) {
  errors.push(`${file}: ${message}`);
}

function load(file) {
  const root = JSON.parse(fs.readFileSync(file, 'utf8'));
  const workflow = Array.isArray(root) ? root[0] : root;
  if (!workflow || !Array.isArray(workflow.nodes)) throw new Error(`${file}: 非法工作流导出`);
  return workflow;
}

function outgoing(workflow, name) {
  const result = [];
  for (const channel of workflow.connections[name]?.main || []) {
    for (const edge of channel || []) result.push(edge.node);
  }
  return result;
}

for (const file of workflowFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const workflow = load(file);
  const names = new Set();
  for (const item of workflow.nodes) {
    if (names.has(item.name)) fail(file, `重复节点名: ${item.name}`);
    names.add(item.name);
    if (item.parameters?.jsCode) {
      try { new AsyncFunction(item.parameters.jsCode); }
      catch (error) { fail(file, `${item.name} JavaScript 语法错误: ${error.message}`); }
      if (/\(xmlHelpers\)\(\)/.test(item.parameters.jsCode)) fail(file, `${item.name} 仍引用未注入的 XML helper`);
    }
  }
  for (const [from, connection] of Object.entries(workflow.connections || {})) {
    if (!names.has(from)) fail(file, `连接起点不存在: ${from}`);
    for (const channel of connection.main || []) {
      for (const edge of channel || []) if (!names.has(edge.node)) fail(file, `连接终点不存在: ${edge.node}`);
    }
  }

  const starts = workflow.nodes.filter((item) => /Trigger|webhook/i.test(item.type)).map((item) => item.name);
  const reachable = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    for (const next of outgoing(workflow, queue.shift())) {
      if (!reachable.has(next)) { reachable.add(next); queue.push(next); }
    }
  }
  for (const item of workflow.nodes) if (!reachable.has(item.name)) fail(file, `不可达节点: ${item.name}`);
  if (workflow.settings?.timezone !== 'Asia/Shanghai') fail(file, '未固定 Asia/Shanghai 时区');
  if (!Number.isFinite(workflow.settings?.executionTimeout)) fail(file, '未设置执行超时');
  if (workflow.shared) fail(file, '仍包含 shared 个人项目元数据');
  if (/created:>20\d\d-\d\d-\d\d/.test(source)) fail(file, '仍包含硬编码 GitHub 创建日期');
  if (/https?:\/\/https?:\/\//.test(source)) fail(file, '包含重复 URL 协议');
  for (const item of workflow.nodes.filter((node) => node.type.endsWith('.webhook'))) {
    if (item.parameters.httpMethod !== 'POST') fail(file, `${item.name} 不是 POST`);
  }
}

const workflow01 = load(workflowFiles[0]);
if (!workflow01.nodes.find((item) => item.name === '数据清洗与分类')?.parameters?.jsCode?.includes('limit: 5')) fail(workflowFiles[0], '经典项目每日目标不是 5 条');
if (!workflow01.nodes.find((item) => item.name === '新锐数据清洗')?.parameters?.jsCode?.includes('limit: 5')) fail(workflowFiles[0], '新锐项目每日目标不是 5 条');
const classicSearchCode = workflow01.nodes.find((item) => item.name === 'GitHub Search API')?.parameters?.jsCode || '';
if (!classicSearchCode.includes("stars:2000..4999") || !classicSearchCode.includes("budget: 3, label: '成长'")) fail(workflowFiles[0], '经典候选池缺少成长项目补位层');
if (!classicSearchCode.includes("stars:500..1999") || !classicSearchCode.includes("searchCursor01Classic")) fail(workflowFiles[0], '经典候选池缺少潜力层或动态游标');
if (!classicSearchCode.includes('Math.min(15000') || !classicSearchCode.includes('timeout: 15000')) fail(workflowFiles[0], '经典搜索缺少有界限流等待/请求超时');
if (outgoing(workflow01, '初始化配置').join(',') !== '加载项目索引') fail(workflowFiles[0], '初始化配置未先加载统一项目索引');
if (outgoing(workflow01, '加载项目索引').join(',') !== 'GitHub Search API') fail(workflowFiles[0], '统一项目索引未串接经典搜索');
if (!outgoing(workflow01, '发送飞书通知(经典)').includes('GitHub Trending搜索')) fail(workflowFiles[0], '新锐分支未串接在经典通知之后');
const trendingSearchCode = workflow01.nodes.find((item) => item.name === 'GitHub Trending搜索')?.parameters?.jsCode || '';
const trendingQuery = trendingSearchCode.match(/const query = `([^`]+)`/)?.[1] || '';
if ((trendingQuery.match(/\bOR\b/g) || []).length > 5) fail(workflowFiles[0], '新锐 GitHub 查询超过五个布尔运算符');
if (!trendingSearchCode.includes('incomplete_results')) fail(workflowFiles[0], '新锐搜索未识别 GitHub 不完整结果');
if (!trendingSearchCode.includes('x-ratelimit-reset')) fail(workflowFiles[0], '新锐搜索未处理 GitHub 主限流重置时间');
if (!trendingSearchCode.includes('近30天补位池') || !trendingSearchCode.includes("stars: '30..9999'")) fail(workflowFiles[0], '新锐搜索缺少扩大时间窗口/低星补位池');
if (!trendingSearchCode.includes('Math.min(15000') || !trendingSearchCode.includes('timeout: 15000')) fail(workflowFiles[0], '新锐搜索缺少有界限流等待/请求超时');
for (const name of ['经典去重', '新锐去重']) {
  const code = workflow01.nodes.find((item) => item.name === name)?.parameters?.jsCode || '';
  if (!code.includes('existingRepoIds') || !code.includes('existingNames')) fail(workflowFiles[0], `${name} 未使用统一跨表索引`);
  if (!code.includes('shortfallCount') || !code.includes('emptyReason')) fail(workflowFiles[0], `${name} 缺少候选不足诊断`);
}
const indexCode = workflow01.nodes.find((item) => item.name === '加载项目索引')?.parameters?.jsCode || '';
if (!indexCode.includes('[config.classicTable, config.trendingTable]') || !indexCode.includes('seenTokens') || !indexCode.includes('page <= 100')) fail(workflowFiles[0], '统一项目索引缺少跨表分页保护');
if (!indexCode.includes('GitHub Repo ID')) fail(workflowFiles[0], '统一项目索引未优先使用稳定 Repo ID');
for (const name of ['发送飞书通知(经典)', '发送飞书通知(新锐)']) {
  const code = workflow01.nodes.find((item) => item.name === name)?.parameters?.jsCode || '';
  if (!code.includes('pendingNotifications')) fail(workflowFiles[0], `${name} 缺少通知 outbox`);
  if (!code.includes('feishuOk') || !code.includes('branchOk')) fail(workflowFiles[0], `${name} 未按飞书主通道计算业务成功`);
}
if (!workflow01.nodes.filter((item) => item.type.endsWith('.webhook')).every((item) => item.disabled)) fail(workflowFiles[0], 'Webhook 未默认禁用');
if (!workflow01.nodes.find((item) => item.name === '初始化配置')?.parameters?.jsCode?.includes('runLock')) fail(workflowFiles[0], '缺少执行互斥锁');
for (const name of ['同步翻译(通知用)', '同步翻译(新锐)']) {
  const code = workflow01.nodes.find((item) => item.name === name)?.parameters?.jsCode || '';
  if (!code.includes('offset += batchSize') || !code.includes('attempt <= 2')) fail(workflowFiles[0], `${name} 缺少翻译小批次或有限重试`);
}

const workflow02 = load(workflowFiles[1]);
if (workflow02.nodes.some((item) => item.name === '保存Markdown')) fail(workflowFiles[1], '仍包含失效的保存Markdown节点');
if (workflow02.nodes.find((item) => item.name === '发送飞书群')?.type !== 'n8n-nodes-base.code') fail(workflowFiles[1], '发送飞书群未保留输入上下文');
for (const node of workflow02.nodes.filter((item) => item.type === 'n8n-nodes-base.code')) {
  const code = node.parameters?.jsCode || '';
  if (code.includes('new URL(')) fail(workflowFiles[1], `${node.name} 依赖 n8n Code 沙箱未稳定暴露的 URL 构造器`);
}
for (const name of ['解析TechCrunch', '解析HackerNews', '解析ProductHunt']) {
  const code = workflow02.nodes.find((item) => item.name === name)?.parameters?.jsCode || '';
  if (code.includes('!Number.isFinite(time)')) fail(workflowFiles[1], `${name} 仍会接收无效发布时间`);
  if (!code.includes('^https?:\\/\\/')) fail(workflowFiles[1], `${name} 缺少沙箱兼容的 HTTP(S) 链接校验`);
}
const prepareCode = workflow02.nodes.find((item) => item.name === '准备批量翻译')?.parameters?.jsCode || '';
if (!prepareCode.includes('currentSeen') || !prepareCode.includes('canonicalLink')) fail(workflowFiles[1], '未执行本轮跨来源规范化去重');
if (!prepareCode.includes('offset += batchSize') || !prepareCode.includes('deadline') || !prepareCode.includes('单条重试')) fail(workflowFiles[1], '翻译缺少总预算或批次失败单条回退');
if (!prepareCode.includes("keep_alive: '30m'") || !prepareCode.includes('fallbackCount')) fail(workflowFiles[1], '翻译缺少模型保活或降级统计');
if (!prepareCode.includes('/api/generate') || !prepareCode.includes('response.response')) fail(workflowFiles[1], '翻译未使用已验收的 Ollama generate JSON 路径');
if (!prepareCode.includes('minItems: entries.length') || !prepareCode.includes('maxItems: entries.length')) fail(workflowFiles[1], '翻译未用 JSON Schema 强制批次等长');
if (!prepareCode.includes("source.source !== 'HackerNews'") || !prepareCode.includes('翻译结果 ID 无效或重复')) fail(workflowFiles[1], 'HackerNews 元数据隔离或稳定 ID 回写未生效');
const feishuPrepareCode = workflow02.nodes.find((item) => item.name === '准备飞书消息')?.parameters?.jsCode || '';
if (!feishuPrepareCode.includes('feishuDeliveredLinks')) fail(workflowFiles[1], '飞书截断后未计算实际送达链接');
const ntfyCode = workflow02.nodes.find((item) => item.name === 'ntfy科技资讯')?.parameters?.jsCode || '';
if (!ntfyCode.includes('chunks') || !ntfyCode.includes('ntfyDeliveredLinks')) fail(workflowFiles[1], 'ntfy 未分段或未记录实际送达链接');
const hnCode = workflow02.nodes.find((item) => item.name === '解析HackerNews')?.parameters?.jsCode || '';
if (!hnCode.includes("description: ''") || !hnCode.includes("tag(xml, 'comments')") || !hnCode.includes('commentsCount')) fail(workflowFiles[1], 'HackerNews 评论元数据未与文章字段分离');
const digestCode = workflow02.nodes.find((item) => item.name === '格式化日报')?.parameters?.jsCode || '';
if (!digestCode.includes('metadataTitle.test') || !digestCode.includes('commentsUrl') || !digestCode.includes('cleanDescription')) fail(workflowFiles[1], '日报缺少元数据标题拦截、评论链接或描述清洗');
const outputCode = workflow02.nodes.find((item) => item.name === '输出结果')?.parameters?.jsCode || '';
if (!outputCode.includes('confirmedLinks') || !outputCode.includes('飞书主通道通知失败')) fail(workflowFiles[1], '最终去重状态未按飞书实际送达结果提交');
if (workflow02.nodes.find((item) => item.name === '输出结果')?.onError) fail(workflowFiles[1], '最终业务失败仍被配置为继续输出');
if (!workflow02.nodes.filter((item) => item.type.endsWith('.webhook')).every((item) => item.disabled)) fail(workflowFiles[1], 'Webhook 未默认禁用');
if (!workflow02.nodes.find((item) => item.name === '初始化配置')?.parameters?.jsCode?.includes('runLock')) fail(workflowFiles[1], '缺少执行互斥锁');

const examples = [
  '.env.example',
  '01-github-trending/env.example',
  '02-tech-crunch/env.example',
].map((file) => fs.readFileSync(file, 'utf8')).join('\n');
const documented = new Set([...examples.matchAll(/^([A-Z][A-Z0-9_]+)=/gm)].map((match) => match[1]));
for (const file of workflowFiles) {
  const source = fs.readFileSync(file, 'utf8');
  const used = new Set([
    ...[...source.matchAll(/\$env(?:\.([A-Z0-9_]+)|\[['"]([A-Z0-9_]+)['"]\])/g)].map((match) => match[1] || match[2]),
    ...[...source.matchAll(/\benv\(['"]([A-Z0-9_]+)['"]/g)].map((match) => match[1]),
  ]);
  for (const key of used) if (!documented.has(key)) fail(file, `环境变量示例缺少 ${key}`);
}

if (errors.length) {
  console.error(errors.map((error) => `- ${error}`).join('\n'));
  process.exit(1);
}

console.log(`验证通过：${workflowFiles.length} 个工作流，结构、Code 语法、串行约束、Webhook、时区、超时和环境变量一致。`);
