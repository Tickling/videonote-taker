import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { IBackendClient } from '@domain/ports/IBackendClient';
import type { PodcastState } from '@infrastructure/messaging/messages';
import { BROWSER_START_TIMEOUT_MS, PodcastRunner } from './podcast';

const URL_YT = 'https://www.youtube.com/watch?v=abcdefghijk';
const KEY = 'podcast:youtube_abcdefghijk';

let store: Record<string, unknown>;
let tabMessages: { type: string }[];
let contentAnswer: unknown;

function stubChrome(): void {
  store = {};
  tabMessages = [];
  contentAnswer = true;
  vi.stubGlobal('chrome', {
    storage: {
      local: {
        set: vi.fn(async (items: Record<string, unknown>) => void Object.assign(store, items)),
        get: vi.fn(async (key: string) => ({ [key]: store[key] })),
      },
    },
    tabs: {
      sendMessage: vi.fn(async (_tabId: number, message: { type: string }) => {
        tabMessages.push(message);
        return message.type === 'podcast-capture-start' ? contentAnswer : true;
      }),
    },
    downloads: {
      search: vi.fn(async () => [{ id: 42, filename: 'C:\\Users\\me\\Downloads\\Урок.webm' }]),
      download: vi.fn(async () => 7),
    },
  });
}

const backend = (): IBackendClient =>
  ({
    health: vi.fn(async () => {
      throw new Error('no server');
    }),
  }) as unknown as IBackendClient;
const logger = { debug: vi.fn(), info: vi.fn(), warn: vi.fn(), error: vi.fn(), child: vi.fn() };
const state = (): PodcastState => store[KEY] as PodcastState;

describe('PodcastRunner — подкаст через браузер', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    stubChrome();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('на вкладке YouTube качает звук через браузер и находит файл в загрузках', async () => {
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT, title: 'Урок', tabId: 5 });
    expect(tabMessages[0]).toEqual({ type: 'podcast-capture-start', noteId: 'youtube_abcdefghijk', fileBase: 'Урок' });
    expect(state()).toMatchObject({ method: 'browser', status: 'running' });

    await runner.onBrowserProgress({ noteId: 'youtube_abcdefghijk', currentTime: 300, duration: 600, bytes: 2_000_000 });
    expect(state().progress).toBe(50);
    expect(state().stage).toContain('5:00 из 10:00');

    await runner.onBrowserDone({ noteId: 'youtube_abcdefghijk', fileName: 'Урок.webm', size: 2_000_000 });
    expect(state()).toMatchObject({ status: 'completed', method: 'browser', fileName: 'Урок.webm', downloadId: 42 });
  });

  it('если страница не ответила — сразу через сервер', async () => {
    contentAnswer = false;
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT, tabId: 5 });
    expect(state().method).toBe('server');
  });

  it('без вкладки (ссылка вставлена вручную) — через сервер', async () => {
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT });
    expect(tabMessages).toHaveLength(0);
    expect(state().method).toBe('server');
  });

  it('ошибка плеера — переходит на сервер', async () => {
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT, tabId: 5 });
    await runner.onBrowserError({ noteId: 'youtube_abcdefghijk', message: 'Плеер YouTube не найден на странице.' });
    expect(tabMessages.some((m) => m.type === 'podcast-capture-stop')).toBe(true);
    // сервер не запущен — предлагаем запись вкладки
    expect(state()).toMatchObject({ method: 'server', status: 'failed', canRecord: true });
  });

  it('звук не пошёл за 30 секунд — переходит на сервер', async () => {
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT, tabId: 5 });
    await vi.advanceTimersByTimeAsync(BROWSER_START_TIMEOUT_MS + 6000);
    expect(state()).toMatchObject({ method: 'server', status: 'failed' });
  });
});

describe('PodcastRunner — вкладка открыта до обновления расширения', () => {
  beforeEach(() => stubChrome());
  afterEach(() => vi.unstubAllGlobals());

  it('перезагружает страницу YouTube и начинает заново', async () => {
    vi.useFakeTimers();
    let onUpdated: ((id: number, info: { status?: string }) => void) | null = null;
    Object.assign((globalThis as unknown as { chrome: { tabs: object } }).chrome.tabs, {
      onUpdated: { addListener: (l: typeof onUpdated) => (onUpdated = l), removeListener: vi.fn() },
      reload: vi.fn(async () => setTimeout(() => onUpdated?.(5, { status: 'complete' }), 100)),
    });
    const runner = new PodcastRunner(backend(), logger as never);
    await runner.create({ url: URL_YT, title: 'Урок', tabId: 5 });
    const reloading = runner.onBrowserError({ noteId: 'youtube_abcdefghijk', message: 'Страницу нужно перезагрузить.', code: 'RELOAD' });
    await vi.advanceTimersByTimeAsync(3000);
    await reloading;
    expect(tabMessages.filter((m) => m.type === 'podcast-capture-start')).toHaveLength(2);
    expect(state()).toMatchObject({ method: 'browser', status: 'running' });
    // повторно не перезагружаем — сразу сервер, с причиной в тексте ошибки
    await runner.onBrowserError({ noteId: 'youtube_abcdefghijk', message: 'Страницу нужно перезагрузить.', code: 'RELOAD' });
    expect(state()).toMatchObject({ method: 'server', status: 'failed' });
    expect(state().error?.message).toContain('Через браузер не вышло');
    vi.useRealTimers();
  });
});
