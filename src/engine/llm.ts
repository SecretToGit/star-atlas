import type { ProviderConfig } from '../types';

export interface ChatMessage {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface StreamChatArgs {
  provider: ProviderConfig;
  model: string;
  messages: ChatMessage[];
  signal: AbortSignal;
  onDelta: (text: string) => void;
}

interface SseChunk {
  choices?: Array<{ delta?: { content?: string } }>;
  error?: { message?: string };
}

function truncate(text: string, max = 240): string {
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 尽量从各家风格不同的错误响应里提取一条可读信息 */
async function extractError(res: Response): Promise<string> {
  let detail = '';
  try {
    const text = await res.text();
    try {
      const json = JSON.parse(text) as {
        error?: { message?: string } | string;
        message?: string;
      };
      if (typeof json.error === 'string') detail = json.error;
      else if (json.error && typeof json.error === 'object' && json.error.message) {
        detail = json.error.message;
      } else if (typeof json.message === 'string') {
        detail = json.message;
      } else {
        detail = text;
      }
    } catch {
      detail = text;
    }
  } catch {
    // ignore
  }
  const status = `${res.status}${res.statusText ? ` ${res.statusText}` : ''}`;
  return detail
    ? `API 请求失败（${status}）：${truncate(detail)}`
    : `API 请求失败（${status}）`;
}

/**
 * 调用 OpenAI 兼容的 /chat/completions 接口，并逐段解析 SSE 流。
 *
 * 请求发往 Vite 开发代理 /__llm__/chat/completions，
 * 通过 x-target-base 告诉代理真正的上游地址（见 vite.config.ts）。
 */
export async function streamChat(args: StreamChatArgs): Promise<{ chars: number }> {
  const { provider, model, messages, signal, onDelta } = args;

  const res = await fetch('/__llm__/chat/completions', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-target-base': provider.baseURL,
      ...(provider.apiKey ? { authorization: `Bearer ${provider.apiKey}` } : {}),
    },
    body: JSON.stringify({
      model,
      messages,
      stream: true,
      temperature: provider.temperature,
      max_tokens: 900,
    }),
    signal,
  });

  if (!res.ok) throw new Error(await extractError(res));

  // 有些兼容服务会忽略 stream 参数直接返回 JSON，这里做兜底。
  const contentType = res.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    const json = (await res.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
      error?: { message?: string };
    };
    if (json.error?.message) throw new Error(json.error.message);
    const text = json.choices?.[0]?.message?.content ?? '';
    if (text) onDelta(text);
    return { chars: text.length };
  }

  if (!res.body) throw new Error('API 响应没有可读取的数据流');

  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let chars = 0;

  const consumeLine = (rawLine: string) => {
    const line = rawLine.trim();
    if (!line.startsWith('data:')) return;
    const payload = line.slice(5).trim();
    if (!payload || payload === '[DONE]') return;

    let chunk: SseChunk;
    try {
      chunk = JSON.parse(payload) as SseChunk;
    } catch {
      return; // 忽略 keep-alive 等非 JSON 行
    }
    if (chunk.error?.message) throw new Error(chunk.error.message);
    const delta = chunk.choices?.[0]?.delta?.content;
    if (delta) {
      chars += delta.length;
      onDelta(delta);
    }
  };

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });

    // SSE 以空行分隔事件，这里按行解析 data: 负载。
    let newlineIndex = -1;
    while ((newlineIndex = buffer.indexOf('\n')) >= 0) {
      const line = buffer.slice(0, newlineIndex);
      buffer = buffer.slice(newlineIndex + 1);
      consumeLine(line);
    }
  }

  // 处理流末尾没有换行的最后一行，避免丢掉最后一小段输出
  buffer += decoder.decode();
  if (buffer.trim()) {
    for (const line of buffer.split('\n')) consumeLine(line);
  }

  return { chars };
}