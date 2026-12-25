// Ошибки с кодом и понятным текстом: нет ключа, лимит, провайдер недоступен, `PRO_REQUIRED`…. Для продукта: по
// коду UI показывает нужную кнопку.
export type ErrorCode =
  | 'UNSUPPORTED_URL'
  | 'SUBTITLES_NOT_FOUND'
  | 'TRANSCRIPTION_FAILED'
  | 'SUMMARIZATION_FAILED'
  | 'MISSING_API_KEY'
  | 'INVALID_API_KEY'
  | 'RATE_LIMITED'
  | 'PROVIDER_UNAVAILABLE'
  | 'BACKEND_UNAVAILABLE'
  | 'VIDEO_UNAVAILABLE'
  | 'SCREENSHOT_FAILED'
  | 'NOT_FOUND'
  | 'PRO_REQUIRED';

/** Базовая доменная ошибка: message — понятный пользователю текст на русском. */
export class DomainError extends Error {
  constructor(
    message: string,
    readonly code: ErrorCode,
  ) {
    super(message);
    this.name = new.target.name;
  }
}

export class UnsupportedVideoUrlError extends DomainError {
  constructor(url: string) {
    super(
      `Ссылка не поддерживается: ${url}. Поддерживаются YouTube, Rutube и VK Видео.`,
      'UNSUPPORTED_URL',
    );
  }
}

export class SubtitlesNotFoundError extends DomainError {
  constructor(
    message = 'Для этого видео нет автосубтитров. Добавьте OpenAI API-ключ в настройках ⚙️ для транскрибации через Whisper.',
  ) {
    super(message, 'SUBTITLES_NOT_FOUND');
  }
}

export class TranscriptionError extends DomainError {
  constructor(message: string, code: ErrorCode = 'TRANSCRIPTION_FAILED') {
    super(message, code);
  }
}

export class SummarizationError extends DomainError {
  constructor(message: string, code: ErrorCode = 'SUMMARIZATION_FAILED') {
    super(message, code);
  }
}

const KEY_NAMES: Record<string, string> = { groq: 'Groq', openai: 'OpenAI', gpt4o: 'OpenAI', gemini: 'Google Gemini', openrouter: 'OpenRouter', cerebras: 'Cerebras', mistral: 'Mistral' };

export class MissingApiKeyError extends DomainError {
  constructor(
    readonly provider: string,
    message?: string,
  ) {
    super(
      message ??
        (provider === 'groq'
          ? 'Для конспекта нужен бесплатный ключ Groq. Получите его за 2 минуты и вставьте в настройках ⚙️.'
          : provider === 'openai' || provider === 'gpt4o'
            ? 'Нужен API-ключ OpenAI. Добавьте его в настройках ⚙️.'
            : `Для конспекта через ${KEY_NAMES[provider] ?? provider} нужен его бесплатный ключ. Вставьте его в настройках ⚙️ (там же инструкция).`),
      'MISSING_API_KEY',
    );
  }
}

export class InvalidApiKeyError extends DomainError {
  constructor(readonly provider: string) {
    super(
      provider === 'groq'
        ? 'Ключ Groq не подошёл. Проверьте, что он скопирован полностью (начинается с gsk_).'
        : provider === 'openai' || provider === 'gpt4o'
          ? 'Ключ OpenAI не подошёл. Проверьте ключ (начинается с sk-) и баланс аккаунта.'
          : `Ключ ${KEY_NAMES[provider] ?? provider} не подошёл. Проверьте, что он скопирован полностью, в настройках ⚙️.`,
      'INVALID_API_KEY',
    );
  }
}

export class NoteNotFoundError extends DomainError {
  constructor(id: string) {
    super(`Конспект не найден: ${id}`, 'NOT_FOUND');
  }
}

/** Функция доступна в Pro (или в пробные 7 дней). */
export class ProRequiredError extends DomainError {
  constructor(what: string) {
    super(`${what} — функция Pro. Попробуйте 7 дней бесплатно или введите ключ в настройках, раздел «⭐ Pro».`, 'PRO_REQUIRED');
  }
}
