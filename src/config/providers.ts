import type { ProviderConfig } from '../types';

export interface ProviderPreset {
  id: string;
  label: string;
  baseURL: string;
  model: string;
  /** Key 输入框占位提示 */
  keyHint: string;
  /** 是否为本地服务（无需 Key） */
  local?: boolean;
}

/**
 * 常见 OpenAI 兼容接入预设。
 * 只要你用的服务兼容 /chat/completions 协议，也可以手填「自定义」。
 */
export const PRESETS: ProviderPreset[] = [
  {
    id: 'deepseek',
    label: 'DeepSeek',
    baseURL: 'https://api.deepseek.com/v1',
    model: 'deepseek-chat',
    keyHint: 'sk-…',
  },
  {
    id: 'openai',
    label: 'OpenAI',
    baseURL: 'https://api.openai.com/v1',
    model: 'gpt-4o-mini',
    keyHint: 'sk-…',
  },
  {
    id: 'dashscope',
    label: '通义千问',
    baseURL: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
    model: 'qwen-plus',
    keyHint: 'sk-…',
  },
  {
    id: 'moonshot',
    label: 'Moonshot',
    baseURL: 'https://api.moonshot.cn/v1',
    model: 'moonshot-v1-8k',
    keyHint: 'sk-…',
  },
  {
    id: 'ollama',
    label: 'Ollama 本地',
    baseURL: 'http://localhost:11434/v1',
    model: 'qwen2.5:7b',
    keyHint: '可留空',
    local: true,
  },
  {
    id: 'mock',
    label: '本地 Mock',
    baseURL: 'http://localhost:8787/v1',
    model: 'star-mock',
    keyHint: '可留空',
    local: true,
  },
];

/** 默认使用演示模式：打开页面就能点「运行」，零配置看到完整流程。 */
export const DEFAULT_PROVIDER: ProviderConfig = {
  mode: 'demo',
  presetId: 'deepseek',
  baseURL: PRESETS[0].baseURL,
  apiKey: '',
  model: PRESETS[0].model,
  temperature: 0.7,
};

/** 是否指向本机服务 */
export function isLocalBase(baseURL: string): boolean {
  return /localhost|127\.0\.0\.1|\[::1\]/i.test(baseURL);
}

/** 给 UI 显示的短主机名 */
export function providerHint(config: ProviderConfig): string {
  if (config.mode === 'demo') return '演示模式';
  if (!config.baseURL) return '未配置';
  if (!config.apiKey && !isLocalBase(config.baseURL)) return '缺少 Key';
  try {
    return new URL(config.baseURL).host;
  } catch {
    return '配置有误';
  }
}