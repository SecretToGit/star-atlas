import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import * as http from 'node:http';
import * as https from 'node:https';

function sendJson(res: http.ServerResponse, status: number, data: unknown) {
  res.statusCode = status;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(data));
}

/**
 * 仅开发环境生效的 LLM 转发代理。
 *
 * 浏览器直接请求各家大模型 API 经常被 CORS 拦截，而且页面上不方便暴露
 * 自定义请求头。这里把「页面 -> Vite -> 上游 API」打通，并原样转发 SSE 流，
 * 这样 llm.ts 里只关心一种请求方式即可。
 *
 * 请求约定：
 *   POST /__llm__/chat/completions
 *   x-target-base: https://api.deepseek.com/v1   （你在设置里填的 Base URL）
 *   authorization: Bearer sk-xxx                （有就转发）
 */
function llmProxyPlugin(): Plugin {
  return {
    name: 'xuliu:llm-proxy',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__llm__/chat/completions', (req, res) => {
        if (req.method === 'OPTIONS') {
          res.statusCode = 204;
          res.end();
          return;
        }
        if (req.method !== 'POST') {
          res.statusCode = 405;
          res.end('Method Not Allowed');
          return;
        }

        const base = String(req.headers['x-target-base'] ?? '').trim();
        let parsed: URL;
        try {
          parsed = new URL(base);
        } catch {
          sendJson(res, 400, {
            error: { message: '无效的 API Base URL（x-target-base）' },
          });
          return;
        }
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          sendJson(res, 400, { error: { message: '只支持 http/https 的 API 地址' } });
          return;
        }

        const chunks: Buffer[] = [];
        req.on('data', (chunk: Buffer) => chunks.push(chunk));
        req.on('end', () => {
          const body = Buffer.concat(chunks);
          const endpoint = new URL(`${base.replace(/\/+$/, '')}/chat/completions`);
          const client = endpoint.protocol === 'https:' ? https : http;

          const headers: Record<string, string> = {
            'content-type': 'application/json',
            accept: 'text/event-stream',
            'content-length': String(body.length),
          };
          const auth = req.headers.authorization;
          if (auth) headers.authorization = auth;

          const upstream = client.request(endpoint, { method: 'POST', headers }, (up) => {
            res.statusCode = up.statusCode ?? 502;
            const contentType = up.headers['content-type'];
            if (contentType) res.setHeader('content-type', contentType);
            res.setHeader('cache-control', 'no-cache, no-transform');
            res.setHeader('x-accel-buffering', 'no');
            up.pipe(res);
          });

          upstream.on('error', (err: Error) => {
            if (!res.headersSent) {
              sendJson(res, 502, {
                error: { message: `无法连接上游 API：${err.message}` },
              });
            } else {
              res.end();
            }
          });

          // 页面中断请求（停止运行 / 关闭页面）时，顺带释放上游连接
          res.on('close', () => upstream.destroy());
          upstream.end(body);
        });
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), llmProxyPlugin()],
  server: {
    host: '127.0.0.1',
    port: 5173,
  },
  build: {
    target: 'es2022',
  },
});