import { describe, expect, it } from 'vitest';
import { buildDetectTypePrompt, detectVideoType, guessTypeFromTitle, parseDetectedType, sampleTranscript } from './detectType';
import type { ChatPrompt } from './prompts';
import { buildMergePrompt, buildSummaryPrompt } from './prompts';
import { emptySummary, parseSummary } from './summaryContract';
import { buildSummarySections } from './summaryLayout';
import { MERGE_GROUP_SIZE, summarizeTranscript, topicsToMarkdown } from './summarize';

const isDetect = (p: ChatPrompt): boolean => p.system.startsWith('Ты определяешь жанр видео');
const isMerge = (p: ChatPrompt): boolean => /(^|\n)Часть 1[ :(]/.test(p.user);

describe('автоопределение типа видео', () => {
  it('разбирает ответ модели и отбрасывает неизвестные типы', () => {
    expect(parseDetectedType('{"type":"Interview","reason":"беседа"}')).toBe('interview');
    expect(parseDetectedType('```json\n{"type":"movie"}\n```')).toBe('movie');
    expect(parseDetectedType('{"type":"podcast"}')).toBeNull();
    expect(parseDetectedType('не json')).toBeNull();
  });

  it('отправляет модели только начало, середину и конец длинного транскрипта', () => {
    const segments = Array.from({ length: 2000 }, (_, i) => ({ start: i, text: `слово${i}` }));
    const sample = sampleTranscript(segments, 300);
    expect(sample).toContain('[Начало]');
    expect(sample).toContain('[Середина]');
    expect(sample).toContain('[Конец]');
    expect(sample.length).toBeLessThan(1100);
    const prompt = buildDetectTypePrompt({ segments, title: 'Нефтяная игла' });
    expect(prompt.user).toContain('Название: Нефтяная игла');
  });

  it('при сбое модели угадывает по названию, иначе — обучающее', async () => {
    const broken = async (): Promise<string> => 'не знаю';
    expect(await detectVideoType(broken, { segments: [], title: 'Большое интервью с режиссёром' })).toBe('interview');
    expect(await detectVideoType(broken, { segments: [], title: 'Что-то непонятное' })).toBe('educational');
    const failing = async (): Promise<string> => {
      throw Object.assign(new Error('timeout'), { status: 500 });
    };
    expect(await detectVideoType(failing, { segments: [], title: 'Мой влог из Парижа' })).toBe('entertainment');
    const badKey = async (): Promise<string> => {
      throw Object.assign(new Error('invalid key'), { status: 401 });
    };
    await expect(detectVideoType(badKey, { segments: [] })).rejects.toThrow('invalid key');
  });

  it('угадывает тип по названию', () => {
    expect(guessTypeFromTitle('Матрица (фильм, 1999)')).toBe('movie');
    expect(guessTypeFromTitle('Подкаст о дизайне')).toBe('interview');
    expect(guessTypeFromTitle('Урок 5. Циклы в Python')).toBe('educational');
    expect(guessTypeFromTitle(undefined)).toBeNull();
  });

  it('«Авто»: сначала определяет тип, затем пишет конспект по нему', async () => {
    const prompts: ChatPrompt[] = [];
    const result = await summarizeTranscript(
      async (p) => {
        prompts.push(p);
        if (isDetect(p)) return '{"type":"interview"}';
        return JSON.stringify({ shortResume: 'S', ideas: ['**Ключ** идея'], conclusions: ['вывод'] });
      },
      { segments: [{ start: 0, text: 'Добрый день, у нас в гостях…' }], videoType: 'auto', language: 'ru', maxCharsPerRequest: 10_000 },
    );
    expect(prompts).toHaveLength(2);
    expect(prompts[1]?.system).toContain('ИНТЕРВЬЮ');
    expect(result.videoType).toBe('interview');
    expect(result.autoDetected).toBe(true);
  });

  it('явно выбранный тип не определяется повторно', async () => {
    const prompts: ChatPrompt[] = [];
    const result = await summarizeTranscript(
      async (p) => {
        prompts.push(p);
        return '{"shortResume":"S"}';
      },
      { segments: [{ start: 0, text: 'текст' }], videoType: 'movie', language: 'ru', maxCharsPerRequest: 10_000 },
    );
    expect(prompts.some(isDetect)).toBe(false);
    expect(result).toMatchObject({ videoType: 'movie', autoDetected: false });
  });
});

describe('читаемый конспект', () => {
  it('промпт просит короткие абзацы, жирное главное и без рекламы', () => {
    const { system } = buildSummaryPrompt({ videoType: 'educational', language: 'ru', transcript: '[00:00] x' });
    expect(system).toContain('короткими абзацами');
    expect(system).toContain('**жирным**');
    expect(system).toContain('рекламные интеграции');
    expect(system).toContain('"topics"');
    const part = buildSummaryPrompt({ videoType: 'educational', language: 'ru', transcript: '[00:00] x', part: { index: 0, total: 3 } });
    expect(part.system).toContain('"topic"');
    expect(part.system).not.toContain('"topics"');
  });

  it('разбирает темы короткого видео и сворачивает их в Markdown', async () => {
    const answer = JSON.stringify({
      shortResume: 'Абзац один.\n\nАбзац **два**.',
      ideas: ['**Нефть** — стратегический ресурс'],
      topics: [
        { title: 'Керосин вместо китового жира', timestamp: 65, text: '**Геснер** получил керосин.' },
        { title: 'Рокфеллер', timestamp: '1:02:03', text: 'Монополия **Standard Oil**.' },
      ],
    });
    expect(parseSummary(answer).topics).toEqual([
      { title: 'Керосин вместо китового жира', timestamp: 65, text: '**Геснер** получил керосин.' },
      { title: 'Рокфеллер', timestamp: 3723, text: 'Монополия **Standard Oil**.' },
    ]);
    const result = await summarizeTranscript(async () => answer, { segments: [{ start: 0, text: 'x' }], videoType: 'educational', language: 'ru', maxCharsPerRequest: 10_000 });
    expect(result.detailedNotes).toBe('### [01:05] Керосин вместо китового жира\n\n**Геснер** получил керосин.\n\n### [1:02:03] Рокфеллер\n\nМонополия **Standard Oil**.');
  });

  it('длинное видео: каждая часть — отдельная тема с временем начала, а не сплошной абзац', async () => {
    const segments = Array.from({ length: 6 }, (_, i) => ({ start: i * 600, text: 'слово '.repeat(40) }));
    let n = 0;
    const result = await summarizeTranscript(
      async (p) => {
        if (isMerge(p)) return JSON.stringify({ shortResume: 'Общий **итог**.', ideas: ['идея'] });
        n += 1;
        return JSON.stringify({ topic: `Тема ${n}`, shortResume: `Суть **части ${n}**.`, timecodes: [{ text: 'm', timestamp: n }] });
      },
      { segments, videoType: 'educational', language: 'ru', maxCharsPerRequest: 300 },
    );
    expect(result.shortResume).toBe('Общий **итог**.');
    expect(result.topics.map((t) => t.title)).toEqual(['Тема 1', 'Тема 2', 'Тема 3', 'Тема 4', 'Тема 5', 'Тема 6']);
    expect(result.topics.map((t) => t.timestamp)).toEqual([0, 600, 1200, 1800, 2400, 3000]);
    expect(result.detailedNotes).toContain('### [10:00] Тема 2\n\nСуть **части 2**.');
  });

  it('много частей объединяются группами, чтобы не упереться в лимит', async () => {
    const parts = MERGE_GROUP_SIZE * 3 + 2;
    const segments = Array.from({ length: parts }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) }));
    const merges: ChatPrompt[] = [];
    let n = 0;
    const result = await summarizeTranscript(
      async (p) => {
        if (isMerge(p)) {
          merges.push(p);
          return JSON.stringify({ shortResume: `свод ${merges.length}`, ideas: [`идея ${merges.length}`] });
        }
        n += 1;
        return JSON.stringify({ topic: `Тема ${n}`, shortResume: `часть ${n}` });
      },
      { segments, videoType: 'educational', language: 'ru', maxCharsPerRequest: 300 },
    );
    // 20 частей → 4 промежуточных объединения → 1 итоговое
    expect(merges).toHaveLength(5);
    for (const m of merges) expect(m.user.split(/\n\n/).length).toBeLessThanOrEqual(MERGE_GROUP_SIZE);
    expect(merges[0]?.system).not.toContain('"furtherReading"');
    expect(merges[4]?.system).toContain('"furtherReading"');
    expect(result.shortResume).toBe('свод 5');
    expect(result.topics).toHaveLength(parts);
  });

  it('в итоговое объединение попадают заголовки тем частей', () => {
    const partial = { ...emptySummary(), shortResume: 'S', topics: [{ title: 'Рокфеллер', timestamp: 0, text: 'S' }] };
    expect(buildMergePrompt([partial], 'educational', 'ru').user).toContain('Часть 1 (Рокфеллер): S');
  });

  it('раздел «Подробно по темам» идёт сразу после «О чём видео»', () => {
    const s = { ...emptySummary(), shortResume: 'S', ideas: ['I'], detailedNotes: topicsToMarkdown([{ title: 'T', timestamp: 0, text: 'x' }]), keyPoints: [{ text: 'K', timestamp: 1 }] };
    expect(buildSummarySections(s, 'educational').map((x) => x.title)).toEqual(['Главные мысли и идеи', 'О чём видео', 'Подробно по темам', 'Таймкоды']);
  });
});

describe('прогресс и оставшееся время', () => {
  it('число шагов объединения совпадает с реальным числом запросов', async () => {
    const { countMergeSteps } = await import('./summarize');
    for (const parts of [2, 6, 7, 12, 13, 20, 33, 37, 40]) {
      let merges = 0;
      let n = 0;
      await summarizeTranscript(
        async (p) => {
          if (isMerge(p)) {
            merges += 1;
            return '{"shortResume":"свод","ideas":["и"]}';
          }
          n += 1;
          return JSON.stringify({ topic: `Т${n}`, shortResume: `ч${n}` });
        },
        { segments: Array.from({ length: parts }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) })), videoType: 'educational', language: 'ru', maxCharsPerRequest: 300 },
      );
      expect(n).toBe(parts);
      expect(countMergeSteps(parts)).toBe(merges);
    }
    expect(countMergeSteps(1)).toBe(0);
  });

  it('оценивает оставшееся время по скорости готовых шагов', async () => {
    let clock = 0;
    const updates: Array<[number, number, number | undefined]> = [];
    await summarizeTranscript(
      async (p) => {
        clock += 30_000; // каждый запрос — 30 секунд
        return isMerge(p) ? '{"shortResume":"свод"}' : '{"topic":"Т","shortResume":"ч"}';
      },
      {
        segments: Array.from({ length: 3 }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) })),
        videoType: 'educational',
        language: 'ru',
        maxCharsPerRequest: 300,
        now: () => clock,
        onProgress: (done, total, eta) => updates.push([done, total, eta]),
      },
    );
    // 3 части + 1 объединение = 4 шага по 30 с
    expect(updates).toEqual([
      [0, 4, undefined],
      [1, 4, 90],
      [2, 4, 60],
      [3, 4, 30],
      [4, 4, 0],
    ]);
  });
});
