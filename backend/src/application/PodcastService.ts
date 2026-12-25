// Задачи подкаста: MP3, прогресс, хранение файла час.
import { randomUUID } from 'node:crypto';
import { toAppError } from '../domain/errors.js';
import type { ILogger, IVideoInfoProvider, IWorkDirFactory } from '../domain/ports.js';

export interface IPodcastDownloader {
  downloadPodcast(url: string, workDir: string, onProgress?: (percent: number) => void): Promise<string>;
}

export interface PodcastJob {
  id: string;
  videoUrl: string;
  status: 'processing' | 'completed' | 'failed';
  progress: number;
  stage: string;
  title: string;
  duration: number;
  filePath?: string;
  error?: { code: string; message: string };
  createdAt: number;
}

/**
 * Подкаст: вся аудиодорожка видео одним MP3-файлом. Файл хранится во временной папке
 * ttlMs (по умолчанию час), чтобы его можно было скачать ещё раз, потом удаляется.
 */
export class PodcastService {
  private readonly jobs = new Map<string, PodcastJob>();
  private readonly cleanups = new Map<string, () => Promise<void>>();
  private active = 0;
  private readonly waiting: Array<() => void> = [];

  constructor(
    private readonly deps: { info: IVideoInfoProvider; downloader: IPodcastDownloader; workDirs: IWorkDirFactory; logger: ILogger },
    private readonly options: { maxConcurrent: number; ttlMs: number } = { maxConcurrent: 2, ttlMs: 60 * 60 * 1000 },
  ) {}

  start(videoUrl: string): PodcastJob {
    const job: PodcastJob = { id: randomUUID(), videoUrl, status: 'processing', progress: 1, stage: 'В очереди…', title: '', duration: 0, createdAt: Date.now() };
    this.jobs.set(job.id, job);
    void this.run(job);
    return job;
  }

  get(id: string): PodcastJob | null {
    return this.jobs.get(id) ?? null;
  }

  async stop(): Promise<void> {
    await Promise.all([...this.cleanups.values()].map((c) => c().catch(() => undefined)));
    this.cleanups.clear();
  }

  private async slot(): Promise<void> {
    if (this.active < this.options.maxConcurrent) {
      this.active += 1;
      return;
    }
    await new Promise<void>((resolve) => this.waiting.push(resolve));
    this.active += 1;
  }

  private release(): void {
    this.active -= 1;
    this.waiting.shift()?.();
  }

  private async run(job: PodcastJob): Promise<void> {
    await this.slot();
    const dir = await this.deps.workDirs.create(`podcast-${job.id}`);
    this.cleanups.set(job.id, dir.cleanup);
    try {
      Object.assign(job, { stage: 'Узнаём название видео…', progress: 2 });
      const info = await this.deps.info.getInfo(job.videoUrl);
      Object.assign(job, { title: info.title, duration: info.duration, stage: 'Скачиваем аудио…', progress: 5 });
      const file = await this.deps.downloader.downloadPodcast(job.videoUrl, dir.path, (percent) => {
        // 5–90 %: скачивание, остальное — перевод в MP3
        job.progress = Math.max(job.progress, Math.round(5 + percent * 0.85));
        job.stage = percent >= 100 ? 'Сохраняем в MP3…' : 'Скачиваем аудио…';
      });
      Object.assign(job, { filePath: file, status: 'completed', progress: 100, stage: 'Готово' });
      this.deps.logger.info({ job: job.id }, 'podcast ready');
    } catch (error) {
      const appError = toAppError(error);
      Object.assign(job, { status: 'failed', stage: 'Ошибка', error: appError.toJSON() });
      this.deps.logger.warn({ job: job.id, code: appError.code }, 'podcast failed');
    } finally {
      this.release();
    }
    setTimeout(() => {
      this.jobs.delete(job.id);
      void this.cleanups.get(job.id)?.().catch(() => undefined);
      this.cleanups.delete(job.id);
    }, this.options.ttlMs).unref();
  }
}
