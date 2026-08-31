#!/usr/bin/env node

const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const strict = args.includes('--strict');
const jsonOutput = args.includes('--json');
const targets = args.filter((arg) => !arg.startsWith('--'));
const errors = [];
const warnings = [];
const summaries = [];
const AsyncFunction = Object.getPrototypeOf(async function () {}).constructor;

function add(list, file, workflow, message) {
  list.push({ file, workflow: workflow || '', message });
}

function collect(target) {
  const resolved = path.resolve(target);
  if (!fs.existsSync(resolved)) {
    add(errors, resolved, '', '路径不存在');
    return [];
  }
  const stat = fs.statSync(resolved);
  if (stat.isFile()) return resolved.endsWith('.json') ? [resolved] : [];
  const files = [];
  for (const entry of fs.readdirSync(resolved, { withFileTypes: true })) {
    if (['.git', 'node_modules'].includes(entry.name)) continue;
    files.push(...collect(path.join(resolved, entry.name)));
  }
  return files;
}

function edges(workflow, from) {
  const result = [];
  const connection = workflow.connections?.[from];
  if (!connection) return result;
  for (const outputs of Object.values(connection)) {
    for (const channel of outputs || []) {
      for (const edge of channel || []) if (edge?.node) result.push(edge.node);
    }
  }
  return result;
}

function inspectWorkflow(file, workflow, index) {
  const label = workflow?.name || `#${index + 1}`;
  if (!workflow || !Array.isArray(workflow.nodes)) {
    add(errors, file, label, '缺少 nodes 数组');
    return;
  }
  const names = new Set();
  let codeNodes = 0;
  let triggerNodes = 0;
  const envRefs = new Set();
  for (const node of workflow.nodes) {
    if (!node?.name || !node?.type) {
      add(errors, file, label, '节点缺少 name 或 type');
      continue;
    }
    if (names.has(node.name)) add(errors, file, label, `重复节点名: ${node.name}`);
    names.add(node.name);
    if (/Trigger|\.webhook$/i.test(node.type)) triggerNodes++;
    const code = node.parameters?.jsCode;
    if (typeof code === 'string') {
      codeNodes++;
      try { new AsyncFunction(code); }
      catch (error) { add(errors, file, label, `${node.name} JavaScript 语法错误: ${error.message}`); }
      if (/(?:^|\n)\s*return\s*\{\s*json\s*:/m.test(code)) {
        add(warnings, file, label, `${node.name} 直接返回 { json: ... }；确认当前 Code 执行模式是否要求 item 数组`);
      }
    }
    const serialized = JSON.stringify(node.parameters || {});
    for (const match of serialized.matchAll(/\$env(?:\\?\.([A-Z0-9_]+)|\[['"]([A-Z0-9_]+)['"]\])/g)) envRefs.add(match[1] || match[2]);
    for (const match of serialized.matchAll(/\benv\(['"]([A-Z0-9_]+)['"]/g)) envRefs.add(match[1]);
    if (node.type.endsWith('.webhook')) {
      if (node.disabled) continue;
      const method = node.parameters?.httpMethod || 'GET';
      const auth = node.parameters?.authentication || node.credentials;
      if (method === 'GET') add(warnings, file, label, `${node.name} 使用 GET；若存在副作用需确认不会被误触发`);
      if (!auth) add(warnings, file, label, `${node.name} 未声明节点级认证；确认工作流在副作用前自行鉴权`);
      if (node.responseMode !== undefined) add(errors, file, label, `${node.name} 的 responseMode 位于节点顶层，应核对并迁移到 parameters.responseMode`);
    }
  }

  for (const [from, connection] of Object.entries(workflow.connections || {})) {
    if (!names.has(from)) add(errors, file, label, `连接起点不存在: ${from}`);
    for (const outputs of Object.values(connection || {})) {
      for (const channel of outputs || []) {
        for (const edge of channel || []) if (edge?.node && !names.has(edge.node)) add(errors, file, label, `连接终点不存在: ${edge.node}`);
      }
    }
  }

  const starts = workflow.nodes.filter((node) => /Trigger|\.webhook$/i.test(node.type)).map((node) => node.name);
  const reachable = new Set(starts);
  const queue = [...starts];
  while (queue.length) {
    for (const next of edges(workflow, queue.shift())) {
      if (!reachable.has(next)) { reachable.add(next); queue.push(next); }
    }
  }
  for (const node of workflow.nodes) {
    if (!reachable.has(node.name) && !node.disabled) add(warnings, file, label, `不可达节点: ${node.name}`);
  }

  const hasSchedule = workflow.nodes.some((node) => /scheduleTrigger$/i.test(node.type));
  const respondNodes = workflow.nodes.filter((node) => /respondToWebhook$/i.test(node.type));
  const webhooks = workflow.nodes.filter((node) => node.type.endsWith('.webhook'));
  if (respondNodes.length && !webhooks.some((node) => node.parameters?.responseMode === 'responseNode')) {
    add(warnings, file, label, '包含 Respond to Webhook，但没有 Webhook 在 parameters.responseMode 中选择 responseNode');
  }
  if (hasSchedule && !workflow.settings?.timezone) add(warnings, file, label, '包含 Schedule Trigger，但未设置工作流时区');
  if (!workflow.settings?.executionTimeout) add(warnings, file, label, '未设置工作流执行超时');
  if (workflow.shared?.length) add(warnings, file, label, '导出包含 shared 项目/用户元数据');
  const source = JSON.stringify(workflow);
  if (/https?:\/\/https?:\/\//i.test(source)) add(errors, file, label, '发现重复 URL 协议');
  if (/created:>20\d\d-\d\d-\d\d/.test(source)) add(warnings, file, label, '发现硬编码日期查询');
  if (/YOUR_(TOKEN|SECRET|PASSWORD|WEBHOOK|API|HOST)/i.test(source)) add(warnings, file, label, '发现运行时 YOUR_* 占位符；确认缺失配置会失败而不是继续执行');
  summaries.push({ file, workflow: label, nodes: workflow.nodes.length, codeNodes, triggerNodes, envRefs: [...envRefs].sort() });
}

if (!targets.length) {
  console.error('用法: validate-workflows.js [--strict] [--json] <workflow-or-directory> [...]');
  process.exit(2);
}

const files = [...new Set(targets.flatMap(collect))];
if (!files.length && !errors.length) add(errors, targets.join(', '), '', '没有找到 JSON 文件');
for (const file of files) {
  let root;
  try { root = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { add(errors, file, '', `JSON 解析失败: ${error.message}`); continue; }
  const workflows = Array.isArray(root) ? root : [root];
  workflows.forEach((workflow, index) => inspectWorkflow(file, workflow, index));
}

const report = { ok: errors.length === 0 && (!strict || warnings.length === 0), strict, files: files.length, workflows: summaries.length, errors, warnings, summaries };
if (jsonOutput) console.log(JSON.stringify(report, null, 2));
else {
  for (const item of errors) console.error(`错误 ${item.file}${item.workflow ? ` [${item.workflow}]` : ''}: ${item.message}`);
  for (const item of warnings) console.warn(`提示 ${item.file}${item.workflow ? ` [${item.workflow}]` : ''}: ${item.message}`);
  console.log(`扫描 ${report.files} 个 JSON 文件、${report.workflows} 个工作流：${errors.length} 个错误，${warnings.length} 个提示。`);
}
process.exit(report.ok ? 0 : 1);
