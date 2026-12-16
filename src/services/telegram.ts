import { httpRequest, resolveEndpoint } from './http';

export interface TelegramMessageItem {
  updateId: number;
  chatId: string;
  chatTitle: string;
  text: string;
  dateMs: number;
}

export async function testTelegramBot(botToken: string): Promise<{ ok: boolean; messageFa: string; username?: string }> {
  const token = botToken.trim();
  if (!token || !token.includes(':')) {
    return { ok: false, messageFa: 'فرمت توکن ربات تلگرام نامعتبر است.' };
  }
  try {
    const url = resolveEndpoint('https://api.telegram.org', '/proxy/telegram', `/bot${encodeURIComponent(token)}/getMe`);
    const res = await httpRequest<{ ok?: boolean; result?: { username?: string; first_name?: string }; description?: string }>({
      url,
      timeoutMs: 6000,
    });
    if (!res.ok || !res.data?.ok) {
      return { ok: false, messageFa: `خطای تلگرام: ${res.data?.description ?? `HTTP ${res.status}`}` };
    }
    const uname = res.data.result?.username ?? 'bot';
    return { ok: true, username: uname, messageFa: `ربات @${uname} با موفقیت متصل شد!` };
  } catch (err) {
    return {
      ok: false,
      messageFa: `عدم دسترسی به سرور تلگرام (${err instanceof Error ? err.message : 'خطای شبکه'}).`,
    };
  }
}

export async function pollTelegramUpdates(params: {
  botToken: string;
  offset: number;
  channelFilter?: string;
}): Promise<{ messages: TelegramMessageItem[]; nextOffset: number; error?: string }> {
  const token = params.botToken.trim();
  if (!token) return { messages: [], nextOffset: params.offset };

  try {
    const allowed = encodeURIComponent(JSON.stringify(['channel_post', 'edited_channel_post', 'message']));
    const path = `/bot${encodeURIComponent(token)}/getUpdates?offset=${params.offset}&limit=30&timeout=0&allowed_updates=${allowed}`;
    const url = resolveEndpoint('https://api.telegram.org', '/proxy/telegram', path);
    const res = await httpRequest<{
      ok?: boolean;
      result?: Array<{
        update_id: number;
        channel_post?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number; title?: string; username?: string };
        };
        edited_channel_post?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number; title?: string; username?: string };
        };
        message?: {
          text?: string;
          caption?: string;
          date?: number;
          chat?: { id?: number; title?: string; username?: string; first_name?: string };
        };
      }>;
      description?: string;
    }>({ url, timeoutMs: 6000 });

    if (!res.ok || !res.data?.ok || !Array.isArray(res.data.result)) {
      return { messages: [], nextOffset: params.offset, error: res.data?.description ?? `HTTP ${res.status}` };
    }

    const filter = (params.channelFilter ?? '').trim().toLowerCase().replace(/^@/, '');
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
        'کانال تلگرام';

      if (filter) {
        const matches =
          chatId === filter ||
          chatId === params.channelFilter?.trim() ||
          chatUsername === filter ||
          chatTitle.toLowerCase().includes(filter);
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
