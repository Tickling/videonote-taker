// Общий алгоритм саммаризации поверх любой OpenAI-совместимой функции chat completion.
// Длинные видео: части конспектируются по очереди, таймкоды и цитаты склеиваются локально,
// а модель на шаге объединения получает только краткое содержание частей — так запрос
// укладывается в бесплатные лимиты Groq. Части объединяются группами (дерево), поэтому
// даже многочасовое видео не упирается в лимит на шаге объединения.
import { detectVideoType } from './detectType.js';
import { buildMergePrompt, buildSummaryPrompt, formatTranscriptForPrompt, splitTranscript, type ChatPrompt } from './prompts.js';
import {
  emptySummary,
  parseSummary,
  type PromptSegment,
  type RawSummary,
  type RawTimedItem,
  type RawTopic,
  type VideoTypeChoice,
  type VideoTypeId,
} from './summaryContract.js';
import { formatTimecode, parseTimecode } from './timecode.js';

/**
 * lane — номер параллельного потока. Провайдер может отправлять разные потоки в разные
 * модели: у бесплатного Groq лимит токенов в минуту считается для каждой модели отдельно.
 */
export type ChatCompletionFn = (prompt: ChatPrompt, lane?: number) => Promise<string>;

export interface SummarizeOptions {
  segments: PromptSegment[];
  /** 'auto' — тип определит модель по названию и фрагментам транскрипта */
  videoType: VideoTypeChoice;
  language: string;
  title?: string;
  screenshotTimestamps?: number[];
  /** Максимум символов транскрипта на один запрос (зависит от лимитов провайдера). */
  maxCharsPerRequest: number;
  /**
   * done/total — шаги (запросы к модели); etaSeconds — сколько осталось по фактической
   * скорости уже сделанных шагов (с ожиданием из-за лимитов), до первого шага — не известно.
   */
  onProgress?: (done: number, total: number, etaSeconds?: number) => void;
  /** Часы для тестов */
  now?: () => number;
  /** Сколько частей писать одновременно (по одному потоку на lane). По умолчанию 1. */
  parallel?: number;
  /**
   * Типичное время одного запроса у провайдера (с учётом лимитов). Если задано, оценка
   * времени показывается сразу, пока не накопилась фактическая скорость.
   */
  secondsPerStep?: number;
}

export interface SummarizeResult extends RawSummary {
  /** Тип, по которому написан конспект (при 'auto' — определённый моделью) */
  videoType: VideoTypeId;
  autoDetected: boolean;
}

const MAX_TIMECODES = 30;
const MAX_QUOTES = 10;
/** Сколько частей объединяется за один запрос: больше — риск упереться в лимит токенов */
export const MERGE_GROUP_SIZE = 6;

/** Темы → Markdown: «### [ММ:СС] Заголовок» и короткий разбор под ним. */
export function topicsToMarkdown(topics: RawTopic[]): string {
  return topics
    .map((t) => `### [${formatTimecode(t.timestamp)}] ${t.title}\n\n${t.text.trim()}`)
    .join('\n\n');
}

/** Сколько запросов уйдёт на объединение n частей группами по MERGE_GROUP_SIZE (как в mergeAll). */
export function countMergeSteps(parts: number): number {
  if (parts <= 1) return 0;
  let level = parts;
  let steps = 0;
  while (level > MERGE_GROUP_SIZE) {
    const groups = Math.ceil(level / MERGE_GROUP_SIZE);
    steps += level % MERGE_GROUP_SIZE === 1 ? groups - 1 : groups;
    level = groups;
  }
  return steps + 1;
}

/** Счётчик шагов с оценкой оставшегося времени по установившейся скорости. */
function progressTracker(total: number, options: SummarizeOptions): { report: () => void; step: () => void } {
  const now = options.now ?? Date.now;
  const started = now();
  const finished: number[] = [];
  const report = (): void => {
    const t = now();
    const done = finished.length;
    let eta: number | undefined;
    if (done >= total) eta = 0;
    else if (options.secondsPerStep && (done === 0 || t - started < ETA_WARMUP_MS)) {
      // Пока нет своей статистики — по типичной скорости провайдера
      const lanes = Math.max(1, options.parallel ?? 1);
      eta = Math.round(((total - done) * options.secondsPerStep) / lanes);
    } else if (done > 0 && t - started >= ETA_WARMUP_MS) {
      const windowStart = Math.max(started, t - ETA_WINDOW_MS);
      const recent = finished.filter((f) => f > windowStart).length;
      // Нет готовых шагов в окне — темп не меньше среднего за всё время
      const perStep = recent > 0 ? (t - windowStart) / recent : (t - started) / done;
      eta = Math.round(((total - done) * perStep) / 1000);
    }
    options.onProgress?.(Math.min(done, total), total, eta);
  };
  return {
    report,
    step: () => {
      finished.push(now());
      report();
    },
  };
}

/** Время начала части — по первой метке [ММ:СС] в её тексте. */
function partStart(part: string): number {
  const match = part.match(/^\[(\d{1,2}(?::\d{2}){1,2})\]/);
  return (match?.[1] && parseTimecode(match[1])) || 0;
}

/** Запрос «слишком большой» для лимита провайдера (HTTP 413) — часть надо разделить. */
function isTooLarge(error: unknown): boolean {
  const e = error as { status?: unknown; message?: unknown } | null;
  return e?.status === 413 || (typeof e?.message === 'string' && /request too large|reduce your message size|context_length/i.test(e.message));
}

function dedupeTimed(items: RawTimedItem[], max: number): RawTimedItem[] {
  const sorted = [...items].sort((a, b) => a.timestamp - b.timestamp);
  const out: RawTimedItem[] = [];
  for (const item of sorted) {
    const last = out[out.length - 1];
    if (last && (Math.abs(last.timestamp - item.timestamp) < 5 || last.text === item.text)) continue;
    out.push(item);
  }
  if (out.length <= max) return out;
  // Равномерно прореживаем, сохраняя охват всего видео
  const step = out.length / max;
  return Array.from({ length: max }, (_, i) => out[Math.floor(i * step)]).filter((x): x is RawTimedItem => Boolean(x));
}

type Tracker = { report: () => void; step: () => void };

/** Сколько шагов (запросов) уйдёт на конспект — для процента и оценки времени. */
function stepsFor(options: SummarizeOptions): number {
  const parts = splitTranscript(formatTranscriptForPrompt(options.segments), options.maxCharsPerRequest).length;
  return parts + countMergeSteps(parts);
}

export async function summarizeTranscript(complete: ChatCompletionFn, options: SummarizeOptions): Promise<SummarizeResult> {
  const auto = options.videoType === 'auto';
  // Один счётчик на всё: определение типа — тоже шаг, прогресс и время видны с первой секунды
  const progress = progressTracker(stepsFor(options) + (auto ? 1 : 0), options);
  progress.report();
  if (options.videoType !== 'auto') return { ...(await summarizeAs(complete, options, options.videoType, progress)), videoType: options.videoType, autoDetected: false };

  // Тип определяется в своём потоке, а части длинного видео тем временем уже пишутся
  // (универсальным промптом). Тип нужен только при объединении — к тому моменту он готов.
  const detectLane = Math.max(1, options.parallel ?? 1);
  const typePromise = detectVideoType((p) => complete(p, detectLane), { segments: options.segments, ...(options.title ? { title: options.title } : {}) }).then((t) => {
    progress.step();
    return t;
  });
  typePromise.catch(() => undefined); // ошибка всплывёт там, где тип ждут
  if (stepsFor(options) === 1) {
    // Короткое видео — один запрос, и ему нужен тип: определение быстрое (короткий ответ)
    const videoType = await typePromise;
    return { ...(await summarizeAs(complete, options, videoType, progress)), videoType, autoDetected: true };
  }
  const result = await summarizeAs(complete, options, 'auto', progress, typePromise);
  const videoType = await typePromise;
  return { ...result, videoType, autoDetected: true };
}

async function summarizeAs(
  complete: ChatCompletionFn,
  options: SummarizeOptions,
  videoType: VideoTypeId | 'auto',
  tracker?: Tracker,
  /** Тип, который ещё определяется: части пишутся без него, объединение ждёт его */
  typeLater?: Promise<VideoTypeId>,
): Promise<RawSummary> {
  const text = formatTranscriptForPrompt(options.segments);
  if (!text) throw new Error('Транскрипт пуст — нечего конспектировать');
  const parts = splitTranscript(text, options.maxCharsPerRequest);
  const progress = tracker ?? progressTracker(parts.length + countMergeSteps(parts.length), options);
  if (!tracker) progress.report();

  const prompt = (transcript: string, index: number, count: number): ChatPrompt =>
    buildSummaryPrompt({
      videoType,
      language: options.language,
      transcript,
      ...(options.title ? { title: options.title } : {}),
      ...(options.screenshotTimestamps ? { screenshotTimestamps: options.screenshotTimestamps } : {}),
      part: { index, total: count },
    });
  const partPrompt = (transcript: string, index: number, count: number): ChatPrompt => ({ ...prompt(transcript, index, count), maxTokens: PART_MAX_TOKENS });

  if (parts.length === 1) {
    try {
      const result = await parseWithRetry(complete, prompt(parts[0] ?? '', 0, 1));
      progress.step();
      return withTopicNotes(result, result.topics);
    } catch (error) {
      if (!isTooLarge(error)) throw error;
      // Не влезло в лимит — делим пополам и идём через объединение
      return summarizeAs(complete, { ...options, maxCharsPerRequest: Math.ceil(text.length / 2) + 1 }, videoType, undefined, typeLater);
    }
  }

  // Части пишутся в несколько потоков (lane); каждый поток берёт следующую свободную часть
  const results: RawSummary[][] = new Array(parts.length);
  let next = 0;
  let failed = false;
  const worker = async (lane: number): Promise<void> => {
    while (!failed && next < parts.length) {
      const index = next++;
      const part = parts[index] ?? '';
      const laneComplete: ChatCompletionFn = (p) => complete(p, lane);
      try {
        const summaries = await summarizePart(laneComplete, part, (t) => partPrompt(t, index, parts.length));
        results[index] = summaries.map((r) => withPartTopic(r, partStart(part), index + 1));
      } catch (error) {
        failed = true; // остальные потоки не берут новые части
        throw error;
      }
      progress.step();
    }
  };
  const lanes = Math.max(1, Math.min(options.parallel ?? 1, parts.length));
  await Promise.all(Array.from({ length: lanes }, (_, lane) => worker(lane)));
  const finalType: VideoTypeId = typeLater ? await typeLater : videoType === 'auto' ? 'educational' : videoType;
  // Универсальные части собирают цитаты и героев на всякий случай — оставляем то, что нужно типу
  const partials = results.flat().map((p) =>
    typeLater ? { ...p, quotes: finalType === 'interview' ? p.quotes : [], characters: finalType === 'movie' ? p.characters : [] } : p,
  );

  let merged: RawSummary;
  try {
    merged = await mergeAll(complete, partials, finalType, options, progress.step);
  } catch (error) {
    if (isTooLarge(error)) merged = emptySummary();
    else throw error;
  }

  const topics = partials.flatMap((p) => p.topics);
  return withTopicNotes(
    {
      ...merged,
      // Запасной вариант, если объединение не удалось: начало видео, а подробности — в темах ниже
      shortResume: merged.shortResume || partials.slice(0, 2).map((p) => p.shortResume).filter(Boolean).join('\n\n'),
      ideas: merged.ideas.length ? merged.ideas : evenly(partials.flatMap((p) => p.ideas), 10),
      characters: merged.characters.length ? merged.characters : uniqueCharacters(partials),
      keyPoints: dedupeTimed(partials.flatMap((p) => p.keyPoints), MAX_TIMECODES),
      quotes: dedupeTimed(partials.flatMap((p) => p.quotes), MAX_QUOTES),
    },
    topics,
  );
}

/** Ответ по одной части короткий; большой резерв max_tokens зря съедает лимит токенов в минуту. */
export const PART_MAX_TOKENS = 2000;
/** Оценку времени показываем, когда прошла минута — окно лимита токенов. Раньше первые запросы
 * проходят без ожидания и оценка получается слишком оптимистичной. */
const ETA_WARMUP_MS = 60_000;
/** Скорость считаем по последним полутора минутам — так она отражает установившийся темп. */
const ETA_WINDOW_MS = 90_000;

/** Объединяет части группами по MERGE_GROUP_SIZE, пока не останется одна группа. */
async function mergeAll(
  complete: ChatCompletionFn,
  partials: RawSummary[],
  videoType: VideoTypeId,
  options: SummarizeOptions,
  onStep: () => void,
): Promise<RawSummary> {
  let level = partials;
  while (level.length > MERGE_GROUP_SIZE) {
    const next: RawSummary[] = [];
    for (let i = 0; i < level.length; i += MERGE_GROUP_SIZE) {
      const group = level.slice(i, i + MERGE_GROUP_SIZE);
      if (group.length === 1 && group[0]) {
        next.push(group[0]);
        continue;
      }
      next.push(await parseWithRetry(complete, buildMergePrompt(group, videoType, options.language, options.title, { final: false })));
      onStep();
    }
    level = next;
  }
  const result = await parseWithRetry(complete, buildMergePrompt(level, videoType, options.language, options.title));
  onStep();
  return result;
}

/** Тема части: заголовок от модели (или первый таймкод), время — начало части. */
function withPartTopic(partial: RawSummary, start: number, number: number): RawSummary {
  if (!partial.shortResume) return partial;
  const title = partial.topics[0]?.title || partial.keyPoints[0]?.text || `Часть ${number}`;
  return { ...partial, topics: [{ title, timestamp: start, text: partial.shortResume }] };
}

/** Темы сохраняются как Markdown в detailedNotes — так их показывают экран, Word и Markdown. */
function withTopicNotes(summary: RawSummary, topics: RawTopic[]): RawSummary {
  if (!topics.length) return summary;
  return { ...summary, topics, detailedNotes: topicsToMarkdown(topics) };
}

/** Равномерная выборка по всему видео, а не только из первых частей. */
function evenly<T>(items: T[], max: number): T[] {
  if (items.length <= max) return items;
  const step = items.length / max;
  return Array.from({ length: max }, (_, i) => items[Math.floor(i * step)]).filter((x): x is T => x !== undefined);
}

function uniqueCharacters(partials: RawSummary[]): RawSummary['characters'] {
  const seen = new Map<string, RawSummary['characters'][number]>();
  for (const c of partials.flatMap((p) => p.characters)) if (!seen.has(c.name.toLowerCase())) seen.set(c.name.toLowerCase(), c);
  return [...seen.values()];
}

/** Часть, не влезшая в лимит, делится ещё раз (до двух уровней). */
async function summarizePart(complete: ChatCompletionFn, text: string, prompt: (t: string) => ChatPrompt, depth = 0): Promise<RawSummary[]> {
  try {
    return [await parseWithRetry(complete, prompt(text))];
  } catch (error) {
    if (!isTooLarge(error) || depth >= 2) throw error;
    const halves = splitTranscript(text, Math.ceil(text.length / 2) + 1);
    const out: RawSummary[] = [];
    for (const half of halves) out.push(...(await summarizePart(complete, half, prompt, depth + 1)));
    return out;
  }
}

async function parseWithRetry(complete: ChatCompletionFn, prompt: ChatPrompt): Promise<RawSummary> {
  const first = await complete(prompt);
  try {
    return parseSummary(first);
  } catch {
    // Модель иногда ломает JSON — одна повторная попытка с напоминанием
    const retry = await complete({
      ...prompt,
      user: `${prompt.user}\n\nВАЖНО: ответ должен быть ТОЛЬКО валидным JSON указанной структуры.`,
    });
    return parseSummary(retry);
  }
}
