import { SummaryProvider, TranscriptionProvider } from './Providers';
import { VideoType } from './VideoType';

/** Вкладки под формой в окне расширения: «Кратко» (3 мысли), скриншоты, полный конспект, транскрипт */
export type PopupTab = 'brief' | 'screenshots' | 'summary' | 'transcript';
export const POPUP_TABS: readonly PopupTab[] = ['brief', 'summary', 'transcript', 'screenshots'];

/** Какие главные кнопки показывать в окне расширения */
export type MainActions = 'summary' | 'podcast' | 'both';
export const MAIN_ACTIONS: readonly MainActions[] = ['summary', 'podcast', 'both'];

export interface UserSettings {
  /** Чем транскрибировать, если автосубтитров нет. SUBTITLES = только субтитры. */
  transcriptionProvider: TranscriptionProvider;
  summaryProvider: SummaryProvider;
  openaiApiKey: string | null;
  groqApiKey: string | null;
  /** Ключи остальных провайдеров (Gemini, OpenRouter, Cerebras, Mistral) */
  extraApiKeys: Partial<Record<SummaryProvider, string>>;
  /** Выбранная модель у каждого провайдера; нет записи — «Авто» (лучшая доступная) */
  summaryModels: Partial<Record<SummaryProvider, string>>;
  /** Что показывать внизу окна расширения */
  popupTabs: PopupTab[];
  /** «Создать конспект», «Создать подкаст» или обе кнопки */
  mainActions: MainActions;
  defaultLanguage: string;
  defaultVideoType: VideoType;
  backendUrl: string;
}

export const DEFAULT_BACKEND_URL = 'http://localhost:3000';

export const DEFAULT_SETTINGS: UserSettings = {
  transcriptionProvider: TranscriptionProvider.SUBTITLES,
  summaryProvider: SummaryProvider.GROQ,
  openaiApiKey: null,
  groqApiKey: null,
  extraApiKeys: {},
  summaryModels: {},
  popupTabs: ['brief', 'summary', 'transcript', 'screenshots'],
  mainActions: 'summary',
  defaultLanguage: 'ru',
  defaultVideoType: VideoType.AUTO,
  backendUrl: DEFAULT_BACKEND_URL,
};

export function normalizeApiKey(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  return trimmed.length > 0 ? trimmed : null;
}

/** Ключ провайдера конспекта (у Groq и OpenAI — свои поля, они нужны и для транскрибации). */
export function summaryApiKey(settings: UserSettings, provider: SummaryProvider = settings.summaryProvider): string | null {
  if (provider === SummaryProvider.GROQ) return settings.groqApiKey;
  if (provider === SummaryProvider.OPENAI_GPT4O) return settings.openaiApiKey;
  return normalizeApiKey(settings.extraApiKeys?.[provider]);
}

/** Есть ли хоть один ключ для конспекта (иначе показываем подсказку «получите ключ»). */
export function hasAnySummaryKey(settings: UserSettings): boolean {
  return Object.values(SummaryProvider).some((p) => summaryApiKey(settings, p) !== null);
}

/** Выбранная модель провайдера или null («Авто»). */
export function selectedModel(settings: UserSettings, provider: SummaryProvider = settings.summaryProvider): string | null {
  return settings.summaryModels?.[provider]?.trim() || null;
}
