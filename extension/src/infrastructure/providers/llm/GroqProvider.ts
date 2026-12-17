import type { ILogger } from '@domain/ports/ILogger';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { LLM_CATALOG, providerInfo, type LlmProviderInfo } from '@domain/valueObjects/LlmCatalog';
import { OpenAICompatibleSummaryProvider } from './OpenAICompatibleSummaryProvider';

// VITE_GROQ_BASE_URL — только для e2e-сборки с поддельным сервером
export const GROQ_BASE_URL = import.meta.env.VITE_GROQ_BASE_URL || providerInfo(SummaryProvider.GROQ).baseURL;

/** Запись каталога с учётом подмены адреса для e2e. */
export function runtimeInfo(id: SummaryProvider): LlmProviderInfo {
  const info = providerInfo(id);
  return id === SummaryProvider.GROQ ? { ...info, baseURL: GROQ_BASE_URL } : info;
}

/** Бесплатно: Groq через OpenAI SDK с другим baseURL. */
export class GroqProvider extends OpenAICompatibleSummaryProvider {
  constructor(settings: ISettingsRepository, logger: ILogger) {
    super(runtimeInfo(SummaryProvider.GROQ), settings, logger);
  }
}

/** По провайдеру конспекта на каждую запись каталога. */
export function createSummaryProviders(settings: ISettingsRepository, logger: ILogger): Record<SummaryProvider, OpenAICompatibleSummaryProvider> {
  return Object.fromEntries(
    LLM_CATALOG.map((info) => [info.id, new OpenAICompatibleSummaryProvider(runtimeInfo(info.id), settings, logger.child(info.id))]),
  ) as Record<SummaryProvider, OpenAICompatibleSummaryProvider>;
}
