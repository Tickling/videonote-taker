// Подкаст: вся аудиодорожка видео одним файлом.
// Быстро — через локальный сервер (yt-dlp → MP3). Без сервера — запись звука вкладки в реальном времени.
import type { IBackendClient } from '@domain/ports/IBackendClient';
import type { ILogger } from '@domain/ports/ILogger';
import { VideoUrl } from '@domain/valueObjects/VideoUrl';
import { buildConfig } from '@infrastructure/config';
import { podcastKey, type ContentCommand, type OffscreenCommand, type PodcastState, type VideoState } from '@infrastructure/messaging/messages';
import { toErrorPayload } from './taskRunner';
import { ensureOffscreen } from './realtime';

const POLL_MS = 1500;

/** Имя файла без запрещённых в Windows/macOS символов. */
export function safeFileName(title: string, extension: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${clean || 'podcast'}.${extension}`;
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
  'Сервер на вашем компьютере не может открыть YouTube: VPN в браузере работает только для браузера, а сервер — отдельная программа. ' +
  'Что можно сделать: 1) нажмите «Записать звук вкладки» ниже — запись идёт через VPN браузера (в реальном времени); ' +
  '2) включите VPN для всего компьютера (VPN-программа, режим «системный прокси» или TUN) и нажмите «Повторить» — сервер сам найдёт VPN-программу.';

export class PodcastRunner {
  private readonly recordings = new Map<number, { noteId: string; timer: ReturnType<typeof setInterval> }>();

  constructor(
    private readonly backend: IBackendClient,
    private readonly logger: ILogger,
  ) {}

  /** Быстрый путь: сервер скачивает аудио в MP3, расширение сохраняет файл в «Загрузки». */
  async create(params: { url: string; title?: string; tabId?: number }): Promise<string> {
    const noteId = new VideoUrl(params.url).getKey();
    const base = { noteId, method: 'server' as const, ...(params.tabId !== undefined ? { tabId: params.tabId } : {}) };
    await this.set({ ...base, status: 'running', progress: 1, stage: 'Подключаемся к серверу…' });
    void this.runServer(params, base).catch((error: unknown) => this.logger.error('podcast failed', { error: String(error) }));
    return noteId;
  }

  private async runServer(params: { url: string; tabId?: number }, base: Pick<PodcastState, 'noteId' | 'method' | 'tabId'>): Promise<void> {
    const canRecord = params.tabId !== undefined;
    const needServer = (): Promise<void> =>
      this.set({ ...base, status: 'failed', progress: 0, stage: 'Нужен сервер', canRecord, error: { code: 'PODCAST_NEEDS_SERVER', message: NEEDS_SERVER } });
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
          const error = job.error?.code === 'NETWORK_ERROR' ? { code: 'NETWORK_ERROR', message: VPN_ONLY_IN_BROWSER } : (job.error ?? { code: 'PODCAST_FAILED', message: 'Не удалось сделать подкаст.' });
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
