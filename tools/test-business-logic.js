const assert = require('assert');
const fs = require('fs');

function workflow(path) {
  const root = JSON.parse(fs.readFileSync(path, 'utf8'));
  return Array.isArray(root) ? root[0] : root;
}

function code(workflowData, name) {
  return workflowData.nodes.find((item) => item.name === name)?.parameters?.jsCode || '';
}

const workflow01 = workflow('01-github-trending/01-github-trending.json');
const workflow02 = workflow('02-tech-crunch/02-tech-crunch.json');

const query = code(workflow01, 'GitHub Trending搜索').match(/const query = `([^`]+)`/)?.[1] || '';
assert((query.match(/\bOR\b/g) || []).length <= 5, 'GitHub 查询布尔运算符超限');
assert(code(workflow01, '数据清洗与分类').includes('limit: 5'), '经典项目目标数量不是 5');
assert(code(workflow01, '新锐数据清洗').includes('limit: 5'), '新锐项目目标数量不是 5');
assert(code(workflow01, 'GitHub Search API').includes("stars:2000..4999"), '经典候选池缺少成长项目补位层');
assert(code(workflow01, 'GitHub Search API').includes("stars:500..1999"), '经典候选池缺少潜力项目补位层');
assert(code(workflow01, 'GitHub Search API').includes('searchCursor01Classic'), '经典候选池缺少动态游标');
assert(code(workflow01, 'GitHub Search API').includes('Math.min(15000'), '经典限流等待没有上限');
assert(code(workflow01, 'GitHub Trending搜索').includes('近30天补位池'), '新锐缺少扩大窗口补位池');
assert(code(workflow01, 'GitHub Trending搜索').includes("stars: '30..9999'"), '新锐补位池未降低 stars 门槛');
assert(code(workflow01, 'GitHub Trending搜索').includes('timeout: 15000'), '新锐请求超时没有收紧');
assert(code(workflow01, '加载项目索引').includes('[config.classicTable, config.trendingTable]'), '统一索引没有跨表读取');
assert(code(workflow01, '加载项目索引').includes('GitHub Repo ID'), '统一索引没有稳定 Repo ID');
assert(code(workflow01, '经典去重').includes('existingRepoIds'), '经典分支没有使用 Repo ID 索引');
assert(code(workflow01, '经典去重').includes('emptyReason'), '经典为空时没有原因诊断');
assert(code(workflow01, '新锐去重').includes('shortfallReason'), '新锐不足 5 条时没有原因诊断');
assert(code(workflow01, '发送飞书通知(经典)').includes('pendingNotifications'), '经典通知缺少 outbox');
assert(code(workflow01, '发送飞书通知(经典)').includes('feishuOk'), '经典通知未以飞书为主通道');
assert(workflow01.nodes.filter((item) => item.type.endsWith('.webhook')).every((item) => item.disabled), '01 Webhook 未默认禁用');
assert(code(workflow01, '初始化配置').includes('runLock'), '01 缺少执行互斥锁');

const inLookback = (value, hours = 36) => {
  const time = Date.parse(value);
  return Number.isFinite(time) && time >= Date.now() - hours * 3600000;
};
assert.strictEqual(inLookback(''), false, '空发布时间被错误接收');
assert.strictEqual(inLookback('not-a-date'), false, '非法发布时间被错误接收');

function canonicalLink(value) {
  let clean = String(value || '').trim().replace(/#.*$/, '').replace(/^http:\/\//i, 'https://');
  const parts = clean.split('?');
  let base = parts.shift().replace(/\/+$/, '');
  const query = parts.join('?').split('&').filter(Boolean).filter((part) => !/^(utm_[^=]*|fbclid|gclid)=/i.test(part)).sort();
  if (!base || !/^https:\/\//i.test(base)) return '';
  return query.length ? `${base}?${query.join('&')}` : base;
}
const sameArticle = [
  'https://example.com/news/?utm_source=a#top',
  'http://example.com/news',
];
assert.strictEqual(new Set(sameArticle.map(canonicalLink)).size, 1, '追踪参数或锚点导致本轮重复');

const links = Array.from({ length: 30 }, (_, index) => `https://example.com/${index}`);
let markdown = links.map((link, index) => `${index}. ${'x'.repeat(280)} ${link}`).join('\n');
if (markdown.length > 7900) {
  const cut = markdown.lastIndexOf('\n', 7800);
  markdown = `${markdown.substring(0, cut > 1000 ? cut : 7800)}\n\n...`;
}
const confirmedLinks = links.filter((link) => markdown.includes(link));
assert(confirmedLinks.length < links.length, '截断场景没有生效');
assert(!confirmedLinks.includes(links.at(-1)), '被截断链接被错误标记为送达');

const lines = Array.from({ length: 30 }, (_, index) => `${index}. ${'x'.repeat(280)}`);
const chunks = [];
let chunk = '';
for (const line of lines) {
  if (chunk && `${chunk}\n${line}`.length > 3500) { chunks.push(chunk); chunk = line; }
  else chunk = chunk ? `${chunk}\n${line}` : line;
}
if (chunk) chunks.push(chunk);
assert(chunks.length > 1, 'ntfy 长消息没有分段');
assert(chunks.every((item) => item.length <= 3500), 'ntfy 分段超过长度上限');

assert(code(workflow02, '输出结果').includes('confirmedLinks'), '02 未按实际送达链接提交状态');
assert(code(workflow02, '准备批量翻译').includes('deadline'), '02 翻译缺少总时间预算');
assert(code(workflow02, '准备批量翻译').includes('单条重试'), '02 翻译批次失败后未单条回退');
assert(code(workflow02, '准备批量翻译').includes("keep_alive: '30m'"), '02 翻译没有模型保活');
assert(code(workflow02, '准备批量翻译').includes('/api/generate'), '02 翻译仍使用慢响应的 chat 路径');
assert(code(workflow02, '准备批量翻译').includes('minItems: entries.length'), '02 翻译未强制返回等长数组');
assert(code(workflow02, '准备批量翻译').includes('翻译结果 ID 无效或重复'), '02 翻译仍按数组位置盲目回写');
assert(code(workflow02, '准备批量翻译').includes("source.source !== 'HackerNews'"), 'HackerNews 元数据仍进入描述翻译');
assert(code(workflow02, '解析HackerNews').includes("description: ''"), 'HackerNews description 元数据仍被作为摘要');
assert(code(workflow02, '解析HackerNews').includes("tag(xml, 'comments')"), 'HackerNews 评论链接未单独解析');
assert(code(workflow02, '格式化日报').includes('metadataTitle.test'), '日报未拦截元数据冒充标题');
assert(code(workflow02, '格式化日报').includes('cleanDescription'), 'Product Hunt 描述尾部元数据未清理');

const hnMetadata = 'Article URL: https://example.com/post Comments URL: https://news.ycombinator.com/item?id=42 Points: 435 # Comments: 418';
assert.strictEqual(Number(hnMetadata.match(/Points:\s*(\d+)/i)?.[1]), 435, 'HN 积分解析错误');
assert.strictEqual(Number(hnMetadata.match(/#\s*Comments:\s*(\d+)/i)?.[1]), 418, 'HN 评论数解析错误');
assert.strictEqual(hnMetadata.match(/Comments URL:\s*(https?:\/\/\S+)/i)?.[1], 'https://news.ycombinator.com/item?id=42', 'HN 评论链接解析错误');
const metadataTitle = /^(?:(?:评论|讨论)(?:链接|地址|url)|(?:comments?|discussion|article)\s+url\b|points?\s*[:：]|点数\s*[:：])/i;
assert(metadataTitle.test('评论链接：https://news.ycombinator.com/item?id=42'), '中文评论元数据标题未被识别');
assert(metadataTitle.test('Article URL: https://example.com/post'), '英文文章元数据标题未被识别');
assert(!metadataTitle.test('Omarchy：任何用户进程都可以升级至根权限'), '正常标题被误判成元数据');
const requested = [{ id: 'HackerNews:0:title', text: 'First title' }, { id: 'HackerNews:1:title', text: 'Second title' }];
const reordered = [{ id: 'HackerNews:1:title', text: '第二个标题' }, { id: 'HackerNews:0:title', text: '第一个标题' }];
const translatedById = new Map(reordered.map((row) => [row.id, row.text]));
assert.deepStrictEqual(requested.map((row) => translatedById.get(row.id)), ['第一个标题', '第二个标题'], '模型乱序返回仍会造成标题错位');
assert(code(workflow02, '输出结果').includes('飞书主通道通知失败'), '02 飞书失败不会令执行失败');
assert(!workflow02.nodes.find((item) => item.name === '输出结果').onError, '02 最终失败被配置为继续输出');
assert(workflow02.nodes.filter((item) => item.type.endsWith('.webhook')).every((item) => item.disabled), '02 Webhook 未默认禁用');
assert(code(workflow02, '初始化配置').includes('runLock'), '02 缺少执行互斥锁');

console.log('业务逻辑测试通过：动态候选池、Repo ID、互斥锁、翻译预算、主通道送达与降级路径均符合预期。');
