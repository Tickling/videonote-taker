import { describe, expect, it } from 'vitest';
import type { VideoInfo } from '../../domain/types.js';
import { chooseSubtitleTracks } from './YtDlpAdapter.js';

const info = (patch: Partial<VideoInfo>): VideoInfo => ({ id: 'x', title: 't', duration: 1, language: null, subtitles: {}, automaticCaptions: {}, ...patch });

describe('chooseSubtitleTracks', () => {
  it('prefers manual subtitles in the requested language', () => {
    const tracks = chooseSubtitleTracks(info({ subtitles: { en: [], ru: [] }, automaticCaptions: { 'en-orig': [] } }), 'ru');
    expect(tracks[0]).toEqual({ key: 'ru', auto: false });
  });

  it('prefers original-language auto captions over machine translation', () => {
    const tracks = chooseSubtitleTracks(info({ language: 'en', automaticCaptions: { ru: [], 'en-orig': [], en: [] } }), 'ru');
    expect(tracks[0]).toEqual({ key: 'en-orig', auto: true });
    expect(tracks.map((t) => t.key)).toContain('ru');
  });

  it('ignores live chat and returns nothing when no subtitles exist', () => {
    expect(chooseSubtitleTracks(info({ subtitles: { live_chat: [] } }), 'ru')).toEqual([]);
  });
});

describe('parseProgress', () => {
  it('reads yt-dlp download percentages', async () => {
    const { parseProgress } = await import('./YtDlpAdapter.js');
    const seen: number[] = [];
    parseProgress('[download]   3.4% of 51.20MiB at 2.00MiB/s ETA 00:25\n[download]  42.0% of 51.20MiB', (p) => seen.push(p));
    expect(seen).toEqual([3.4, 42]);
  });
});

describe('YtDlpAdapter: YouTube only through a VPN app', () => {
  it('finds the local VPN proxy, retries through it and remembers it', async () => {
    const { createServer } = await import('node:net');
    const { fileURLToPath } = await import('node:url');
    const { YtDlpAdapter } = await import('./YtDlpAdapter.js');
    const server = createServer((s) => s.destroy());
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', () => r()));
    const port = (server.address() as { port: number }).port;
    const logs: string[] = [];
    const logger = { debug: () => undefined, info: (o: object, m?: string) => logs.push(`${m} ${JSON.stringify(o)}`), warn: () => undefined, error: () => undefined, child: () => logger };
    const ytDlp = new YtDlpAdapter(
      {
        bin: fileURLToPath(new URL('../../../test/fixtures/fake-yt-dlp.mjs', import.meta.url)),
        extraArgs: [],
        useNodeJsRuntime: false,
        proxyCandidates: ['socks5://127.0.0.1:1', `socks5://127.0.0.1:${port}`],
      },
      logger,
    );
    try {
      const info = await ytDlp.getInfo('https://www.youtube.com/watch?v=needproxy1');
      expect(info.id).toBe('needproxy1');
      expect(logs.join()).toContain(`socks5://127.0.0.1:${port}`);
      // второй раз — сразу через найденный прокси
      await expect(ytDlp.getInfo('https://www.youtube.com/watch?v=needproxy2')).resolves.toMatchObject({ id: 'needproxy2' });
    } finally {
      server.close();
    }
  });

  it('without a VPN app the clear network error stays', async () => {
    const { fileURLToPath } = await import('node:url');
    const { YtDlpAdapter } = await import('./YtDlpAdapter.js');
    const logger = { debug: () => undefined, info: () => undefined, warn: () => undefined, error: () => undefined, child: () => logger };
    const ytDlp = new YtDlpAdapter({ bin: fileURLToPath(new URL('../../../test/fixtures/fake-yt-dlp.mjs', import.meta.url)), extraArgs: [], useNodeJsRuntime: false, proxyCandidates: ['socks5://127.0.0.1:1'] }, logger);
    await expect(ytDlp.getInfo('https://www.youtube.com/watch?v=needproxy3')).rejects.toMatchObject({ code: 'NETWORK_ERROR' });
  });
});
