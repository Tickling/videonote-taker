// Сквозной тест HTTP API: настоящий Fastify + настоящий код адаптеров,
// поддельный yt-dlp и поддельный OpenAI-совместимый сервер (Groq/Whisper).
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import Fastify, { type FastifyInstance } from 'fastify';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApp } from './app.js';
import { loadEnv } from './config/env.js';

const FAKE_YTDLP = fileURLToPath(new URL('../test/fixtures/fake-yt-dlp.mjs', import.meta.url));
const SUMMARY = {
  shortResume: 'Урок о переменных.',
  ideas: ['Переменные хранят значения'],
  timecodes: [{ text: 'Переменные хранят значения', timestamp: 2 }],
  quotes: [{ text: 'привет всем', timestamp: 0 }],
};

let tmp: string;
let llm: FastifyInstance;
let app: FastifyInstance;
const llmCalls: Array<{ path: string; auth: string | undefined }> = [];

async function waitForJob(jobId: string): Promise<Record<string, unknown>> {
  for (let i = 0; i < 200; i += 1) {
    const res = await app.inject({ method: 'GET', url: `/api/jobs/${jobId}` });
    const body = res.json() as { status: string };
    if (body.status === 'completed' || body.status === 'failed') return body;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error('job timeout');
}

beforeAll(async () => {
  tmp = mkdtempSync(join(tmpdir(), 'vnt-test-'));
  const audio = join(tmp, 'tone.mp3');
  execFileSync('ffmpeg', ['-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-ac', '1', '-b:a', '32k', audio]);
  process.env['FAKE_AUDIO_FILE'] = audio;

  llm = Fastify();
  llm.addContentTypeParser(/^multipart\/form-data/, { parseAs: 'buffer' }, (_r, body, done) => done(null, body));
  llm.post('/chat/completions', async (req) => {
    llmCalls.push({ path: 'chat', auth: req.headers.authorization });
    return { id: 'x', object: 'chat.completion', created: 0, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: JSON.stringify(SUMMARY) } }] };
  });
  llm.post('/audio/transcriptions', async (req) => {
    llmCalls.push({ path: 'whisper', auth: req.headers.authorization });
    return { text: 'речь', language: 'russian', duration: 2, segments: [{ id: 0, start: 0, end: 2, text: ' Распознанная речь', avg_logprob: -0.1, no_speech_prob: 0.01 }, { id: 1, start: 2, end: 2.5, text: 'Продолжение следует...', no_speech_prob: 0.01 }] };
  });
  const llmUrl = await llm.listen({ port: 0, host: '127.0.0.1' });

  app = await buildApp(
    loadEnv({
      NODE_ENV: 'test',
      LOG_LEVEL: 'silent',
      DATABASE_PATH: join(tmp, 'db.sqlite'),
      TMP_DIR: join(tmp, 'work'),
      YTDLP_PATH: FAKE_YTDLP,
      GROQ_BASE_URL: llmUrl,
      OPENAI_BASE_URL: llmUrl,
    }),
  );
});

afterAll(async () => {
  await app?.close();
  await llm?.close();
  rmSync(tmp, { recursive: true, force: true });
});

describe('HTTP API', () => {
  it('reports health with tool availability', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ ok: true, ytDlp: true, ytDlpVersion: '2099.01.01', localWhisper: false });
  });

  it('validates the request', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/transcribe-by-url', payload: { videoUrl: 'https://example.com/v' } });
    expect(res.statusCode).toBe(400);
    expect(res.json()).toEqual({ error: { code: 'INVALID_REQUEST', message: expect.stringContaining('YouTube') } });
  });

  it('extracts free subtitles and generates a Groq summary (key from header)', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/transcribe-by-url',
      headers: { 'x-groq-api-key': 'gsk_test' },
      payload: { videoUrl: 'https://youtu.be/lesson0001', language: 'ru', videoType: 'educational', generateSummary: true },
    });
    expect(res.statusCode).toBe(202);
    const { jobId, status, estimatedTime } = res.json() as { jobId: string; status: string; estimatedTime: number };
    expect(status).toBe('processing');
    expect(estimatedTime).toBeGreaterThan(0);

    const job = (await waitForJob(jobId)) as { status: string; progress: number; result: { title: string; transcript: { source: string; segments: Array<{ text: string }> }; summary: { markdown: string; provider: string; keyPoints: unknown[] } } };
    expect(job.status).toBe('completed');
    expect(job.progress).toBe(100);
    expect(job.result.title).toBe('Тестовое видео lesson0001');
    expect(job.result.transcript.source).toBe('subtitles');
    expect(job.result.transcript.segments.map((s) => s.text)).toEqual(['привет всем это', 'урок про переменные', 'x = 1 & y = 2']);
    expect(job.result.summary.provider).toBe('groq');
    expect(job.result.summary.markdown).toContain('## Таймкоды');
    expect(job.result.summary.markdown).toContain('## Главные мысли и идеи');
    expect(llmCalls.at(-1)).toEqual({ path: 'chat', auth: 'Bearer gsk_test' });
  });

  it('falls back to Whisper (with chunk filtering) when there are no subtitles', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/transcribe-by-url',
      headers: { 'x-openai-api-key': 'sk-test' },
      payload: { videoUrl: 'https://www.youtube.com/watch?v=nosubs00001', transcriptionMode: 'auto' },
    });
    const job = (await waitForJob((res.json() as { jobId: string }).jobId)) as { status: string; result: { transcript: { source: string; segments: Array<{ text: string }> } } };
    expect(job.status).toBe('completed');
    expect(job.result.transcript.source).toBe('whisper');
    expect(job.result.transcript.segments.map((s) => s.text)).toEqual(['Распознанная речь']);
    expect(llmCalls.at(-1)).toEqual({ path: 'whisper', auth: 'Bearer sk-test' });
  });

  it('reports missing subtitles, private and removed videos with clear codes', async () => {
    const cases: Array<[string, string, string]> = [
      ['https://www.youtube.com/watch?v=nosubs00002', 'subtitles', 'SUBTITLES_NOT_FOUND'],
      ['https://www.youtube.com/watch?v=private0001', 'auto', 'VIDEO_PRIVATE'],
      ['https://www.youtube.com/watch?v=removed0001', 'auto', 'VIDEO_UNAVAILABLE'],
      ['https://www.youtube.com/watch?v=netfail0001', 'auto', 'NETWORK_ERROR'],
    ];
    for (const [videoUrl, transcriptionMode, code] of cases) {
      const res = await app.inject({ method: 'POST', url: '/api/transcribe-by-url', payload: { videoUrl, transcriptionMode } });
      const job = (await waitForJob((res.json() as { jobId: string }).jobId)) as { status: string; error: { code: string; message: string } };
      expect(job.status).toBe('failed');
      expect(job.error.code).toBe(code);
      expect(job.error.message.length).toBeGreaterThan(10);
    }
  });

  it('rate-limits jobs per IP', async () => {
    const limited = await buildApp(
      loadEnv({ NODE_ENV: 'test', LOG_LEVEL: 'silent', DATABASE_PATH: join(tmp, 'rl.sqlite'), TMP_DIR: join(tmp, 'rl'), YTDLP_PATH: FAKE_YTDLP, JOBS_PER_HOUR_PER_IP: '2', ALLOWED_PLATFORMS: 'rutube,vk_video' }),
    );
    const post = (videoUrl: string) => limited.inject({ method: 'POST', url: '/api/transcribe-by-url', payload: { videoUrl } });
    const youtube = await post('https://youtu.be/lesson0001');
    expect(youtube.statusCode).toBe(400);
    expect(youtube.json()).toMatchObject({ error: { message: expect.stringContaining('прямо в браузере') } });
    // лимит 2 в час: YouTube-отказ — 1-й запрос, Rutube — 2-й, следующий — 429
    expect((await post('https://rutube.ru/video/c6cc4d620b1d4338901770a44b3e82f4/')).statusCode).toBe(202);
    const limitedRes = await post('https://rutube.ru/video/c6cc4d620b1d4338901770a44b3e82f4/');
    expect(limitedRes.statusCode).toBe(429);
    expect(limitedRes.json()).toMatchObject({ error: { code: 'RATE_LIMITED' } });
    await new Promise((r) => setTimeout(r, 300));
    await limited.close();
  });

  it('returns 404 for unknown jobs', async () => {
    const res = await app.inject({ method: 'GET', url: '/api/jobs/does-not-exist' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'JOB_NOT_FOUND' } });
  });

  it('transcribes a real-time chunk with offset via Whisper', async () => {
    const res = await app.inject({
      method: 'POST',
      url: '/api/transcribe-chunk?start=60&language=ru&mode=whisper',
      headers: { 'content-type': 'audio/webm', 'x-openai-api-key': 'sk-test' },
      payload: Buffer.from('fake-webm-audio'),
    });
    expect(res.statusCode).toBe(200);
    const { segments } = res.json() as { segments: Array<{ start: number; text: string }> };
    expect(segments).toEqual([expect.objectContaining({ start: 60, text: 'Распознанная речь' })]);
  });

  it('rejects chunks without a key or local whisper', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/transcribe-chunk?mode=local_whisper', headers: { 'content-type': 'audio/webm' }, payload: Buffer.from('x') });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ error: { code: 'LOCAL_WHISPER_NOT_CONFIGURED' } });
  });

  it('makes a podcast: the whole audio track as a downloadable MP3', async () => {
    const res = await app.inject({ method: 'POST', url: '/api/podcast', payload: { videoUrl: 'https://youtu.be/lesson0001' } });
    expect(res.statusCode).toBe(202);
    const { jobId } = res.json() as { jobId: string };
    let status: Record<string, unknown> = {};
    for (let i = 0; i < 200; i += 1) {
      status = (await app.inject({ method: 'GET', url: `/api/podcast/${jobId}` })).json() as Record<string, unknown>;
      if (status['status'] !== 'processing') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(status).toMatchObject({ status: 'completed', progress: 100, title: 'Тестовое видео lesson0001', fileName: 'Тестовое видео lesson0001.mp3' });
    const file = await app.inject({ method: 'GET', url: status['fileUrl'] as string });
    expect(file.statusCode).toBe(200);
    expect(file.headers['content-type']).toBe('audio/mpeg');
    expect(String(file.headers['content-disposition'])).toContain(encodeURIComponent('Тестовое видео lesson0001.mp3'));
    expect(file.rawPayload.length).toBeGreaterThan(1000);
  });

  it('podcast: a private video gives a clear error', async () => {
    const { jobId } = (await app.inject({ method: 'POST', url: '/api/podcast', payload: { videoUrl: 'https://www.youtube.com/watch?v=private001' } })).json() as { jobId: string };
    let status: Record<string, unknown> = {};
    for (let i = 0; i < 200; i += 1) {
      status = (await app.inject({ method: 'GET', url: `/api/podcast/${jobId}` })).json() as Record<string, unknown>;
      if (status['status'] !== 'processing') break;
      await new Promise((r) => setTimeout(r, 50));
    }
    expect(status).toMatchObject({ status: 'failed', error: { code: 'VIDEO_PRIVATE' } });
  });
});
