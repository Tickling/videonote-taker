// Подкаст: вся аудиодорожка видео одним файлом.
// 1) На вкладке YouTube — через браузер: плеер сам скачивает звук (через VPN браузера), мы его сохраняем.
// 2) Иначе или если не вышло — через локальный сервер (yt-dlp → MP3; системный VPN сервер находит сам).
// 3) Без сервера — запись звука вкладки в реальном времени.
import type { IBackendClient } from '@domain/ports/IBackendClient';
import type { ILogger } from '@domain/ports/ILogger';
import { VideoPlatform } from '@domain/valueObjects/VideoPlatform';
import { VideoUrl } from '@domain/valueObjects/VideoUrl';
import { buildConfig } from '@infrastructure/config';
import { podcastKey, type ContentCommand, type OffscreenCommand, type PodcastState, type VideoState } from '@infrastructure/messaging/messages';
import { toErrorPayload } from './taskRunner';
import { ensureOffscreen } from './realtime';

const POLL_MS = 1500;
/** Если плеер за это время не отдал ни байта звука — переходим на сервер. */
export const BROWSER_START_TIMEOUT_MS = 30_000;
/** Звук перестал поступать дольше этого — тоже переходим на сервер. */
export const BROWSER_STALL_TIMEOUT_MS = 60_000;

type Params = { url: string; title?: string; tabId?: number };

interface BrowserJob {
  params: Params & { tabId: number };
  reloaded: boolean;
  started: number;
  bytes: number;
  lastChange: number;
  watchdog: ReturnType<typeof setInterval>;
}

/** Имя файла без запрещённых в Windows/macOS символов. */
export function safeFileName(title: string, extension: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${clean || 'podcast'}.${extension}`;
}

function lowerFirst(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds));
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${m}:${sec}`;
}

const NEEDS_SERVER = buildConfig.storeBuild
  ? 'Быстрый подкаст в этой версии недоступен. Можно записать звук вкладки: видео проиграется с начала до конца, запись идёт в реальном времени.'
  : 'Быстрый подкаст делает локальный сервер VideoNote, а он не запущен. Запустите start-backend из папки программы и нажмите «Повторить» — или запишите звук вкладки: видео проиграется с начала до конца, запись идёт в реальном времени.';

/** Сервер — отдельная программа: VPN-расширение браузера на неё не действует. */
export const VPN_ONLY_IN_BROWSER =
  'VPN включён только в браузере — сервер через него YouTube не видит. Нажмите оранжевую кнопку «Записать звук вкладки» ниже: звук запишется через VPN браузера. ' +
  'Видео проиграется с начала до конца (займёт столько же, сколько длится видео), пауза не нужна. ' +
  'Другой вариант — VPN-программа для всего компьютера (режим «системный прокси» или TUN): тогда «Повторить», и сервер сам её найдёт.';

/** Перезагрузить вкладку и дождаться, пока страница загрузится (плюс пара секунд на запуск плеера). */
async function reloadTab(tabId: number): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const timeout = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      reject(new Error('timeout'));
    }, 30_000);
    const listener = (id: number, info: { status?: string }): void => {
      if (id !== tabId || info.status !== 'complete') return;
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    };
    chrome.tabs.onUpdated.addListener(listener);
    chrome.tabs.reload(tabId).catch((error: unknown) => {
      clearTimeout(timeout);
      chrome.tabs.onUpdated.removeListener(listener);
      reject(error instanceof Error ? error : new Error(String(error)));
    });
  });
  await new Promise((r) => setTimeout(r, 2500));
}

export class PodcastRunner {
  private readonly recordings = new Map<number, { noteId: string; timer: ReturnType<typeof setInterval> }>();
  private readonly browserJobs = new Map<string, BrowserJob>();

  constructor(
    private readonly backend: IBackendClient,
    private readonly logger: ILogger,
  ) {}

  /** На вкладке YouTube — через браузер, иначе через сервер. */
  async create(params: Params): Promise<string> {
    const url = new VideoUrl(params.url);
    const noteId = url.getKey();
    const tab = params.tabId !== undefined ? { tabId: params.tabId } : {};
    if (params.tabId !== undefined && !buildConfig.storeBuild && url.getPlatform() === VideoPlatform.YOUTUBE) {
      const started = await this.startBrowser({ ...params, tabId: params.tabId }, noteId);
      if (started) return noteId;
    }
    const base = { noteId, method: 'server' as const, ...tab };
    await this.set({ ...base, status: 'running', progress: 1, stage: 'Подключаемся к серверу…' });
    void this.runServer(params, base).catch((error: unknown) => this.logger.error('podcast failed', { error: String(error) }));
    return noteId;
  }

  private async startBrowser(params: Params & { tabId: number }, noteId: string, reloaded = false): Promise<boolean> {
    this.dropBrowserJob(noteId);
    const fileBase = safeFileName(params.title ?? 'podcast', 'x').slice(0, -2);
    const ok = await chrome.tabs.sendMessage(params.tabId, { type: 'podcast-capture-start', noteId, fileBase } satisfies ContentCommand).catch(() => false);
    if (ok !== true) return false;
    const now = Date.now();
    const job: BrowserJob = { params, reloaded, started: now, bytes: 0, lastChange: now, watchdog: setInterval(() => void this.checkBrowser(noteId), 5000) };
    this.browserJobs.set(noteId, job);
    await this.set({ noteId, method: 'browser', tabId: params.tabId, status: 'running', progress: 1, stage: 'Скачиваем звук через браузер…' });
    return true;
  }

  private async checkBrowser(noteId: string): Promise<void> {
    const job = this.browserJobs.get(noteId);
    if (!job) return;
    const idle = Date.now() - job.lastChange;
    if (job.bytes === 0 && idle > BROWSER_START_TIMEOUT_MS) await this.browserToServer(noteId, 'плеер не начал отдавать звук');
    else if (job.bytes > 0 && idle > BROWSER_STALL_TIMEOUT_MS) await this.browserToServer(noteId, 'звук перестал поступать');
  }

  private dropBrowserJob(noteId: string): BrowserJob | undefined {
    const job = this.browserJobs.get(noteId);
    if (job) clearInterval(job.watchdog);
    this.browserJobs.delete(noteId);
    return job;
  }

  /** Браузерный способ не сработал — тот же подкаст через сервер. */
  private async browserToServer(noteId: string, reason: string, known?: BrowserJob): Promise<void> {
    const job = this.dropBrowserJob(noteId) ?? known;
    if (!job) return;
    this.logger.warn('browser podcast failed, falling back to server', { reason });
    void chrome.tabs.sendMessage(job.params.tabId, { type: 'podcast-capture-stop', noteId } satisfies ContentCommand).catch(() => undefined);
    const base = { noteId, method: 'server' as const, tabId: job.params.tabId };
    await this.set({ ...base, status: 'running', progress: 1, stage: `Через браузер не вышло (${reason}) — пробуем через сервер…` });
    await this.runServer(job.params, base, reason);
  }

  async onBrowserProgress(event: { noteId: string; currentTime: number; duration: number; bytes: number }): Promise<void> {
    const job = this.browserJobs.get(event.noteId);
    if (!job) return;
    if (event.bytes > job.bytes) {
      job.bytes = event.bytes;
      job.lastChange = Date.now();
    }
    const progress = event.duration > 0 ? Math.min(99, Math.max(1, (event.currentTime / event.duration) * 100)) : 1;
    const elapsed = (Date.now() - job.started) / 1000;
    const eta = progress > 3 && event.duration > 0 ? Math.round((elapsed * (100 - progress)) / progress) : undefined;
    const mb = (event.bytes / 1024 / 1024).toFixed(1);
    await this.set({
      noteId: event.noteId,
      method: 'browser',
      tabId: job.params.tabId,
      status: 'running',
      progress,
      stage: event.duration > 0 ? `Скачиваем звук через браузер: ${clock(event.currentTime)} из ${clock(event.duration)} · ${mb} МБ` : 'Скачиваем звук через браузер…',
      ...(eta !== undefined ? { etaSeconds: eta } : {}),
    });
  }

  async onBrowserDone(event: { noteId: string; fileName: string; size: number }): Promise<void> {
    const job = this.dropBrowserJob(event.noteId);
    if (!job) return;
    const downloadId = await this.findDownload(event.fileName);
    await this.set({ noteId: event.noteId, method: 'browser', tabId: job.params.tabId, status: 'completed', progress: 100, stage: 'Готово', fileName: event.fileName, ...(downloadId !== undefined ? { downloadId } : {}) });
  }

  async onBrowserError(event: { noteId: string; message: string; code?: string }): Promise<void> {
    const job = this.browserJobs.get(event.noteId);
    if (!job) return;
    if (event.code === 'RELOAD' && !job.reloaded) {
      // Вкладка открыта до установки/обновления расширения — перезагружаем её и начинаем заново
      this.dropBrowserJob(event.noteId);
      await this.set({ noteId: event.noteId, method: 'browser', tabId: job.params.tabId, status: 'running', progress: 1, stage: 'Перезагружаем страницу YouTube…' });
      try {
        await reloadTab(job.params.tabId);
        if (await this.startBrowser(job.params, event.noteId, true)) return;
      } catch (error) {
        this.logger.warn('tab reload failed', { error: String(error) });
      }
      await this.browserToServer(event.noteId, 'страница YouTube не перезагрузилась', job);
      return;
    }
    await this.browserToServer(event.noteId, lowerFirst(event.message.replace(/[.!]$/, '')));
  }

  /** Файл сохранила сама страница — находим его в загрузках, чтобы работала «Показать в папке». */
  private async findDownload(fileName: string): Promise<number | undefined> {
    const stem = fileName.replace(/\.[^.]+$/, '');
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const items = await chrome.downloads.search({ orderBy: ['-startTime'], limit: 10 }).catch(() => []);
      const found = items.find((item) => (item.filename.split(/[\\/]/).pop() ?? '').startsWith(stem));
      if (found) return found.id;
      await new Promise((r) => setTimeout(r, 400));
    }
    return undefined;
  }

  private async runServer(params: Params, base: Pick<PodcastState, 'noteId' | 'method' | 'tabId'>, browserReason?: string): Promise<void> {
    const canRecord = params.tabId !== undefined;
    const prefix = browserReason ? `Через браузер не вышло: ${browserReason}. ` : '';
    const needServer = (): Promise<void> =>
      this.set({ ...base, status: 'failed', progress: 0, stage: 'Нужен сервер', canRecord, error: { code: 'PODCAST_NEEDS_SERVER', message: prefix + NEEDS_SERVER } });
    if (buildConfig.storeBuild) return needServer();
    try {
      await this.backend.health();
    } catch {
      return needServer();
    }
    try {
      const { jobId } = await this.backend.startPodcast(params.url);
      const started = Date.now();
      for (;;) {
        await new Promise((r) => setTimeout(r, POLL_MS));
        const job = await this.backend.getPodcastStatus(jobId);
        if (job.status === 'failed') {
          const error = job.error?.code === 'NETWORK_ERROR' ? { code: 'NETWORK_ERROR', message: VPN_ONLY_IN_BROWSER + (prefix ? ` (${prefix.trim()})` : '') } : (job.error ?? { code: 'PODCAST_FAILED', message: prefix + 'Не удалось сделать подкаст.' });
          await this.set({ ...base, status: 'failed', progress: 0, stage: 'Ошибка', canRecord, error });
          return;
        }
        if (job.status === 'completed' && job.fileUrl) {
          const fileName = job.fileName ?? safeFileName(job.title, 'mp3');
          const downloadId = await chrome.downloads.download({ url: await this.backend.absoluteUrl(job.fileUrl), filename: fileName, conflictAction: 'uniquify' });
          await this.set({ ...base, status: 'completed', progress: 100, stage: 'Готово', fileName, downloadId, serverJobId: jobId });
          return;
        }
        const elapsed = (Date.now() - started) / 1000;
        const eta = job.progress > 8 ? Math.round((elapsed * (100 - job.progress)) / job.progress) : undefined;
        await this.set({ ...base, status: 'running', progress: Math.max(1, job.progress), stage: job.stage, ...(eta !== undefined ? { etaSeconds: eta } : {}) });
      }
    } catch (error) {
      await this.set({ ...base, status: 'failed', progress: 0, stage: 'Ошибка', canRecord, error: toErrorPayload(error) });
    }
  }

  /** Скачать готовый файл ещё раз (сервер хранит его час), иначе — сделать заново. */
  async downloadAgain(noteId: string): Promise<void> {
    const state = (await chrome.storage.local.get(podcastKey(noteId)))[podcastKey(noteId)] as PodcastState | undefined;
    if (state?.method === 'browser' && state.tabId !== undefined) {
      const ok = await chrome.tabs.sendMessage(state.tabId, { type: 'podcast-capture-download-again', noteId } satisfies ContentCommand).catch(() => false);
      if (ok === true) {
        const downloadId = state.fileName ? await this.findDownload(state.fileName) : undefined;
        await this.set({ ...state, ...(downloadId !== undefined ? { downloadId } : {}) });
        return;
      }
    }
    if (state?.serverJobId) {
      try {
        const job = await this.backend.getPodcastStatus(state.serverJobId);
        if (job.status === 'completed' && job.fileUrl) {
          const downloadId = await chrome.downloads.download({ url: await this.backend.absoluteUrl(job.fileUrl), filename: state.fileName ?? safeFileName(job.title, 'mp3'), conflictAction: 'uniquify' });
          await this.set({ ...state, downloadId });
          return;
        }
      } catch {
        // файл устарел — ниже предложим сделать заново
      }
    }
    if (state) await this.set({ ...state, status: 'failed', progress: 0, stage: 'Файл устарел', error: { code: 'PODCAST_EXPIRED', message: 'Файл на сервере хранится час и уже удалён. Нажмите «Повторить», чтобы сделать подкаст заново.' } });
  }

  /** Без сервера: видео проигрывается с начала, звук вкладки записывается в файл .webm. */
  async startRecording(params: { tabId: number; url: string; title?: string }): Promise<string> {
    const noteId = new VideoUrl(params.url).getKey();
    const fileName = safeFileName(params.title ?? 'podcast', 'webm');
    const base = { noteId, method: 'recording' as const, tabId: params.tabId, fileName };
    try {
      const streamId = await chrome.tabCapture.getMediaStreamId({ targetTabId: params.tabId });
      await ensureOffscreen();
      await chrome.runtime.sendMessage({ target: 'offscreen', type: 'start-full-recording', tabId: params.tabId, streamId, noteId, fileName } satisfies OffscreenCommand);
      await chrome.tabs.sendMessage(params.tabId, { type: 'podcast-play-from-start' } satisfies ContentCommand);
    } catch (error) {
      await this.set({
        ...base,
        status: 'failed',
        progress: 0,
        stage: 'Ошибка',
        error: { code: 'PODCAST_RECORD_FAILED', message: `Не удалось записать звук вкладки: ${error instanceof Error ? error.message : String(error)}. Откройте окно расширения прямо на вкладке с видео и попробуйте ещё раз.` },
      });
      return noteId;
    }
    await this.set({ ...base, status: 'recording', progress: 0, stage: 'Записываем звук…' });
    const timer = setInterval(() => void this.tick(params.tabId, base), 2000);
    this.recordings.set(params.tabId, { noteId, timer });
    return noteId;
  }

  private async tick(tabId: number, base: Pick<PodcastState, 'noteId' | 'method' | 'tabId' | 'fileName'>): Promise<void> {
    const state = (await chrome.tabs.sendMessage(tabId, { type: 'get-video-state' } satisfies ContentCommand).catch(() => null)) as VideoState | null;
    if (!state || !this.recordings.has(tabId)) return;
    const progress = state.duration > 0 ? Math.min(99, (state.currentTime / state.duration) * 100) : 0;
    await this.set({
      ...base,
      status: 'recording',
      progress,
      stage: state.paused ? `Пауза — нажмите «Воспроизвести» на видео · ${clock(state.currentTime)} из ${clock(state.duration)}` : `Записываем звук: ${clock(state.currentTime)} из ${clock(state.duration)}`,
      ...(state.duration > 0 ? { etaSeconds: Math.round(state.duration - state.currentTime) } : {}),
    });
  }

  async stopRecording(tabId: number): Promise<void> {
    const rec = this.recordings.get(tabId);
    if (rec) clearInterval(rec.timer);
    this.recordings.delete(tabId);
    await chrome.runtime.sendMessage({ target: 'offscreen', type: 'stop-full-recording', tabId } satisfies OffscreenCommand).catch(() => undefined);
  }

  /** Видео доиграло до конца — запись останавливается сама. */
  async onVideoEnded(tabId: number | undefined): Promise<void> {
    if (tabId !== undefined && this.recordings.has(tabId)) await this.stopRecording(tabId);
  }

  async onRecorded(event: { tabId: number; noteId: string; url: string; fileName: string; size: number }): Promise<void> {
    const rec = this.recordings.get(event.tabId);
    if (rec) clearInterval(rec.timer);
    this.recordings.delete(event.tabId);
    const base = { noteId: event.noteId, method: 'recording' as const, tabId: event.tabId, fileName: event.fileName };
    if (event.size === 0) {
      await this.set({ ...base, status: 'failed', progress: 0, stage: 'Ошибка', error: { code: 'PODCAST_RECORD_FAILED', message: 'Запись пустая: звук вкладки не поступал. Проверьте, что видео играет со звуком.' } });
      return;
    }
    try {
      const downloadId = await chrome.downloads.download({ url: event.url, filename: event.fileName, conflictAction: 'uniquify' });
      await this.set({ ...base, status: 'completed', progress: 100, stage: 'Готово', downloadId });
    } catch (error) {
      await this.set({ ...base, status: 'failed', progress: 0, stage: 'Ошибка', error: toErrorPayload(error) });
    }
  }

  async onRecordError(event: { tabId: number; noteId: string; message: string }): Promise<void> {
    const rec = this.recordings.get(event.tabId);
    if (rec) clearInterval(rec.timer);
    this.recordings.delete(event.tabId);
    await this.set({ noteId: event.noteId, method: 'recording', status: 'failed', progress: 0, stage: 'Ошибка', error: { code: 'PODCAST_RECORD_FAILED', message: event.message } });
  }

  private async set(state: Omit<PodcastState, 'updatedAt'>): Promise<void> {
    await chrome.storage.local.set({ [podcastKey(state.noteId)]: { ...state, updatedAt: Date.now() } satisfies PodcastState });
  }
}
