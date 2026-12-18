import { formatTimecode } from './timecode.js';
import type { PromptSegment, RawSummary, VideoTypeId } from './summaryContract.js';

export interface ChatPrompt {
  system: string;
  user: string;
  /** Потолок длины ответа для этого запроса (меньше — меньше резерв в лимите токенов провайдера) */
  maxTokens?: number;
}

const LANGUAGE_NAMES: Record<string, string> = {
  ru: 'русском',
  en: 'английском',
  uk: 'украинском',
  be: 'белорусском',
  kk: 'казахском',
  de: 'немецком',
  fr: 'французском',
  es: 'испанском',
  it: 'итальянском',
  pt: 'португальском',
  pl: 'польском',
  tr: 'турецком',
  zh: 'китайском',
  ja: 'японском',
  ko: 'корейском',
};

const TIMECODES = '"timecodes": [{ "text": "что происходит в этот момент (одна строка)", "timestamp": 125 }]';
const TIMECODES_RULE =
  'timecodes — оглавление видео по порядку: моменты, где начинается новая тема или происходит важное. timestamp — число секунд от начала, бери из меток [ММ:СС] транскрипта.';

/** Как писать текст, чтобы его было легко читать. */
const READABILITY_RULE = [
  'Оформление текста — важно, конспект читают с экрана:',
  '- пиши короткими абзацами по 2–3 предложения; абзацы разделяй пустой строкой (\\n\\n);',
  '- в каждом абзаце и в каждом пункте списка выдели **жирным** главное — 2–5 ключевых слов, а не целые предложения;',
  '- не начинай фразы со слов «В этой части», «В видео рассказывается», «Автор говорит» — сразу излагай суть.',
].join('\n');

const ADS_RULE =
  'Пропускай рекламные интеграции, спонсорские вставки, промокоды и призывы подписаться — их не должно быть ни в одном поле.';

const TOPICS =
  '"topics": [{ "title": "заголовок темы, 3–7 слов", "timestamp": 125, "text": "разбор темы: 1–2 коротких абзаца, главное **жирным**" }]';
const TOPICS_RULE = 'topics — 3–8 смысловых блоков видео по порядку: где начинается тема (timestamp) и её суть.';
const PART_TOPIC = '"topic": "заголовок главной темы этой части, 3–7 слов"';
const PART_RESUME = '"shortResume": "суть этой части: 2–4 предложения, главное **жирным**"';

interface TypeSpec {
  title: string;
  /** Полный ответ (видео целиком или короткое видео) */
  full: string[];
  /** Ответ по части длинного видео — без «глобальных» полей */
  part: string[];
  rules: string;
  /** Поля, которые собираются по всему видео на шаге объединения */
  reduce: string[];
}

const SPECS: Record<VideoTypeId, TypeSpec> = {
  educational: {
    title: 'ОБУЧАЮЩЕЕ видео',
    full: [
      '"ideas": ["главная мысль, ключевое — **жирным**"]',
      '"shortResume": "о чём видео: 2–3 коротких абзаца"',
      TOPICS,
      TIMECODES,
      '"furtherReading": [{ "title": "книга, статья или тема для изучения", "why": "чем поможет" }]',
      '"example": "практический пример по теме видео (Markdown, можно с кодом)"',
    ],
    part: [PART_TOPIC, '"ideas": ["главная мысль этой части, ключевое — **жирным**"]', PART_RESUME, TIMECODES],
    rules: 'ideas — 5–10 главных мыслей и идей (каждая — законченное утверждение). furtherReading — 3–5 реальных источников (книги, документация, курсы) для углубления темы; не выдумывай несуществующие. example — один наглядный пример, который закрепляет материал урока.',
    reduce: ['"ideas"', '"shortResume"', '"furtherReading"', '"example"'],
  },
  interview: {
    title: 'ИНТЕРВЬЮ / беседа',
    full: [
      '"ideas": ["основная идея или позиция собеседника, ключевое — **жирным**"]',
      '"quotes": [{ "text": "дословная яркая цитата (Имя: …, если говорящий известен)", "timestamp": 340 }]',
      '"conclusions": ["вывод из разговора, ключевое — **жирным**"]',
      TOPICS,
      TIMECODES,
      '"shortResume": "кто беседует и о чём — 1–2 коротких абзаца"',
    ],
    part: [PART_TOPIC, '"ideas": ["основная идея этой части, ключевое — **жирным**"]', '"quotes": [{ "text": "дословная цитата", "timestamp": 340 }]', TIMECODES, PART_RESUME],
    rules: 'ideas — 5–10 основных идей и позиций. quotes — 3–8 самых ярких дословных цитат. conclusions — 3–6 выводов: что из этого следует, что важно запомнить.',
    reduce: ['"ideas"', '"conclusions"', '"shortResume"'],
  },
  entertainment: {
    title: 'РАЗВЛЕКАТЕЛЬНОЕ видео (влог, шоу, обзор, юмор)',
    full: ['"shortResume": "краткая суть видео — 1–2 коротких абзаца живым языком"', TIMECODES],
    part: [PART_TOPIC, '"shortResume": "суть этой части — 1–2 предложения"', TIMECODES],
    rules: 'Только краткая суть и таймкоды, без лишнего.',
    reduce: ['"shortResume"'],
  },
  movie: {
    title: 'ФИЛЬМ / сериал / художественное видео',
    full: [
      '"ideas": ["мысль или идея фильма, ключевое — **жирным**"]',
      '"shortResume": "о чём фильм: завязка и сюжет — 2–3 коротких абзаца"',
      '"characters": [{ "name": "имя героя", "role": "кто он и его роль в сюжете" }]',
      TIMECODES,
      '"rating": { "score": 7.5, "comment": "оценка ИИ по 10-балльной шкале и почему" }',
    ],
    part: [PART_TOPIC, '"ideas": ["мысль или идея этой части"]', '"shortResume": "что происходит в этой части, 2–3 предложения"', '"characters": [{ "name": "имя", "role": "роль" }]', TIMECODES],
    rules: 'ideas — 3–7 мыслей, тем и идей фильма. characters — главные и важные второстепенные герои по именам из диалогов. rating — честная оценка сюжета, диалогов и идей.',
    reduce: ['"ideas"', '"shortResume"', '"characters"', '"rating"'],
  },
};

/**
 * Часть длинного видео, пока тип ещё не определён: поля, нужные любому типу. Так части
 * пишутся сразу, параллельно с определением типа, а тип применяется при объединении.
 */
const UNIVERSAL_PART: string[] = [
  PART_TOPIC,
  '"ideas": ["главная мысль этой части, ключевое — **жирным**"]',
  '"quotes": [{ "text": "дословная яркая цитата, если есть", "timestamp": 340 }]',
  '"characters": [{ "name": "имя героя — только если это фильм или сериал, иначе пустой список", "role": "роль" }]',
  TIMECODES,
  PART_RESUME,
];

export function languageName(code: string): string {
  return LANGUAGE_NAMES[code] ?? code;
}

/** Сжимает сегменты в блоки ~blockSeconds с одной меткой времени — экономит токены. */
export function formatTranscriptForPrompt(segments: PromptSegment[], blockSeconds = 30): string {
  const lines: string[] = [];
  let blockStart = -1;
  let buffer: string[] = [];
  const flush = (): void => {
    if (buffer.length > 0) lines.push(`[${formatTimecode(blockStart)}] ${buffer.join(' ')}`);
    buffer = [];
  };
  for (const segment of segments) {
    const text = segment.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    if (blockStart < 0 || segment.start - blockStart >= blockSeconds) {
      flush();
      blockStart = segment.start;
    }
    buffer.push(text);
  }
  flush();
  return lines.join('\n');
}

/** Делит подготовленный транскрипт на части не длиннее maxChars (по строкам). */
export function splitTranscript(text: string, maxChars: number): string[] {
  if (text.length <= maxChars) return [text];
  const parts: string[] = [];
  let current = '';
  for (const line of text.split('\n')) {
    if (current && current.length + line.length + 1 > maxChars) {
      parts.push(current);
      current = '';
    }
    current = current ? `${current}\n${line}` : line;
  }
  if (current) parts.push(current);
  return parts;
}

function jsonFormat(fields: string[]): string {
  return `Верни ТОЛЬКО валидный JSON без пояснений, строго такой структуры:\n{\n  ${fields.join(',\n  ')}\n}`;
}

function baseSystem(language: string, videoType: VideoTypeId): string {
  return `Ты — эксперт по конспектам видео. Пиши на ${languageName(language)} языке, даже если транскрипт на другом. Опирайся только на транскрипт, не выдумывай события. Транскрипт может содержать ошибки автосубтитров — исправляй очевидные опечатки по смыслу. Это ${SPECS[videoType].title}.\n${ADS_RULE}\n${READABILITY_RULE}`;
}

function universalSystem(language: string): string {
  return `Ты — эксперт по конспектам видео. Пиши на ${languageName(language)} языке, даже если транскрипт на другом. Опирайся только на транскрипт, не выдумывай события. Транскрипт может содержать ошибки автосубтитров — исправляй очевидные опечатки по смыслу.\n${ADS_RULE}\n${READABILITY_RULE}\nideas — 3–6 главных мыслей части. quotes — до 3 самых ярких дословных цитат (если их нет — пустой список).`;
}

export interface SummaryPromptInput {
  /** 'auto' — только для части длинного видео, пока тип не определён */
  videoType: VideoTypeId | 'auto';
  language: string;
  transcript: string;
  title?: string;
  screenshotTimestamps?: number[];
  part?: { index: number; total: number };
}

export function buildSummaryPrompt(input: SummaryPromptInput): ChatPrompt {
  const isPart = Boolean(input.part && input.part.total > 1);
  const universal = input.videoType === 'auto';
  // Целиком видео без типа не конспектируем: тип нужен для набора полей
  const type: VideoTypeId = input.videoType === 'auto' ? 'educational' : input.videoType;
  const spec = SPECS[type];
  const fields = universal && isPart ? UNIVERSAL_PART : isPart ? spec.part : spec.full;
  const topicsRule = fields.includes(TOPICS) ? `\n${TOPICS_RULE}` : '';
  const head = universal && isPart ? universalSystem(input.language) : `${baseSystem(input.language, type)}\n${spec.rules}`;
  const system = `${head}${topicsRule}\n${TIMECODES_RULE}\n\n${jsonFormat(fields)}`;

  const header: string[] = [];
  if (input.title) header.push(`Название видео: ${input.title}`);
  if (isPart && input.part) {
    header.push(`Это часть ${input.part.index + 1} из ${input.part.total} длинного видео. Опиши только эту часть.`);
  }
  if (input.screenshotTimestamps && input.screenshotTimestamps.length > 0) {
    header.push(
      `Пользователь сделал скриншоты в моменты: ${input.screenshotTimestamps.map((t) => formatTimecode(t)).join(', ')} — эти моменты для него важны.`,
    );
  }
  const user = `${header.join('\n')}${header.length ? '\n\n' : ''}Транскрипт с таймкодами:\n${input.transcript}`;
  return { system, user };
}

/**
 * Объединение длинного видео: модели отдаём только краткое содержание частей (компактно).
 * final=false — промежуточный шаг (группа частей): только идеи и краткое содержание.
 */
export function buildMergePrompt(
  partials: RawSummary[],
  videoType: VideoTypeId,
  language: string,
  title?: string,
  options: { final?: boolean } = {},
): ChatPrompt {
  const spec = SPECS[videoType];
  const final = options.final ?? true;
  const fields = final
    ? spec.full.filter((f) => spec.reduce.some((key) => f.startsWith(key)))
    : spec.part.filter((f) => f.startsWith('"ideas"') || f.startsWith('"shortResume"') || f.startsWith('"characters"'));
  const task = final
    ? 'Тебе дали краткие конспекты последовательных частей одного видео. Составь итог по всему видео целиком, убери повторы.'
    : 'Тебе дали краткие конспекты нескольких последовательных частей длинного видео. Сожми их в один конспект этого отрезка, убери повторы.';
  const system = `${baseSystem(language, videoType)} ${task}\n${spec.rules}\n\n${jsonFormat(fields)}`;
  const compact = partials.map((p, i) => {
    const lines = [`Часть ${i + 1}${p.topics[0] ? ` (${p.topics[0].title})` : ''}: ${p.shortResume}`];
    if (p.ideas.length) lines.push(`Идеи: ${p.ideas.join('; ')}`);
    if (p.characters.length) lines.push(`Герои: ${p.characters.map((c) => `${c.name} — ${c.role}`).join('; ')}`);
    return lines.join('\n');
  });
  const user = `${title ? `Название видео: ${title}\n\n` : ''}${compact.join('\n\n')}`;
  return { system, user };
}
