// Кэш ответов модели в chrome.storage.local на сутки. Если длинный конспект оборвался
// (лимит, закрыли браузер), «Повторить» берёт готовые части отсюда и продолжает с места
// остановки, не тратя лимит повторно.

const PREFIX = 'llmcache:';
const TTL_MS = 24 * 60 * 60 * 1000;

interface Entry {
  value: string;
  at: number;
}

function storage(): chrome.storage.LocalStorageArea | null {
  return typeof chrome !== 'undefined' && chrome.storage?.local ? chrome.storage.local : null;
}

async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export class LlmResponseCache {
  constructor(private readonly namespace: string) {}

  async key(parts: readonly string[]): Promise<string> {
    return PREFIX + (await sha256([this.namespace, ...parts].join('\u0000')));
  }

  async get(key: string): Promise<string | null> {
    const area = storage();
    if (!area) return null;
    const entry = (await area.get(key))[key] as Entry | undefined;
    return entry && Date.now() - entry.at < TTL_MS ? entry.value : null;
  }

  async set(key: string, value: string): Promise<void> {
    const area = storage();
    if (!area || !value.trim()) return;
    await area.set({ [key]: { value, at: Date.now() } satisfies Entry });
  }

  /** Удаляет просроченные ответы (вызывается в начале нового конспекта). */
  async prune(): Promise<void> {
    const area = storage();
    if (!area) return;
    const all = await area.get(null);
    const stale = Object.entries(all)
      .filter(([k, v]) => k.startsWith(PREFIX) && Date.now() - ((v as Entry | undefined)?.at ?? 0) >= TTL_MS)
      .map(([k]) => k);
    if (stale.length) await area.remove(stale);
  }
}
