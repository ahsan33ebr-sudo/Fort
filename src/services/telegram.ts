import { httpRequest, resolveEndpoint } from './http';

export type BotPlatform = 'telegram' | 'bale';

export interface TelegramMessageItem {
  updateId: number;
  chatId: string;
  chatTitle: string;
  text: string;
  dateMs: number;
}

const PLATFORM_META: Record<
  BotPlatform,
  { origin: string; proxy: string; nameFa: string; defaultTitleFa: string; sendAllowedUpdates: boolean }
> = {
  telegram: {
    origin: 'https://api.telegram.org',
    proxy: '/proxy/telegram',
    nameFa: 'تلگرام',
    defaultTitleFa: 'کانال تلگرام',
    sendAllowedUpdates: true,
  },
  bale: {
    origin: 'https://tapi.bale.ai',
    proxy: '/proxy/bale',
    nameFa: 'بله',
    defaultTitleFa: 'کانال بله',
    sendAllowedUpdates: false,
  },
};

function sanitizeBotToken(raw: string): string | null {
  const cleaned = raw.trim().replace(/^bot/i, '');
  if (!cleaned || !cleaned.includes(':')) return null;
  // Telegram & Bale tokens contain only [A-Za-z0-9:_-]; keep ':' unencoded for strict gateways like tapi.bale.ai
  if (!/^[A-Za-z0-9:_-]{10,200}$/.test(cleaned)) return null;
  return cleaned;
}

async function testBot(
  platform: BotPlatform,
  botToken: string
): Promise<{ ok: boolean; messageFa: string; username?: string }> {
  const meta = PLATFORM_META[platform];
  const token = sanitizeBotToken(botToken);
  if (!token) {
    return { ok: false, messageFa: `فرمت توکن ربات ${meta.nameFa} نامعتبر است (باید شامل : باشد).` };
  }
  try {
    const url = resolveEndpoint(meta.origin, meta.proxy, `/bot${token}/getMe`);
    const res = await httpRequest<{ ok?: boolean; result?: { username?: string; first_name?: string }; description?: string }>({
      url,
      timeoutMs: 8000,
    });
    if (!res.ok || !res.data?.ok) {
      return { ok: false, messageFa: `خطای ${meta.nameFa}: ${res.data?.description ?? `HTTP ${res.status}`}` };
    }
    const uname = res.data.result?.username ?? res.data.result?.first_name ?? 'bot';
    return { ok: true, username: uname, messageFa: `ربات ${meta.nameFa} (@${uname}) با موفقیت متصل شد!` };
  } catch (err) {
    return {
      ok: false,
      messageFa: `عدم دسترسی به سرور ${meta.nameFa} (${err instanceof Error ? err.message : 'خطای شبکه'}).`,
    };
  }
}

async function pollBotUpdates(
  platform: BotPlatform,
  params: {
    botToken: string;
    offset: number;
    channelFilter?: string;
  }
): Promise<{ messages: TelegramMessageItem[]; nextOffset: number; error?: string }> {
  const meta = PLATFORM_META[platform];
  const token = sanitizeBotToken(params.botToken);
  if (!token) return { messages: [], nextOffset: params.offset };

  try {
    const allowedSuffix = meta.sendAllowedUpdates
      ? `&allowed_updates=${encodeURIComponent(JSON.stringify(['channel_post', 'edited_channel_post', 'message']))}`
      : '';
    const path = `/bot${token}/getUpdates?offset=${params.offset}&limit=30&timeout=0${allowedSuffix}`;
    const url = resolveEndpoint(meta.origin, meta.proxy, path);
    const res = await httpRequest<{
      ok?: boolean;
      result?: Array<{
        update_id: number;
        channel_post?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number | string; title?: string; username?: string };
        };
        edited_channel_post?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number | string; title?: string; username?: string };
        };
        message?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number | string; title?: string; username?: string; first_name?: string };
        };
      }>;
      description?: string;
    }>({ url, timeoutMs: 8000 });

    if (!res.ok || !res.data?.ok || !Array.isArray(res.data.result)) {
      return { messages: [], nextOffset: params.offset, error: res.data?.description ?? `HTTP ${res.status}` };
    }

    const norm = (s: string) =>
      s
        .toLowerCase()
        .replace(/ي/g, 'ی')
        .replace(/ك/g, 'ک')
        .replace(/\u200c/g, ' ')
        .trim();
    const filter = norm(params.channelFilter ?? '').replace(/^@/, '');
    let nextOffset = params.offset;
    const messages: TelegramMessageItem[] = [];

    for (const upd of res.data.result) {
      if (upd.update_id >= nextOffset) nextOffset = upd.update_id + 1;
      const post = upd.channel_post ?? upd.edited_channel_post ?? upd.message;
      if (!post) continue;
      const text = (post.text ?? post.caption ?? '').trim();
      if (!text) continue;
      const chatId = String(post.chat?.id ?? '');
      const chatUsername = (post.chat?.username ?? '').toLowerCase();
      const chatTitle =
        post.chat?.title ??
        (post.chat?.username ? `@${post.chat.username}` : undefined) ??
        ('first_name' in (post.chat ?? {}) ? (post.chat as { first_name?: string }).first_name : undefined) ??
        meta.defaultTitleFa;

      if (filter) {
        const matches =
          chatId === filter ||
          chatId === params.channelFilter?.trim() ||
          chatUsername === filter ||
          norm(chatTitle).includes(filter);
        if (!matches) continue;
      }

      messages.push({
        updateId: upd.update_id,
        chatId,
        chatTitle,
        text,
        dateMs: (post.date ?? Math.floor(Date.now() / 1000)) * 1000,
      });
    }

    return { messages, nextOffset };
  } catch (err) {
    return {
      messages: [],
      nextOffset: params.offset,
      error: err instanceof Error ? err.message : 'network error',
    };
  }
}

export function testTelegramBot(botToken: string) {
  return testBot('telegram', botToken);
}

export function pollTelegramUpdates(params: { botToken: string; offset: number; channelFilter?: string }) {
  return pollBotUpdates('telegram', params);
}

export function testBaleBot(botToken: string) {
  return testBot('bale', botToken);
}

export function pollBaleUpdates(params: { botToken: string; offset: number; channelFilter?: string }) {
  return pollBotUpdates('bale', params);
}
