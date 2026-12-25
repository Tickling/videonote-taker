import { SummaryProvider } from './Providers';

// Каталог нейросетей для конспекта «из коробки». Все провайдеры говорят на OpenAI-совместимом
// API, поэтому новый добавляется одной записью здесь (+ домен в host_permissions манифеста).
// Модели у провайдеров меняются: если модели из списка уже нет, берётся следующая,
// а в настройках можно вписать любую свою модель.

export interface CatalogModel {
  id: string;
  label: string;
  note?: string;
}

/** Когда обновляется дневной лимит */
export type ResetRule =
  | { kind: 'midnight'; timeZone: string } // в полночь по часовому поясу провайдера
  | { kind: 'rolling' } // скользящее окно: восстанавливается постепенно, точное время — в ответе API
  | { kind: 'none' }; // лимит не обновляется (разовый кредит или оплата)

export type Access = 'free' | 'trial' | 'paid';

export interface LlmProviderInfo {
  id: SummaryProvider;
  name: string;
  /** Бесплатно без ограничения по сроку (только такие участвуют в автопереключении) */
  free: boolean;
  access: Access;
  /** Сколько по времени бесплатно: «бессрочно, без карты» / «$5 на 30 дней» */
  freeFor: string;
  /** Когда обновляются лимиты — текстом, для людей */
  resetText: string;
  /** Правило дневного сброса — для расчёта «обновится в 11:00, через 5 ч» */
  reset: ResetRule;
  /** Коротко: чем хорош и какие лимиты у бесплатного тарифа */
  tagline: string;
  limits: string;
  baseURL: string;
  keyPlaceholder: string;
  keyUrl: string;
  /** Пошаговая инструкция «как получить ключ» */
  steps: string[];
  /** Модели в порядке предпочтения (лучшие для конспектов — первыми) */
  models: CatalogModel[];
  /** Спрашивать список моделей у API (новые модели подхватываются сами) */
  discoverModels: boolean;
  /** Какие модели из списка API годятся (например, только «:free» у OpenRouter) */
  modelFilter?: RegExp;
  /** Пробовать модели каталога, даже если их нет в списке API (псевдонимы вроде «gemini-flash-latest») */
  keepPreferred?: boolean;
  /** Убрать префикс из id моделей в списке API (Gemini отдаёт «models/gemini-…») */
  stripModelPrefix?: string;
  /** Символов транскрипта на один запрос — зависит от лимита токенов в минуту */
  maxCharsPerRequest: number;
  maxOutputTokens: number;
  /** Сколько частей длинного видео писать одновременно */
  maxParallel: number;
  /** Типичное время одного запроса на поток, сек (с учётом лимита токенов в минуту) — для оценки */
  secondsPerRequest: number;
  /** Сколько запросов в день даёт бесплатный тариф (если это ограничивает длинные видео) */
  dailyRequests?: number;
}

export const LLM_CATALOG: readonly LlmProviderInfo[] = [
  {
    id: SummaryProvider.GROQ,
    name: 'Groq',
    free: true,
    access: 'free',
    freeFor: 'Бессрочно, без карты',
    resetText: 'Минутный лимит — через минуту. Дневной восстанавливается постепенно в течение суток (скользящее окно), точное время ожидания Groq сообщает при ошибке',
    reset: { kind: 'rolling' },
    tagline: 'Быстрый, ключ за 2 минуты. Хорош для видео до часа',
    limits: 'Около 30 запросов в минуту и ~1000 в день, 8 тыс. токенов в минуту и ~200 тыс. в день — у каждой модели свои, поэтому части пишутся сразу в нескольких моделях',
    baseURL: 'https://api.groq.com/openai/v1',
    keyPlaceholder: 'gsk_...',
    keyUrl: 'https://console.groq.com/keys',
    steps: ['Откройте console.groq.com/keys и войдите через Google', 'Нажмите «Create API Key», скопируйте ключ (gsk_…)', 'Вставьте ключ сюда и нажмите «Сохранить»'],
    models: [
      { id: 'openai/gpt-oss-120b', label: 'GPT-OSS 120B', note: 'лучшее качество' },
      { id: 'qwen/qwen3.6-27b', label: 'Qwen 3.6 27B' },
      { id: 'openai/gpt-oss-20b', label: 'GPT-OSS 20B', note: 'быстрее' },
      { id: 'moonshotai/kimi-k2-instruct', label: 'Kimi K2' },
      { id: 'llama-3.3-70b-versatile', label: 'Llama 3.3 70B' },
      { id: 'llama-3.1-8b-instant', label: 'Llama 3.1 8B', note: 'самая быстрая, проще' },
    ],
    discoverModels: true,
    // ~8 тыс. токенов в минуту на модель — запрос + ответ должны влезать
    maxCharsPerRequest: 10_000,
    maxOutputTokens: 3_500,
    maxParallel: 4,
    secondsPerRequest: 60,
  },
  {
    id: SummaryProvider.GEMINI,
    name: 'Google Gemini',
    free: true,
    access: 'free',
    freeFor: 'Бессрочно, без карты',
    resetText: 'Минутный лимит — через минуту. Дневной — в полночь по тихоокеанскому времени (зимой 11:00 по Москве, летом 10:00)',
    reset: { kind: 'midnight', timeZone: 'America/Los_Angeles' },
    tagline: 'Самый быстрый для длинных видео: читает весь ролик за 1–2 запроса',
    limits: 'Около 10 запросов в минуту, от 250 запросов в день (Flash) до 1000 (Flash-Lite); точные цифры — в AI Studio. Лимит общий на проект Google, а не на ключ. В некоторых странах доступен только через VPN',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    keyPlaceholder: 'AIza… или AQ.…',
    keyUrl: 'https://aistudio.google.com/apikey',
    steps: ['Откройте aistudio.google.com/apikey и войдите в аккаунт Google', 'Нажмите «Create API key», скопируйте ключ (начинается с AIza или AQ.)', 'Вставьте ключ сюда и нажмите «Сохранить». Карта не нужна'],
    models: [
      { id: 'gemini-flash-latest', label: 'Gemini Flash (самая новая)', note: 'лучшее качество' },
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash' },
      { id: 'gemini-flash-lite-latest', label: 'Gemini Flash-Lite (самая новая)', note: 'быстрее, больше лимит' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    ],
    discoverModels: true,
    keepPreferred: true,
    // Только текстовые Flash/Pro; голосовые, картинки и пр. отсекает isChatModel
    modelFilter: /^gemini-([\d.]+-)?(flash|pro)/,
    stripModelPrefix: 'models/',
    // Части по ~80 тыс. символов пишутся параллельно: 3 средних запроса быстрее одного
    // огромного (у которого и ответ длинный, и риск таймаута). 5-часовое видео — 5 частей
    maxCharsPerRequest: 80_000,
    maxOutputTokens: 8_000,
    maxParallel: 3,
    secondsPerRequest: 30,
    dailyRequests: 250,
  },
  {
    id: SummaryProvider.OPENROUTER,
    name: 'OpenRouter',
    free: true,
    access: 'free',
    freeFor: 'Бессрочно, без карты (только модели «:free»)',
    resetText: 'Минутный лимит — через минуту. Дневной — в полночь по UTC (03:00 по Москве)',
    reset: { kind: 'midnight', timeZone: 'UTC' },
    tagline: 'Десятки бесплатных моделей (DeepSeek, Qwen, Llama) по одному ключу',
    limits: 'Только модели с пометкой «:free»: 20 запросов в минуту и 50 в день (1000 в день, если хоть раз пополнить баланс на $10)',
    baseURL: 'https://openrouter.ai/api/v1',
    keyPlaceholder: 'sk-or-v1-...',
    keyUrl: 'https://openrouter.ai/settings/keys',
    steps: ['Откройте openrouter.ai и войдите через Google или GitHub', 'Settings → Keys → «Create Key», скопируйте ключ (sk-or-v1-…)', 'Вставьте ключ сюда. Используются только бесплатные модели «:free» — деньги не списываются'],
    models: [
      { id: 'openai/gpt-oss-120b:free', label: 'GPT-OSS 120B' },
      { id: 'deepseek/deepseek-chat-v3.1:free', label: 'DeepSeek V3.1' },
      { id: 'qwen/qwen3-235b-a22b:free', label: 'Qwen3 235B' },
      { id: 'meta-llama/llama-3.3-70b-instruct:free', label: 'Llama 3.3 70B' },
      { id: 'z-ai/glm-4.5-air:free', label: 'GLM 4.5 Air' },
    ],
    discoverModels: true,
    modelFilter: /:free$/,
    maxCharsPerRequest: 40_000,
    maxOutputTokens: 4_000,
    maxParallel: 2,
    secondsPerRequest: 40,
    dailyRequests: 50,
  },
  {
    id: SummaryProvider.CEREBRAS,
    name: 'Cerebras',
    free: false,
    access: 'trial',
    freeFor: 'Пробно: разовый кредит $5 на 30 дней, нужна банковская карта. Потом — платно',
    resetText: 'Минутный лимит — через минуту. Кредит не пополняется: когда он кончится или пройдут 30 дней, доступ приостановится',
    reset: { kind: 'none' },
    tagline: 'Очень быстрая генерация — в разы быстрее остальных',
    limits: 'Бесплатный тариф закрыт в июле 2026. Пробного кредита $5 хватит на много конспектов (≈ $0,35 за 1 млн токенов)',
    baseURL: 'https://api.cerebras.ai/v1',
    keyPlaceholder: 'csk-...',
    keyUrl: 'https://cloud.cerebras.ai',
    steps: ['Откройте cloud.cerebras.ai, зарегистрируйтесь и привяжите карту — придёт пробный кредит $5', 'Слева «API Keys» → скопируйте ключ (csk-…)', 'Вставьте ключ сюда и нажмите «Сохранить»'],
    models: [
      { id: 'gpt-oss-120b', label: 'GPT-OSS 120B', note: 'лучшее качество' },
      { id: 'qwen-3-235b-a22b-instruct-2507', label: 'Qwen3 235B' },
      { id: 'llama-3.3-70b', label: 'Llama 3.3 70B' },
      { id: 'llama3.1-8b', label: 'Llama 3.1 8B', note: 'самая быстрая' },
    ],
    discoverModels: true,
    maxCharsPerRequest: 16_000,
    maxOutputTokens: 4_000,
    maxParallel: 3,
    secondsPerRequest: 15,
  },
  {
    id: SummaryProvider.MISTRAL,
    name: 'Mistral',
    free: false,
    access: 'paid',
    freeFor: 'Бесплатный режим больше не даёт доступ к API (ошибка 402) — нужна предоплата',
    resetText: 'Минутный лимит — через минуту. Оплата по факту: пока есть предоплаченные кредиты',
    reset: { kind: 'none' },
    tagline: 'Хорошо пишет по-русски, недорого',
    limits: 'Платно по токенам (Small — дешёвая). 1 запрос в секунду',
    baseURL: 'https://api.mistral.ai/v1',
    keyPlaceholder: 'ключ Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    steps: ['Откройте console.mistral.ai и зарегистрируйтесь', 'Admin → Billing: включите pay-as-you-go и пополните кредиты', 'API Keys → «Create new key», скопируйте ключ и вставьте сюда'],
    models: [
      { id: 'mistral-medium-latest', label: 'Mistral Medium', note: 'лучшее качество' },
      { id: 'mistral-small-latest', label: 'Mistral Small', note: 'быстрее' },
      { id: 'open-mistral-nemo', label: 'Mistral Nemo' },
    ],
    discoverModels: false,
    maxCharsPerRequest: 60_000,
    maxOutputTokens: 4_000,
    maxParallel: 2,
    secondsPerRequest: 20,
  },
  {
    id: SummaryProvider.OPENAI_GPT4O,
    name: 'OpenAI',
    free: false,
    access: 'paid',
    freeFor: 'Платно с первого запроса',
    resetText: 'Минутный лимит — через минуту. Списывается с баланса, пока он есть',
    reset: { kind: 'none' },
    tagline: 'Качественнее на сложных темах',
    limits: '≈ 10 ₽ за час видео, списывается с баланса OpenAI',
    baseURL: 'https://api.openai.com/v1',
    keyPlaceholder: 'sk-...',
    keyUrl: 'https://platform.openai.com/api-keys',
    steps: ['Откройте platform.openai.com/api-keys', 'Пополните баланс и создайте ключ (sk-…)', 'Вставьте ключ сюда и нажмите «Сохранить»'],
    models: [
      { id: 'gpt-4o', label: 'GPT-4o' },
      { id: 'gpt-4o-mini', label: 'GPT-4o mini', note: 'дешевле' },
    ],
    discoverModels: false,
    maxCharsPerRequest: 80_000,
    maxOutputTokens: 6_000,
    maxParallel: 1,
    secondsPerRequest: 30,
  },
];

export const FREE_PROVIDERS = LLM_CATALOG.filter((p) => p.free).map((p) => p.id);

export function providerInfo(id: SummaryProvider): LlmProviderInfo {
  return LLM_CATALOG.find((p) => p.id === id) ?? LLM_CATALOG[0]!;
}

/** Подпись для конспекта и экспорта: «Gemini 2.5 Flash · Google Gemini (бесплатно)» */
export function providerLabel(id: SummaryProvider, model?: string): string {
  const info = providerInfo(id);
  const modelLabel = model ? info.models.find((m) => m.id === model)?.label ?? model : null;
  return `${modelLabel ? `${modelLabel} · ` : ''}${info.name}${info.free ? ' (бесплатно)' : ''}`;
}

const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** Смещение часового пояса от UTC в мс на момент date. */
function tzOffset(date: Date, timeZone: string): number {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    hour: 'numeric',
    minute: 'numeric',
    second: 'numeric',
  }).formatToParts(date);
  const get = (type: string): number => Number(parts.find((p) => p.type === type)?.value ?? 0);
  const asUtc = Date.UTC(get('year'), get('month') - 1, get('day'), get('hour') % 24, get('minute'), get('second'));
  return asUtc - Math.floor(date.getTime() / 1000) * 1000;
}

/** Ближайшая полночь в часовом поясе после now. */
export function nextMidnight(now: Date, timeZone: string): Date {
  const offset = tzOffset(now, timeZone);
  const localMidnight = Math.floor((now.getTime() + offset) / DAY) * DAY + DAY;
  // Повторный расчёт смещения — на случай перехода на летнее время в эту ночь
  return new Date(localMidnight - tzOffset(new Date(localMidnight - offset), timeZone));
}

/** Через сколько обновится дневной лимит: { at, inMs } или null, если время не фиксировано. */
export function nextDailyReset(info: LlmProviderInfo, now: Date = new Date()): { at: Date; inMs: number } | null {
  if (info.reset.kind !== 'midnight') return null;
  const at = nextMidnight(now, info.reset.timeZone);
  return { at, inMs: at.getTime() - now.getTime() };
}

/** «в 11:00 (через 5 ч 20 мин)» по времени пользователя. */
export function formatReset(reset: { at: Date; inMs: number }): string {
  const time = reset.at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  const minutes = Math.max(1, Math.round(reset.inMs / 60_000));
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  const left = h > 0 ? `${h} ч${m ? ` ${m} мин` : ''}` : `${m} мин`;
  return `в ${time} (через ${left})`;
}

export const ACCESS_LABELS: Record<Access, string> = { free: 'Бесплатно', trial: 'Пробно $5', paid: 'Платно' };
