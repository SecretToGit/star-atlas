#!/usr/bin/env node
/**
 * 本地 Mock LLM 服务（开发/学习用）
 *
 * 一个最小的「OpenAI 兼容」服务，用来验证真实模式链路：
 * 页面 → Vite 代理 → 这个服务，SSE 流式返回。
 *
 *   npm run mock:llm
 *
 * 然后在「模型接入设置 → 真实 API → 本地 Mock」保存并运行。
 */
import http from 'node:http';

const PORT = Number(process.env.MOCK_LLM_PORT || 8787);

function pickRole(system) {
  if (/规划/.test(system)) return '规划';
  if (/研究|检索/.test(system)) return '研究';
  if (/案例|对比/.test(system)) return '案例';
  if (/执笔|汇总|报告/.test(system)) return '汇总';
  return '协作';
}

function buildReply(messages) {
  const system = messages.find((m) => m.role === 'system')?.content ?? '';
  const latestUser = [...messages].reverse().find((m) => m.role === 'user')?.content ?? '';
  const role = pickRole(system);
  const upstream = [...latestUser.matchAll(/【(.+?) 的输出】/g)].map((match) => match[1]);
  const task = (latestUser.match(/任务目标：(.*)/)?.[1] ?? '未命名任务').slice(0, 40);
  const upstreamLine = upstream.length
    ? `我已读取「${upstream.join('、')}」的上游输出，并在此基础上继续推进。`
    : '作为第一棒，我先把任务拆开，为后续节点准备清晰的输入。';

  if (role === '规划') {
    return `【行动计划 · Mock】

任务：${task}…

${upstreamLine}

1. 明确目标：先把任务收敛成一个可以在本周验证的小闭环。
2. 拆分子问题：分别从「能力与成本」「落地案例」「风险与观测」三个角度并行研究。
3. 交付标准：下游拿到的是可以直接引用的结构化结论，而不是冗长的资料堆砌。

【交给下游】请两位研究员分别补充事实与案例，最后由执笔人汇总。`;
  }

  if (role === '研究') {
    return `【研究小结 · Mock】
我收到了上游的 ${upstream.length || 0} 份输入，${upstreamLine}

1. 图结构编排适合需要精确控制流程的场景，代价是需要自己维护状态与重试。
2. 角色化框架上手快，但复杂分支的定制成本会在后期出现。
3. 把「可观测性」当成选型项：节点状态、流式日志、可中断的运行控制，决定长期迭代效率。

【给下游】优先保证一周内能跑通闭环，再考虑扩展生态。`;
  }

  if (role === '案例') {
    return `【案例对比 · Mock】
${upstreamLine}

案例 A · 单 Agent 知识助手：线性任务，一个 Agent 加工具即可，多 Agent 反而增加协调成本。
案例 B · 内容生产四人组：规划、研究、撰写、审校串联，其中研究节点并行，整体等待时间明显缩短。

【结论】只有当任务可拆分、子任务弱耦合时，多 Agent 才值得引入；否则先把单 Agent 打磨好。`;
  }

  if (role === '汇总') {
    return `【结论 · Mock 汇总】
${upstreamLine}

建议按「三周一闭环」推进：第 1 周用轻量客户端跑通单 Agent；第 2 周拆出 2~3 个角色并定义输入契约；第 3 周补齐执行日志与中断控制。

【今晚就能做】给一个重复性任务写三份系统提示词，放到画布上跑一遍，观察哪一环最慢。`;
  }

  return `【${role} · Mock 输出】
${upstreamLine}

这是本地 Mock 服务返回的流式文本，用于验证「页面 → Vite 代理 → OpenAI 兼容接口」的完整链路。
如果你在设置里换成真实模型，这里就会变成真实的模型输出。`;
}

const server = http.createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Headers', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');

  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST' || !req.url?.endsWith('/chat/completions')) {
    res.statusCode = 404;
    res.setHeader('content-type', 'application/json; charset=utf-8');
    res.end(JSON.stringify({ error: { message: 'Not Found，请请求 POST /v1/chat/completions' } }));
    return;
  }

  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', async () => {
    let payload;
    try {
      payload = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    } catch {
      res.statusCode = 400;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: { message: '请求体不是合法 JSON' } }));
      return;
    }

    const messages = Array.isArray(payload.messages) ? payload.messages : [];
    const text = buildReply(messages);
    console.log(
      `[mock-llm] model=${payload.model ?? 'unknown'} · 消息 ${messages.length} 条 · 回复 ${text.length} 字`,
    );

    res.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
    });

    let cursor = 0;
    const timer = setInterval(() => {
      if (cursor >= text.length) {
        clearInterval(timer);
        res.write('data: [DONE]\n\n');
        res.end();
        return;
      }
      const size = 2 + Math.floor(Math.random() * 4);
      const chunk = text.slice(cursor, cursor + size);
      cursor += size;
      res.write(
        `data: ${JSON.stringify({ id: 'mock', choices: [{ delta: { content: chunk } }] })}\n\n`,
      );
    }, 16);

    // 注意：要监听 res 的 close，而不是 req。
    // 服务端 req 在请求体读完后就会触发 close，会导致流刚开始就被清掉。
    res.on('close', () => clearInterval(timer));
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`[mock-llm] 本地 Mock 模型已启动: http://127.0.0.1:${PORT}/v1`);
  console.log('[mock-llm] 在模型设置里选择「本地 Mock」即可使用。');
});