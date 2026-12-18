import { DomainError, MissingApiKeyError } from '@domain/errors';
import { FREE_PROVIDERS, providerInfo } from '@domain/valueObjects/LlmCatalog';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import type { ILogger } from '@domain/ports/ILogger';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import type { ISummaryService } from '@domain/ports/ISummaryService';
import { summaryApiKey, type UserSettings } from '@domain/valueObjects/UserSettings';

type Services = Partial<Record<SummaryProvider, ISummaryService>>;

/** Ошибки провайдера, при которых конспект продолжает следующий бесплатный (ключ неверный — нет: о нём надо сказать) */
const SWITCH_ON = new Set(['RATE_LIMITED', 'PROVIDER_UNAVAILABLE', 'SUMMARIZATION_FAILED']);

/** Первое предложение ошибки без префикса «Провайдер:» — коротко и по делу. */
function shortReason(message: string): string {
  const text = message.replace(/^[^:]{1,40}:\s*/, '').split(/(?<=[.!?])\s/)[0] ?? message;
  return text.length > 140 ? `${text.slice(0, 137)}…` : text;
}

export function switchNotice(from: SummaryProvider, to: SummaryProvider, message: string): string {
  return `${providerInfo(from).name} не сработал (${shortReason(message).replace(/[.]$/, '')}), поэтому конспект пишет ${providerInfo(to).name}.`;
}

/**
 * Стратегия: провайдер, выбранный в настройках (по умолчанию бесплатный Groq). Если у него
 * кончился бесплатный лимит, конспект продолжает следующий бесплатный провайдер, для которого
 * указан ключ: готовые части берутся из общего кэша, работа не теряется.
 */
export class SummaryServiceFactory {
  constructor(
    private readonly services: Services,
    private readonly settings: ISettingsRepository,
    private readonly logger?: ILogger,
  ) {}

  /** Провайдеры по очереди: выбранный, затем бесплатные с ключами (Groq первым). */
  static chain(settings: UserSettings): SummaryProvider[] {
    const order = [settings.summaryProvider, ...FREE_PROVIDERS];
    return [...new Set(order)].filter((p) => summaryApiKey(settings, p) !== null);
  }

  async getService(): Promise<{ service: ISummaryService; provider: SummaryProvider }> {
    const settings = await this.settings.get();
    const chain = SummaryServiceFactory.chain(settings).filter((p) => this.services[p]);
    const first = chain[0];
    if (!first) {
      throw new MissingApiKeyError(
        settings.summaryProvider === SummaryProvider.OPENAI_GPT4O ? 'groq' : settings.summaryProvider,
        settings.summaryProvider === SummaryProvider.OPENAI_GPT4O
          ? 'Выбран GPT-4o, но ключ OpenAI не указан. Добавьте ключ OpenAI или бесплатный ключ Groq в настройках ⚙️.'
          : undefined,
      );
    }
    if (chain.length === 1) return { service: this.services[first]!, provider: first };

    const services = this.services;
    const logger = this.logger;
    const service: ISummaryService = {
      async generate(...args) {
        let lastError: unknown;
        const [transcript, videoType, screenshots, options] = args;
        for (const [i, provider] of chain.entries()) {
          try {
            return await services[provider]!.generate(transcript, videoType, screenshots, options);
          } catch (error) {
            // На другой провайдер переходим при лимите или если провайдер недоступен (страна);
            // прочие ошибки показываем как есть
            if (!(error instanceof DomainError) || !SWITCH_ON.has(error.code)) throw error;
            logger?.warn('provider rate limited, switching', { from: provider });
            lastError = error;
            const next = chain[i + 1];
            if (next) {
              const notice = switchNotice(provider, next, error.message);
              options?.onNotice?.(notice);
              options?.onProgress?.({ progress: 0, stage: `Переключаемся на ${providerInfo(next).name}…` });
            }
          }
        }
        throw lastError;
      },
    };
    return { service, provider: first };
  }
}
