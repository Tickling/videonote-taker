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

  it('не обещает лишнего: первые быстрые запросы не портят оценку времени', async () => {
    let clock = 0;
    let calls = 0;
    const updates: Array<{ t: number; done: number; total: number; eta: number | undefined }> = [];
    await summarizeTranscript(
      async (p) => {
        calls += 1;
        // Первые 3 запроса проходят сразу (лимит ещё не исчерпан), дальше — по 30 с
        clock += calls <= 3 ? 1_000 : 30_000;
        return isMerge(p) ? '{"shortResume":"свод"}' : '{"topic":"Т","shortResume":"ч"}';
      },
      {
        segments: Array.from({ length: 10 }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) })),
        videoType: 'educational',
        language: 'ru',
        maxCharsPerRequest: 300,
        now: () => clock,
        onProgress: (done, total, eta) => updates.push({ t: clock, done, total, eta }),
      },
    );
    // 10 частей + 2 промежуточных объединения + итоговое
    expect(updates[0]).toEqual({ t: 0, done: 0, total: 13, eta: undefined });
    // Первую минуту оценки нет — иначе было бы «осталось 10 секунд» после трёх быстрых запросов
    expect(updates.filter((u) => u.t < 60_000).every((u) => u.eta === undefined)).toBe(true);
    // Дальше — по установившемуся темпу 30 с на шаг
    expect(updates.find((u) => u.done === 6)?.eta).toBe(7 * 30);
    expect(updates.at(-1)).toMatchObject({ done: 13, eta: 0 });
  });

  it('«Авто» on a long video: parts are written while the type is still being detected', async () => {
    const events: string[] = [];
    let releaseDetect: (() => void) | null = null;
    const segments = Array.from({ length: 60 }, (_, i) => ({ start: i * 30, text: `Реплика ${i}: `.padEnd(400, 'текст ') }));
    const result = await summarizeTranscript(
      async (prompt, lane) => {
        if (prompt.system.includes('определяешь жанр видео')) {
          events.push(`detect:lane${lane}`);
          await new Promise<void>((resolve) => (releaseDetect = resolve));
          events.push('detect:done');
          return '{"type":"interview"}';
        }
        if (prompt.user.includes('Это часть')) {
          events.push('part');
          // Пока пишется первая часть, тип ещё не известен — отпускаем определение
          if (releaseDetect) {
            const r = releaseDetect;
            releaseDetect = null;
            setTimeout(r, 0);
          }
          expect(prompt.system).not.toContain('ИНТЕРВЬЮ'); // универсальный промпт части
          return JSON.stringify({ topic: 'Тема', ideas: ['Идея'], quotes: [{ text: 'Цитата', timestamp: 30 }], shortResume: 'Суть' });
        }
        events.push(prompt.system.includes('ИНТЕРВЬЮ') ? 'merge:interview' : 'merge:other');
        return JSON.stringify({ shortResume: 'Итог', ideas: ['I'], conclusions: ['C'] });
      },
      { segments, videoType: 'auto', language: 'ru', maxCharsPerRequest: 6_000, parallel: 2 },
    );
    expect(events.indexOf('part')).toBeLessThan(events.indexOf('detect:done'));
    expect(events[0]).toMatch(/^detect:lane2$|^part$/);
    expect(events.filter((e) => e.startsWith('merge')).every((e) => e === 'merge:interview')).toBe(true);
    expect(result.videoType).toBe('interview');
    expect(result.autoDetected).toBe(true);
    expect(result.quotes.length).toBeGreaterThan(0); // интервью — цитаты из частей сохранены
  });

  it('«Авто»: progress is reported before type detection, detection counts as a step', async () => {
    const updates: Array<[number, number]> = [];
    let detected = false;
    await summarizeTranscript(
      async (prompt) => {
        if (prompt.system.includes('определяешь жанр видео')) {
          expect(updates[0]).toEqual([0, 2]); // уже показали 0 из 2 (тип + одна часть)
          detected = true;
          return '{"type":"educational"}';
        }
        return JSON.stringify({ shortResume: 'S', ideas: ['I'] });
      },
      { segments: [{ start: 0, text: 'Лекция про нефть' }], videoType: 'auto', language: 'ru', maxCharsPerRequest: 10_000, onProgress: (d, t) => updates.push([d, t]) },
    );
    expect(detected).toBe(true);
    expect(updates.at(-1)).toEqual([2, 2]);
  });

  it('with a typical provider speed the ETA is shown right away, before own statistics', async () => {
    const updates: Array<number | undefined> = [];
    const segments = Array.from({ length: 200 }, (_, i) => ({ start: i * 30, text: `Фраза номер ${i} `.repeat(20) }));
    await summarizeTranscript(async () => JSON.stringify({ shortResume: 'S', ideas: ['I'], topic: 'T' }), {
      segments,
      videoType: 'educational',
      language: 'ru',
      maxCharsPerRequest: 10_000,
      parallel: 4,
      secondsPerStep: 60,
      now: () => 0,
      onProgress: (_d, _t, eta) => updates.push(eta),
    });
    expect(updates[0]).toBeGreaterThan(0);
    expect(updates.at(-1)).toBe(0);
  });

  it('пишет части в несколько потоков и сохраняет их порядок', async () => {
    const lanes = new Set<number | undefined>();
    let inFlight = 0;
    let maxInFlight = 0;
    const result = await summarizeTranscript(
      async (p, lane) => {
        if (isMerge(p)) return '{"shortResume":"свод"}';
        lanes.add(lane);
        inFlight += 1;
        maxInFlight = Math.max(maxInFlight, inFlight);
        const n = Number(/\[(\d+):00\]/.exec(p.user)?.[1] ?? 0);
        // Разная задержка — части завершаются не по порядку
        await new Promise((r) => setTimeout(r, (7 - n) * 3));
        inFlight -= 1;
        expect(p.maxTokens).toBe(2000);
        return JSON.stringify({ topic: `Тема ${n}`, shortResume: `часть ${n}` });
      },
      {
        segments: Array.from({ length: 6 }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) })),
        videoType: 'educational',
        language: 'ru',
        maxCharsPerRequest: 300,
        parallel: 3,
      },
    );
    expect([...lanes].sort()).toEqual([0, 1, 2]);
    expect(maxInFlight).toBe(3);
    expect(result.topics.map((t) => t.title)).toEqual(['Тема 0', 'Тема 1', 'Тема 2', 'Тема 3', 'Тема 4', 'Тема 5']);
  });

  it('ошибка в одном потоке останавливает остальные', async () => {
    let started = 0;
    await expect(
      summarizeTranscript(
        async () => {
          started += 1;
          if (started === 2) throw Object.assign(new Error('Ключ не подошёл'), { status: 401 });
          await new Promise((r) => setTimeout(r, 5));
          return '{"shortResume":"ч"}';
        },
        { segments: Array.from({ length: 20 }, (_, i) => ({ start: i * 60, text: 'слово '.repeat(40) })), videoType: 'educational', language: 'ru', maxCharsPerRequest: 300, parallel: 2 },
      ),
    ).rejects.toThrow('Ключ не подошёл');
    expect(started).toBeLessThan(5);
  });
});
