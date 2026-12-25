// Распределение запросов по моделям с учётом лимитов. У бесплатного Groq лимиты свои у каждой
// модели: упёрлись в лимит одной — запрос уходит в следующую, а не ждёт и не падает целиком.
// Короткое ожидание (минутный лимит) пережидаем сами; долгое (дневной лимит у всех моделей) —
// понятная ошибка с временем, когда можно продолжить.

export interface RateLimitInfo {
  waitMs: number;
  /** Дневной лимит (токены или запросы в день) — ждать долго */
  daily: boolean;
}

const DEFAULT_WAIT_MS = 60_000;

/** «Please try again in 1h2m3.5s» / «7m12.5s» / «12.3s» / «450ms» → миллисекунды. */
export function parseTryAgain(message: string): number | null {
  const match = message.match(/try again in\s+((?:\d+(?:\.\d+)?(?:h|ms|m|s))+)/i);
  if (!match?.[1]) return null;
  let total = 0;
  for (const [, value, unit] of match[1].matchAll(/(\d+(?:\.\d+)?)(h|ms|m|s)/g)) {
    const n = Number(value);
    total += unit === 'h' ? n * 3_600_000 : unit === 'm' ? n * 60_000 : unit === 's' ? n * 1000 : n;
  }
  return Math.ceil(total);
}

/** Сколько ждать и какой это лимит — по тексту ошибки 429 и заголовку retry-after. */
export function parseRateLimit(message: string, retryAfter?: string | null): RateLimitInfo {
  const daily = /per day|\bTPD\b|\bRPD\b|daily/i.test(message);
  const fromMessage = parseTryAgain(message);
  const fromHeader = retryAfter && /^\d+(\.\d+)?$/.test(retryAfter.trim()) ? Number(retryAfter) * 1000 : null;
  return { waitMs: fromMessage ?? fromHeader ?? DEFAULT_WAIT_MS, daily };
}

/** Все подходящие модели упёрлись в лимит, и ждать дольше разумного. */
export class RateLimitExhaustedError extends Error {
  constructor(
    readonly waitMs: number,
    readonly daily: boolean,
  ) {
    super(`Лимит запросов исчерпан у всех моделей, ждать ~${Math.ceil(waitMs / 60_000)} мин`);
    this.name = 'RateLimitExhaustedError';
  }
}

/** Модель недоступна для этого ключа (удалена, нет доступа) — пропустить навсегда. */
export class SkipModelError extends Error {
  constructor(readonly model: string) {
    super(`Модель ${model} недоступна`);
    this.name = 'SkipModelError';
  }
}

export interface ModelRouterOptions {
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  /** Дольше этого не ждём, а сообщаем пользователю */
  maxWaitMs?: number;
}

export class ModelRouter {
  private readonly cooldown = new Map<string, { until: number; daily: boolean }>();
  private readonly skipped = new Set<string>();
  private readonly now: () => number;
  private readonly sleep: (ms: number) => Promise<void>;
  private readonly maxWaitMs: number;

  constructor(options: ModelRouterOptions = {}) {
    this.now = options.now ?? Date.now;
    this.sleep = options.sleep ?? ((ms) => new Promise((resolve) => setTimeout(resolve, ms)));
    this.maxWaitMs = options.maxWaitMs ?? 90_000;
  }

  isSkipped(model: string): boolean {
    return this.skipped.has(model);
  }

  private coolingFor(model: string): number {
    const c = this.cooldown.get(model);
    return c ? Math.max(0, c.until - this.now()) : 0;
  }

  /**
   * Пробует модели по порядку: пропускает недоступные и «остывающие» после лимита.
   * attempt бросает SkipModelError для недоступной модели; rateLimit(e) распознаёт 429.
   */
  async run<T>(
    order: readonly string[],
    attempt: (model: string) => Promise<T>,
    rateLimit: (error: unknown) => RateLimitInfo | null,
    /** Сообщить пользователю, что ждём окончания лимита */
    onWait?: (ms: number) => void,
  ): Promise<T> {
    let lastError: unknown = null;
    for (;;) {
      const live = order.filter((m) => !this.skipped.has(m));
      if (live.length === 0) throw lastError ?? new Error('Нет доступных моделей');
      for (const model of live) {
        if (this.skipped.has(model) || this.coolingFor(model) > 0) continue;
        try {
          return await attempt(model);
        } catch (error) {
          lastError = error;
          if (error instanceof SkipModelError) {
            this.skipped.add(model);
            continue;
          }
          const limit = rateLimit(error);
          if (!limit) throw error;
          this.cooldown.set(model, { until: this.now() + limit.waitMs, daily: limit.daily });
        }
      }
      const waiting = order.filter((m) => !this.skipped.has(m));
      if (waiting.length === 0) throw lastError ?? new Error('Нет доступных моделей');
      const wait = Math.min(...waiting.map((m) => this.coolingFor(m)));
      if (wait > this.maxWaitMs) {
        throw new RateLimitExhaustedError(wait, waiting.every((m) => this.cooldown.get(m)?.daily));
      }
      onWait?.(wait);
      await this.sleep(wait);
    }
  }
}
