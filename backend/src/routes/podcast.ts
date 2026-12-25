// API подкаста: создать, статус, скачать файл.
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import type { FastifyInstance } from 'fastify';
import { parseVideoUrl } from '@shared/videoUrl.js';
import { z } from 'zod';
import type { PodcastService } from '../application/PodcastService.js';
import { AppError } from '../domain/errors.js';

const PodcastBody = z.object({
  videoUrl: z.string().min(1).refine((v) => parseVideoUrl(v) !== null, { message: 'Поддерживаются только ссылки YouTube, Rutube и VK Видео' }),
});

/** Имя файла без запрещённых в Windows/macOS символов. */
export function podcastFileName(title: string): string {
  const clean = title.replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 120);
  return `${clean || 'podcast'}.mp3`;
}

export function podcastRoutes(deps: { podcasts: PodcastService; allowedPlatforms: string[]; jobsPerHour: number }) {
  return async (app: FastifyInstance): Promise<void> => {
    app.post('/api/podcast', { config: { rateLimit: { max: deps.jobsPerHour, timeWindow: '1 hour' } } }, async (request, reply) => {
      const parsed = PodcastBody.safeParse(request.body);
      if (!parsed.success) throw new AppError('INVALID_REQUEST', parsed.error.issues.map((i) => i.message).join('; '));
      const video = parseVideoUrl(parsed.data.videoUrl);
      if (video && !deps.allowedPlatforms.includes(video.platform)) {
        throw new AppError('INVALID_REQUEST', 'Видео с этого сайта этот сервер не обрабатывает.');
      }
      const job = deps.podcasts.start(video?.canonicalUrl ?? parsed.data.videoUrl);
      return reply.code(202).send({ jobId: job.id, status: job.status });
    });

    app.get<{ Params: { jobId: string } }>('/api/podcast/:jobId', async (request) => {
      const job = deps.podcasts.get(request.params.jobId);
      if (!job) throw new AppError('JOB_NOT_FOUND', 'Подкаст не найден (файлы хранятся час). Создайте его заново.');
      return {
        jobId: job.id,
        status: job.status,
        progress: job.progress,
        stage: job.stage,
        title: job.title,
        duration: job.duration,
        ...(job.status === 'completed' ? { fileName: podcastFileName(job.title), fileUrl: `/api/podcast/${job.id}/file` } : {}),
        ...(job.error ? { error: job.error } : {}),
      };
    });

    app.get<{ Params: { jobId: string } }>('/api/podcast/:jobId/file', async (request, reply) => {
      const job = deps.podcasts.get(request.params.jobId);
      if (!job?.filePath) throw new AppError('JOB_NOT_FOUND', 'Файл подкаста не найден (файлы хранятся час). Создайте его заново.');
      const { size } = await stat(job.filePath);
      const name = podcastFileName(job.title);
      return reply
        .header('Content-Type', 'audio/mpeg')
        .header('Content-Length', size)
        .header('Content-Disposition', `attachment; filename="podcast.mp3"; filename*=UTF-8''${encodeURIComponent(name)}`)
        .send(createReadStream(job.filePath));
    });
  };
}
