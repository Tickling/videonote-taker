import OpenAI from 'openai';
import { summarizeTranscript } from '@shared/summarize';
import type { ChatPrompt } from '@shared/prompts';
import { isJsonModeUnsupported, isModelUnavailable, rankModels, reasoningParams } from '@shared/modelSelection';
import type { Screenshot } from '@domain/entities/Screenshot';
import type { Summary } from '@domain/entities/Summary';
import type { Transcript } from '@domain/entities/Transcript';
import { InvalidApiKeyError, MissingApiKeyError, SummarizationError } from '@domain/errors';
import type { ILogger } from '@domain/ports/ILogger';
import type { ISummaryService, SummaryOptions } from '@domain/ports/ISummaryService';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import type { SummaryProvider } from '@domain/valueObjects/Providers';
import { Timestamp } from '@domain/valueObjects/Timestamp';
import type { UserSettings } from '@domain/valueObjects/UserSettings';
import type { VideoType } from '@domain/valueObjects/VideoType';

export interface ProviderConfig {
  provider: SummaryProvider;
  keyName: 'groq' | 'openai';
  baseURL?: string;
  /** Модели в порядке предпочтения; доступные уточняются у API */
  models: readonly string[];
  discoverModels: boolean;
  /** Символов транскрипта на запрос (бесплатный Groq ограничен ~12k токенов/мин) */
  maxCharsPerRequest: number;
  maxOutputTokens: number;
  /**
   * Сколько частей писать одновременно, каждую — в своей модели. У бесплатного Groq лимит
   * токенов в минуту у каждой модели свой, поэтому несколько моделей дают кратный прирост.
   */
  maxParallel?: number;
}

/** Общая реализация для любого OpenAI-совместимого API (Groq, OpenAI). */
export abstract class OpenAICompatibleSummaryProvider implements ISummaryService {
  protected constructor(
    private readonly config: ProviderConfig,
    private readonly settings: ISettingsRepository,
    private readonly logger: ILogger,
  ) {}

  protected abstract pickKey(settings: UserSettings): string | null;

  private readonly unavailable = new Set<string>();
  private readonly loggedModels = new Set<string>();
  private discovered: { key: string; models: string[]; at: number } | null = null;

  /** Список моделей у провайдера (кэш на час) → кандидаты в порядке предпочтения. */
  private async candidateModels(client: OpenAI, apiKey: string): Promise<string[]> {
    if (!this.config.discoverModels) return [...this.config.models];
    if (!this.discovered || this.discovered.key !== apiKey || Date.now() - this.discovered.at > 3_600_000) {
      try {
        const page = await client.models.list();
        this.discovered = { key: apiKey, models: page.data.map((m) => m.id), at: Date.now() };
        this.unavailable.clear();
      } catch (error) {
        this.logger.warn('models list failed, using defaults', { error: String(error) });
        return [...this.config.models];
      }
    }
    return rankModels(this.config.models, this.discovered.models);
  }

  async generate(
    transcript: Transcript,
    videoType: VideoType,
    screenshots: Screenshot[] = [],
    options: SummaryOptions = { language: 'ru' },
  ): Promise<Summary> {
    const apiKey = this.pickKey(await this.settings.get());
    if (!apiKey) throw new MissingApiKeyError(this.config.keyName);

    const client = new OpenAI({
      apiKey,
      ...(this.config.baseURL ? { baseURL: this.config.baseURL } : {}),
      dangerouslyAllowBrowser: true,
      maxRetries: 6, // SDK соблюдает retry-after при 429
      timeout: 180_000,
    });

    const candidates = await this.candidateModels(client, apiKey);
    // Модели для параллельных потоков — только из списка предпочтений (качество конспекта)
    const lanePool = (): string[] => {
      const usable = candidates.filter((m) => !this.unavailable.has(m));
      const preferred = usable.filter((m) => this.config.models.includes(m));
      return preferred.length > 0 ? preferred : usable;
    };
    const parallel = Math.max(1, Math.min(this.config.maxParallel ?? 1, lanePool().length));
    const complete = async (prompt: ChatPrompt, lane = 0): Promise<string> => {
      let lastError: unknown = null;
      // Поток начинает со «своей» модели; если она недоступна — идёт по общему списку
      const pool = lanePool();
      const own = pool[lane % Math.max(1, pool.length)];
      const order = own ? [own, ...candidates.filter((m) => m !== own)] : candidates;
      for (const model of order) {
        if (this.unavailable.has(model)) continue;
        for (const jsonMode of [true, false]) {
          try {
            const response = await client.chat.completions.create({
              model,
              temperature: 0.3,
              max_tokens: Math.min(this.config.maxOutputTokens, prompt.maxTokens ?? this.config.maxOutputTokens),
              ...(jsonMode ? { response_format: { type: 'json_object' as const } } : {}),
              ...reasoningParams(model),
              messages: [
                { role: 'system', content: prompt.system },
                { role: 'user', content: prompt.user },
              ],
            });
            if (!this.loggedModels.has(model)) this.logger.info('llm model', { provider: this.config.provider, model, lane });
            this.loggedModels.add(model);
            return response.choices[0]?.message.content ?? '';
          } catch (error) {
            lastError = error;
            const status = error instanceof OpenAI.APIError ? error.status : undefined;
            const message = error instanceof Error ? error.message : String(error);
            if (jsonMode && isJsonModeUnsupported(status, message)) continue;
            if (isModelUnavailable(status, message)) {
              this.logger.warn('model unavailable, trying next', { model, status });
              this.unavailable.add(model);
              break;
            }
            throw error;
          }
        }
      }
      throw lastError ?? new Error('Нет доступных моделей');
    };

    try {
      const raw = await summarizeTranscript(complete, {
        segments: transcript.segments.map((s) => ({ start: s.start.seconds, text: s.text })),
        videoType,
        language: options.language,
        maxCharsPerRequest: this.config.maxCharsPerRequest,
        parallel,
        screenshotTimestamps: screenshots.map((s) => s.timestamp.seconds),
        ...(options.title ? { title: options.title } : {}),
        onProgress: (done, total, etaSeconds) =>
          options.onProgress?.({
            progress: Math.round((done / total) * 100),
            stage: total > 1 ? `Пишем конспект: шаг ${Math.min(done + 1, total)} из ${total}…` : 'Пишем конспект…',
            ...(etaSeconds !== undefined ? { etaSeconds } : {}),
          }),
      });
      return {
        shortResume: raw.shortResume,
        detailedNotes: raw.detailedNotes,
        keyPoints: raw.keyPoints.map((k) => ({ text: k.text, timestamp: Timestamp.of(k.timestamp) })),
        quotes: raw.quotes.map((q) => ({ text: q.text, timestamp: Timestamp.of(q.timestamp) })),
        ideas: raw.ideas,
        conclusions: raw.conclusions,
        characters: raw.characters,
        rating: raw.rating,
        furtherReading: raw.furtherReading,
        example: raw.example,
        videoType: raw.videoType as VideoType,
        autoDetected: raw.autoDetected,
        provider: this.config.provider,
      };
    } catch (error) {
      this.logger.error('llm request failed', { provider: this.config.provider, error: String(error) });
      if (error instanceof OpenAI.AuthenticationError) throw new InvalidApiKeyError(this.config.keyName);
      if (error instanceof OpenAI.RateLimitError) {
        throw new SummarizationError(
          this.config.keyName === 'groq'
            ? 'Достигнут бесплатный лимит Groq. Подождите минуту и нажмите «Повторить».'
            : 'OpenAI: превышен лимит или закончился баланс.',
          'RATE_LIMITED',
        );
      }
      if (error instanceof OpenAI.NotFoundError) {
        throw new SummarizationError('У провайдера ИИ не нашлось подходящей модели. Попробуйте позже или выберите другого провайдера в настройках ⚙️.');
      }
      if (error instanceof OpenAI.APIConnectionError) {
        throw new SummarizationError('Нет соединения с сервисом ИИ. Проверьте интернет и попробуйте снова.');
      }
      throw new SummarizationError(`Не удалось создать конспект: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
}
