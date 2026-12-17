import type { SummaryProvider } from '../valueObjects/Providers';

export type KeyValidationResult =
  | { valid: true }
  | { valid: false; reason: 'invalid' | 'network' | 'rate_limited'; message: string };

export interface IApiKeyValidator {
  /** 'openai' — ключ OpenAI (он же для Whisper), иначе — провайдер конспекта */
  validate(provider: SummaryProvider | 'groq' | 'openai', apiKey: string): Promise<KeyValidationResult>;
}
