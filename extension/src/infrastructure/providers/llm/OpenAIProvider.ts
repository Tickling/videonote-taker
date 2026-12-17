import type { ILogger } from '@domain/ports/ILogger';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import { providerInfo } from '@domain/valueObjects/LlmCatalog';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { OpenAICompatibleSummaryProvider } from './OpenAICompatibleSummaryProvider';

export const OPENAI_MODEL = 'gpt-4o';

/** Платно: OpenAI GPT-4o. */
export class OpenAIProvider extends OpenAICompatibleSummaryProvider {
  constructor(settings: ISettingsRepository, logger: ILogger) {
    super(providerInfo(SummaryProvider.OPENAI_GPT4O), settings, logger);
  }
}
