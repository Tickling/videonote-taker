import { renderToStaticMarkup } from 'react-dom/server';
import { beforeAll, describe, expect, it } from 'vitest';
import { VideoType } from '@domain/valueObjects/VideoType';
import type { PodcastState, TaskState } from '@infrastructure/messaging/messages';

beforeAll(() => {
  const area = { get: async () => ({}), set: async () => undefined, remove: async () => undefined };
  (globalThis as unknown as { chrome: unknown }).chrome = { storage: { local: area, session: area, onChanged: { addListener: () => undefined, removeListener: () => undefined } } };
});

async function render(task: TaskState | null, podcast: PodcastState | null, locked = false): Promise<{ summary: string; podcast: string }> {
  const { CreateNoteForm } = await import('./CreateNoteForm');
  const html = renderToStaticMarkup(
    <CreateNoteForm
      videoType={VideoType.AUTO}
      onVideoTypeChange={() => undefined}
      language="ru"
      onLanguageChange={() => undefined}
      onCreate={() => undefined}
      canCreate
      hasNote={false}
      task={task}
      startError={null}
      statusOutside
      mainActions="both"
      podcast={{ state: podcast, onCreate: () => undefined, locked }}
    />,
  );
  const buttons = [...html.matchAll(/<button[^>]*>.*?<\/button>/g)].map((m) => m[0]);
  return { summary: buttons.find((b) => b.includes('Конспект'))!, podcast: buttons.find((b) => b.includes('data-testid="create-podcast"'))! };
}

const PRIMARY = 'from-rose-500';
const running = (status: 'running'): PodcastState => ({ noteId: 'n', status, method: 'server', progress: 2, stage: 'Скачиваем', updatedAt: 0 });

describe('CreateNoteForm: both buttons', () => {
  it('without Pro the podcast button carries a «Pro» badge', async () => {
    expect((await render(null, null, true)).podcast).toContain('data-testid="pro-badge"');
    expect((await render(null, null, false)).podcast).not.toContain('pro-badge');
  });

  it('idle: «Конспект» is the main button', async () => {
    const r = await render(null, null);
    expect(r.summary).toContain(PRIMARY);
    expect(r.podcast).not.toContain(PRIMARY);
  });

  it('podcast in progress: «Подкаст» is highlighted with a spinner and does not look disabled', async () => {
    const r = await render(null, running('running'));
    expect(r.podcast).toContain(PRIMARY);
    expect(r.podcast).toContain('Подкаст…');
    expect(r.podcast).not.toMatch(/\sdisabled=""/);
    expect(r.summary).not.toContain(PRIMARY);
  });

  it('summary in progress: «Конспект» stays highlighted', async () => {
    const task: TaskState = { noteId: 'n', kind: 'create', status: 'running', progress: 5, stage: 'x', updatedAt: 0 };
    const r = await render(task, null);
    expect(r.summary).toContain(PRIMARY);
    expect(r.summary).toContain('Конспект…');
  });

  it('podcast in progress hides the video type icons; idle shows them', async () => {
    const { CreateNoteForm } = await import('./CreateNoteForm');
    const html = (podcast: PodcastState | null): string =>
      renderToStaticMarkup(
        <CreateNoteForm videoType={VideoType.AUTO} onVideoTypeChange={() => undefined} language="ru" onLanguageChange={() => undefined} onCreate={() => undefined} canCreate hasNote={false} task={null} startError={null} statusOutside mainActions="both" podcast={{ state: podcast, onCreate: () => undefined }} />,
      );
    expect(html(null)).toContain('aria-label="Тип видео"');
    expect(html(running('running'))).not.toContain('aria-label="Тип видео"');
  });
});
