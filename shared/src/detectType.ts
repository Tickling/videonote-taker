// Автоопределение типа видео: модель смотрит на название и три фрагмента транскрипта
// (начало, середина, конец) — одного небольшого запроса хватает даже на бесплатном Groq.
import type { ChatPrompt } from './prompts.js';
import { extractJson, isVideoTypeId, type PromptSegment, type VideoTypeId } from './summaryContract.js';

type ChatCompletionFn = (prompt: ChatPrompt) => Promise<string>;

export interface DetectTypeInput {
  segments: PromptSegment[];
  title?: string;
}

const SAMPLE_CHARS = 1500;
const FALLBACK: VideoTypeId = 'educational';

/** Начало, середина и конец транскрипта — по ним видно жанр, а запрос остаётся маленьким. */
export function sampleTranscript(segments: PromptSegment[], sampleChars = SAMPLE_CHARS): string {
  const text = segments
    .map((s) => s.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean)
    .join(' ');
  if (text.length <= sampleChars * 3) return text;
  const middle = Math.floor(text.length / 2 - sampleChars / 2);
  return [
    `[Начало] ${text.slice(0, sampleChars)}…`,
    `[Середина] …${text.slice(middle, middle + sampleChars)}…`,
    `[Конец] …${text.slice(-sampleChars)}`,
  ].join('\n\n');
}

export function buildDetectTypePrompt(input: DetectTypeInput): ChatPrompt {
  const system = [
    'Ты определяешь жанр видео по названию и фрагментам транскрипта. Выбери ровно один тип:',
    '- educational — обучающее и познавательное: урок, лекция, курс, разбор, инструкция, научпоп, история, экономика, документальный рассказ, объяснение темы (даже если ведущих двое и они шутят);',
    '- interview — интервью, подкаст-беседа, дебаты: главное — разговор и мнения гостя или нескольких собеседников, а не объяснение темы;',
    '- entertainment — влог, шоу, юмор, стрим, летсплей, обзор покупки, реакция, музыка, челлендж;',
    '- movie — фильм, сериал, мультфильм, художественное видео с героями и сюжетом.',
    'Верни ТОЛЬКО валидный JSON: {"type": "educational|interview|entertainment|movie", "reason": "почему, одно предложение"}',
  ].join('\n');
  const user = `${input.title ? `Название: ${input.title}\n\n` : ''}Фрагменты транскрипта:\n${sampleTranscript(input.segments)}`;
  // Ответ — одно слово в JSON: длинный вывод не нужен
  return { system, user, maxTokens: 300 };
}

export function parseDetectedType(raw: string): VideoTypeId | null {
  try {
    const data = extractJson(raw) as Record<string, unknown> | null;
    const type = typeof data?.['type'] === 'string' ? data['type'].trim().toLowerCase() : '';
    return isVideoTypeId(type) ? type : null;
  } catch {
    return null;
  }
}

const TITLE_HINTS: Array<[VideoTypeId, RegExp]> = [
  ['movie', /(фильм|сериал|мультфильм|\bсери[яи]\b|\bсезон\b|трейлер|\bmovie\b|\bfilm\b|\bepisode\b|\bs\d{1,2}e\d{1,2}\b)/i],
  ['interview', /(интервью|подкаст|в гостях|беседа|разговор с|\binterview\b|\bpodcast\b)/i],
  ['entertainment', /(влог|vlog|челлендж|challenge|стрим|летсплей|let'?s play|реакция|reaction|приколы|\bшоу\b|распаковка|unboxing)/i],
  ['educational', /(урок|лекци|курс|туториал|tutorial|как сделать|как работает|разбор|объяснени|истори[яи]|guide|how to|explained)/i],
];

/** Запасной вариант без ИИ: по ключевым словам в названии. */
export function guessTypeFromTitle(title?: string): VideoTypeId | null {
  if (!title) return null;
  for (const [type, pattern] of TITLE_HINTS) if (pattern.test(title)) return type;
  return null;
}

/** Определяет тип видео. Не бросает ошибок: при сбое — по названию, иначе «обучающее». */
export async function detectVideoType(complete: ChatCompletionFn, input: DetectTypeInput): Promise<VideoTypeId> {
  try {
    const detected = parseDetectedType(await complete(buildDetectTypePrompt(input)));
    if (detected) return detected;
  } catch (error) {
    // Ошибку ключа или лимита покажет основной запрос конспекта — здесь не мешаем
    if (isAuthError(error)) throw error;
  }
  return guessTypeFromTitle(input.title) ?? FALLBACK;
}

function isAuthError(error: unknown): boolean {
  const status = (error as { status?: unknown } | null)?.status;
  return status === 401 || status === 403;
}
