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

export interface LlmProviderInfo {
  id: SummaryProvider;
  name: string;
  free: boolean;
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
  /** Убрать префикс из id моделей в списке API (Gemini отдаёт «models/gemini-…») */
  stripModelPrefix?: string;
  /** Символов транскрипта на один запрос — зависит от лимита токенов в минуту */
  maxCharsPerRequest: number;
  maxOutputTokens: number;
  /** Сколько частей длинного видео писать одновременно */
  maxParallel: number;
}

export const LLM_CATALOG: readonly LlmProviderInfo[] = [
  {
    id: SummaryProvider.GROQ,
    name: 'Groq',
    free: true,
    tagline: 'Быстрый, ключ за 2 минуты. Хорош для видео до часа',
    limits: 'Лимит токенов в минуту и в день у каждой модели свой, поэтому части пишутся сразу в нескольких моделях',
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
  },
  {
    id: SummaryProvider.GEMINI,
    name: 'Google Gemini',
    free: true,
    tagline: 'Самый быстрый для длинных видео: читает весь ролик за 1–2 запроса',
    limits: 'Около 10 запросов в минуту и 250 в день (Flash), 1000 в день (Flash-Lite). В некоторых странах доступен только через VPN',
    baseURL: 'https://generativelanguage.googleapis.com/v1beta/openai/',
    keyPlaceholder: 'AIza...',
    keyUrl: 'https://aistudio.google.com/apikey',
    steps: ['Откройте aistudio.google.com/apikey и войдите в аккаунт Google', 'Нажмите «Create API key», скопируйте ключ (AIza…)', 'Вставьте ключ сюда и нажмите «Сохранить». Карта не нужна'],
    models: [
      { id: 'gemini-2.5-flash', label: 'Gemini 2.5 Flash', note: 'лучшее качество' },
      { id: 'gemini-2.5-flash-lite', label: 'Gemini 2.5 Flash-Lite', note: 'быстрее, больше лимит' },
      { id: 'gemini-2.0-flash', label: 'Gemini 2.0 Flash' },
    ],
    discoverModels: true,
    modelFilter: /^gemini-[\d.]+-(flash|pro)/,
    stripModelPrefix: 'models/',
    // Окно 1 млн токенов: 5-часовое видео — 2 части вместо 30+
    maxCharsPerRequest: 200_000,
    maxOutputTokens: 8_000,
    maxParallel: 2,
  },
  {
    id: SummaryProvider.OPENROUTER,
    name: 'OpenRouter',
    free: true,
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
  },
  {
    id: SummaryProvider.CEREBRAS,
    name: 'Cerebras',
    free: true,
    tagline: 'Очень быстрая генерация — в разы быстрее остальных',
    limits: 'До 1 млн токенов в день, около 30 запросов в минуту',
    baseURL: 'https://api.cerebras.ai/v1',
    keyPlaceholder: 'csk-...',
    keyUrl: 'https://cloud.cerebras.ai',
    steps: ['Откройте cloud.cerebras.ai и зарегистрируйтесь (бесплатно)', 'Слева «API Keys» → скопируйте ключ (csk-…)', 'Вставьте ключ сюда и нажмите «Сохранить»'],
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
  },
  {
    id: SummaryProvider.MISTRAL,
    name: 'Mistral',
    free: true,
    tagline: 'Большой бесплатный лимит, хорошо пишет по-русски',
    limits: 'Бесплатный тариф «Experiment»: 1 запрос в секунду, нужен номер телефона при регистрации',
    baseURL: 'https://api.mistral.ai/v1',
    keyPlaceholder: 'ключ Mistral',
    keyUrl: 'https://console.mistral.ai/api-keys',
    steps: ['Откройте console.mistral.ai, зарегистрируйтесь и выберите бесплатный план «Experiment»', 'API Keys → «Create new key», скопируйте ключ', 'Вставьте ключ сюда и нажмите «Сохранить»'],
    models: [
      { id: 'mistral-medium-latest', label: 'Mistral Medium', note: 'лучшее качество' },
      { id: 'mistral-small-latest', label: 'Mistral Small', note: 'быстрее' },
      { id: 'open-mistral-nemo', label: 'Mistral Nemo' },
    ],
    discoverModels: false,
    maxCharsPerRequest: 60_000,
    maxOutputTokens: 4_000,
    maxParallel: 2,
  },
  {
    id: SummaryProvider.OPENAI_GPT4O,
    name: 'OpenAI',
    free: false,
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
