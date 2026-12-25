// Конспект через любую OpenAI-совместимую нейросеть: модели, параллельность, прогресс, ошибки.
import OpenAI from 'openai';
import { summarizeTranscript } from '@shared/summarize';
import type { ChatPrompt } from '@shared/prompts';
import { isJsonModeUnsupported, isModelUnavailable, rankModels, reasoningParams } from '@shared/modelSelection';
import { ModelRouter, parseRateLimit, RateLimitExhaustedError, SkipModelError, type RateLimitInfo } from '@shared/modelRouter';
import { LlmResponseCache } from '../../adapters/LlmResponseCache';
import { isBadKeyMessage, isLocationBlocked, unwrapArrayErrors } from './providerFetch';
import type { Screenshot } from '@domain/entities/Screenshot';
import type { Summary } from '@domain/entities/Summary';
import type { Transcript } from '@domain/entities/Transcript';
import { InvalidApiKeyError, MissingApiKeyError, SummarizationError } from '@domain/errors';
import type { ILogger } from '@domain/ports/ILogger';
import type { ISummaryService, SummaryOptions } from '@domain/ports/ISummaryService';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import { formatReset, nextDailyReset, type LlmProviderInfo } from '@domain/valueObjects/LlmCatalog';
import { Timestamp } from '@domain/valueObjects/Timestamp';
import { selectedModel, summaryApiKey } from '@domain/valueObjects/UserSettings';
import type { VideoType } from '@domain/valueObjects/VideoType';

/**
 * Общая реализация для любого OpenAI-совместимого API: Groq, Gemini, OpenRouter, Cerebras,
 * Mistral, OpenAI. Настройки провайдера (адрес, модели, лимиты) — в каталоге LlmCatalog.
 */
export class OpenAICompatibleSummaryProvider implements ISummaryService {
  constructor(
    private readonly config: LlmProviderInfo,
    private readonly settings: ISettingsRepository,
    private readonly logger: ILogger,
  ) {}

  private get preference(): string[] {
    return this.config.models.map((m) => m.id);
  }

  private readonly unavailable = new Set<string>();
  /** Помнит, какие модели упёрлись в лимит и до какого времени — между «Повторить» тоже */
  private readonly router = new ModelRouter();
  private cache: LlmResponseCache | null = null;
  private readonly loggedModels = new Set<string>();
  private discovered: { key: string; models: string[]; at: number } | null = null;

  /** Список моделей у провайдера (кэш на час) → кандидаты в порядке предпочтения. */
  private async candidateModels(client: OpenAI, apiKey: string): Promise<string[]> {
    if (!this.config.discoverModels) return this.preference;
    if (!this.discovered || this.discovered.key !== apiKey || Date.now() - this.discovered.at > 3_600_000) {
      try {
        const page = await client.models.list();
        const strip = this.config.stripModelPrefix;
        const ids = page.data.map((m) => (strip && m.id.startsWith(strip) ? m.id.slice(strip.length) : m.id));
        const filter = this.config.modelFilter;
        this.discovered = { key: apiKey, models: filter ? ids.filter((id) => filter.test(id)) : ids, at: Date.now() };
        this.unavailable.clear();
      } catch (error) {
        this.logger.warn('models list failed, using defaults', { error: String(error) });
        return this.preference;
      }
    }
    const ranked = rankModels(this.preference, this.discovered.models);
    return this.config.keepPreferred ? [...this.preference, ...ranked.filter((m) => !this.preference.includes(m))] : ranked;
  }

  async generate(
    transcript: Transcript,
    videoType: VideoType,
    screenshots: Screenshot[] = [],
    options: SummaryOptions = { language: 'ru' },
  ): Promise<Summary> {
    const settings = await this.settings.get();
    const apiKey = summaryApiKey(settings, this.config.id);
    if (!apiKey) throw new MissingApiKeyError(this.config.id);
    // Модель, выбранная в настройках; null — «Авто»
    const chosen = selectedModel(settings, this.config.id);

    const client = new OpenAI({
      apiKey,
      baseURL: this.config.baseURL,
      dangerouslyAllowBrowser: true,
      fetch: unwrapArrayErrors,
      // 429 разбираем сами (переключение на другую модель); SDK повторяет только сбои сети —
      // один раз, иначе зависший запрос с повторами тянется до 9 минут
      maxRetries: 1,
      timeout: 150_000,
    });
    // Общий для всех провайдеров: при переключении на другой провайдер готовые части тоже не теряются
    this.cache ??= new LlmResponseCache('llm');
    const cache = this.cache;
    void cache.prune().catch(() => undefined);

    const discovered = await this.candidateModels(client, apiKey);
    // Выбранная модель — первой; остальные остаются запасными на случай лимита
    const candidates = chosen ? [chosen, ...discovered.filter((m) => m !== chosen)] : discovered;
    // Модели для параллельных потоков: выбранная или лучшие из каталога (качество конспекта)
    const lanePool = (): string[] => {
      const usable = candidates.filter((m) => !this.unavailable.has(m));
      if (chosen && usable.includes(chosen)) return [chosen];
      const preferred = usable.filter((m) => this.preference.includes(m));
      return preferred.length > 0 ? preferred : usable;
    };
    // С выбранной моделью — не больше 2 потоков: у одной модели один лимит в минуту
    const parallel = Math.max(1, Math.min(this.config.maxParallel, chosen ? 2 : lanePool().length));
    const used = new Map<string, number>();
    const maxTokens = (prompt: ChatPrompt): number => Math.min(this.config.maxOutputTokens, prompt.maxTokens ?? this.config.maxOutputTokens);

    /** Один запрос к конкретной модели (с повтором без JSON-режима, если он не поддерживается). */
    const ask = async (model: string, prompt: ChatPrompt, lane: number): Promise<string> => {
      // Сначала с JSON-режимом и ограничением рассуждений; если провайдер отверг запрос (400),
      // повторяем «голым» запросом без дополнительных параметров
      for (const jsonMode of [true, false]) {
        try {
          const response = await client.chat.completions.create({
            model,
            temperature: 0.3,
            max_tokens: maxTokens(prompt),
            ...(jsonMode ? { response_format: { type: 'json_object' as const }, ...reasoningParams(model) } : {}),
            messages: [
              { role: 'system', content: prompt.system },
              { role: 'user', content: prompt.user },
            ],
          });
          if (!this.loggedModels.has(model)) this.logger.info('llm model', { provider: this.config.id, model, lane });
          this.loggedModels.add(model);
          used.set(model, (used.get(model) ?? 0) + 1);
          return response.choices[0]?.message.content ?? '';
        } catch (error) {
          const status = error instanceof OpenAI.APIError ? error.status : undefined;
          const message = error instanceof Error ? error.message : String(error);
          // Блокировка по стране и неверный ключ — у всех моделей одинаково, перебирать нечего
          if (isLocationBlocked(message) || isBadKeyMessage(message)) throw error;
          if (jsonMode && isJsonModeUnsupported(status, message)) continue;
          if (isModelUnavailable(status, message)) {
            this.logger.warn('model unavailable, trying next', { model, status });
            this.unavailable.add(model);
            throw new SkipModelError(model);
          }
          if (jsonMode && status === 400 && !isLocationBlocked(message) && !isBadKeyMessage(message)) {
            this.logger.warn('request rejected, retrying without extra params', { model, message });
            continue;
          }
          if (isModelUnavailable(status, message)) {
            this.logger.warn('model unavailable, trying next', { model, status });
            this.unavailable.add(model);
            throw new SkipModelError(model);
          }
          throw error;
        }
      }
      throw new SkipModelError(model);
    };

    const rateLimit = (error: unknown): RateLimitInfo | null => {
      if (!(error instanceof OpenAI.RateLimitError)) return null;
      const info = parseRateLimit(error.message, error.headers?.get?.('retry-after') ?? null);
      this.logger.warn('rate limited, switching model', { waitMs: info.waitMs, daily: info.daily });
      return info;
    };

    // Последнее сообщение о прогрессе — чтобы во время ожидания лимита показать, где мы
    const last: { progress: number; etaSeconds?: number; done: number; total: number; at: number } = { progress: 0, done: 0, total: 1, at: Date.now() };
    // Внутри долгого запроса процент плавно растёт по типичной скорости (не выше 90% шага),
    // чтобы полоса не стояла на месте минуту
    const ticker = setInterval(() => {
      const expected = this.config.secondsPerRequest * 1000;
      const fraction = Math.min(0.9, (Date.now() - last.at) / expected);
      const progress = Math.min(99, Math.round(((last.done + fraction) / last.total) * 100));
      if (progress > last.progress) {
        last.progress = progress;
        const left = last.etaSeconds !== undefined ? Math.max(1, Math.round(last.etaSeconds - (Date.now() - last.at) / 1000)) : undefined;
        options.onProgress?.({ progress, stage: `Пишем конспект · ${this.config.name}`, ...(left !== undefined ? { etaSeconds: left } : {}) });
      }
    }, 3_000);

    const complete = async (prompt: ChatPrompt, lane = 0): Promise<string> => {
      const key = await cache.key([prompt.system, prompt.user, String(maxTokens(prompt))]);
      const cached = await cache.get(key);
      if (cached !== null) return cached;
      // Поток начинает со «своей» модели, при лимите или недоступности идёт по общему списку
      const pool = lanePool();
      const own = pool[lane % Math.max(1, pool.length)];
      const order = (own ? [own, ...candidates.filter((m) => m !== own)] : candidates).filter((m) => !this.unavailable.has(m));
      const answer = await this.router.run(order, (model) => ask(model, prompt, lane), rateLimit, (ms) => {
        const sec = Math.ceil(ms / 1000);
        options.onProgress?.({
          progress: last.progress,
          stage: `Ждём бесплатный лимит ${this.config.name}: ещё ~${sec} сек`,
          etaSeconds: (last.etaSeconds ?? 0) + sec,
        });
      });
      await cache.set(key, answer);
      return answer;
    };

    try {
      const raw = await summarizeTranscript(complete, {
        segments: transcript.segments.map((s) => ({ start: s.start.seconds, text: s.text })),
        videoType,
        language: options.language,
        maxCharsPerRequest: this.config.maxCharsPerRequest,
        parallel,
        secondsPerStep: this.config.secondsPerRequest,
        screenshotTimestamps: screenshots.map((s) => s.timestamp.seconds),
        ...(options.title ? { title: options.title } : {}),
        onProgress: (done, total, etaSeconds) => {
          last.done = done;
          last.total = total;
          last.at = Date.now();
          last.progress = Math.max(last.progress, Math.round((done / total) * 100));
          if (etaSeconds !== undefined) last.etaSeconds = etaSeconds;
          options.onProgress?.({
            progress: last.progress,
            // Без «шаг N из M»: пользователю важны процент и оставшееся время
            stage: `Пишем конспект · ${this.config.name}`,
            ...(etaSeconds !== undefined ? { etaSeconds } : {}),
          });
        },
      });
      clearInterval(ticker);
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
        provider: this.config.id,
        ...(mostUsed(used) ? { model: mostUsed(used)! } : {}),
      };
    } catch (error) {
      clearInterval(ticker);
      this.logger.error('llm request failed', { provider: this.config.id, error: String(error) });
      const name = this.config.name;
      const blocked = error instanceof OpenAI.APIError && isLocationBlocked(error.message);
      if (blocked) {
        throw new SummarizationError(
          `${name} недоступен в вашей стране (Google не пускает к Gemini API без VPN). Включите VPN или выберите Groq / OpenRouter в строке «Нейросеть».`,
          'PROVIDER_UNAVAILABLE',
        );
      }
      if (error instanceof OpenAI.AuthenticationError || error instanceof OpenAI.PermissionDeniedError) {
        throw new InvalidApiKeyError(this.config.id);
      }
      if (error instanceof OpenAI.BadRequestError && isBadKeyMessage(error.message)) {
        throw new InvalidApiKeyError(this.config.id);
      }
      if (error instanceof RateLimitExhaustedError) {
        const minutes = Math.max(1, Math.ceil(error.waitMs / 60_000));
        const dailyReset = error.daily ? nextDailyReset(this.config) : null;
        const when = dailyReset
          ? `${formatReset(dailyReset)}, когда лимит обновится,`
          : minutes >= 90
            ? `через ~${Math.round(minutes / 60)} ч`
            : `через ~${minutes} мин`;
        throw new SummarizationError(
          `${error.daily ? 'Дневной' : 'Бесплатный'} лимит ${name} исчерпан у всех моделей. ` +
            `Готовые части сохранены — нажмите «Повторить» ${when} или выберите другой бесплатный провайдер в настройках ⚙️: конспект продолжится с места остановки.`,
          'RATE_LIMITED',
        );
      }
      if (error instanceof OpenAI.RateLimitError) {
        throw new SummarizationError(
          this.config.free
            ? `Достигнут бесплатный лимит ${name}. Подождите минуту и нажмите «Повторить» — готовые части сохранены.`
            : `${name}: превышен лимит или закончился баланс.`,
          'RATE_LIMITED',
        );
      }
      if (error instanceof OpenAI.APIError && error.status === 402) {
        throw new SummarizationError(
          `${name}: нет оплаченного доступа к API (закончился кредит или бесплатный режим не даёт API). Пополните баланс или выберите бесплатного провайдера в настройках ⚙️.`,
          'RATE_LIMITED',
        );
      }
      if (error instanceof SkipModelError || error instanceof OpenAI.NotFoundError) {
        throw new SummarizationError(
          `${name}: ни одна модель не подошла для конспекта. Выберите другую модель или нейросеть в строке «Нейросеть».`,
          'PROVIDER_UNAVAILABLE',
        );
      }
      if (error instanceof OpenAI.NotFoundError) {
        throw new SummarizationError('У провайдера ИИ не нашлось подходящей модели. Попробуйте позже или выберите другого провайдера в настройках ⚙️.');
      }
      if (error instanceof OpenAI.APIConnectionError) {
        throw new SummarizationError('Нет соединения с сервисом ИИ. Проверьте интернет и попробуйте снова.');
      }
      throw new SummarizationError(`${name}: не удалось создать конспект — ${error instanceof Error ? error.message : String(error)}. Попробуйте другую нейросеть в строке «Нейросеть».`);
    }
  }
}

function mostUsed(used: Map<string, number>): string | null {
  let best: string | null = null;
  for (const [model, n] of used) if (best === null || n > (used.get(best) ?? 0)) best = model;
  return best;
}
