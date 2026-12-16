import { Capacitor, CapacitorHttp } from '@capacitor/core';

export interface HttpResponse<T = unknown> {
  status: number;
  ok: boolean;
  data: T;
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

export function isDevServer(): boolean {
  return import.meta.env.DEV && !isNativePlatform();
}

export function resolveEndpoint(nativeUrl: string, devProxyPrefix: string, pathAndQuery: string): string {
  if (isDevServer()) {
    return `${devProxyPrefix}${pathAndQuery}`;
  }
  return `${nativeUrl}${pathAndQuery}`;
}

export async function httpRequest<T = unknown>(options: {
  url: string;
  method?: 'GET' | 'POST' | 'DELETE';
  headers?: Record<string, string>;
  body?: string;
  timeoutMs?: number;
}): Promise<HttpResponse<T>> {
  const { url, method = 'GET', headers = {}, body, timeoutMs = 4500 } = options;

  if (isNativePlatform()) {
    const res = await CapacitorHttp.request({
      url,
      method,
      headers,
      data: body,
      connectTimeout: timeoutMs,
      readTimeout: timeoutMs,
    });
    let parsed: unknown = res.data;
    if (typeof parsed === 'string') {
      try {
        parsed = JSON.parse(parsed);
      } catch {
        // leave as string
      }
    }
    return {
      status: res.status,
      ok: res.status >= 200 && res.status < 300,
      data: parsed as T,
    };
  }

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      method,
      headers,
      body: method === 'GET' ? undefined : body,
      signal: controller.signal,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
      parsed = JSON.parse(text);
    } catch {
      // leave raw text
    }
    return {
      status: res.status,
      ok: res.ok,
      data: parsed as T,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

export async function hmacSha256Hex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sigBuf = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  const bytes = new Uint8Array(sigBuf);
  let hex = '';
  for (let i = 0; i < bytes.length; i++) {
    hex += bytes[i].toString(16).padStart(2, '0');
  }
  return hex;
}
