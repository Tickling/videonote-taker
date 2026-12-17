import OpenAI from 'openai';
import type { IApiKeyValidator, KeyValidationResult } from '@domain/ports/IApiKeyValidator';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { runtimeInfo } from '../providers/llm/GroqProvider';

/** Проверка ключа тестовым запросом (список моделей — бесплатный и быстрый). */
export class ApiKeyValidator implements IApiKeyValidator {
  async validate(provider: SummaryProvider | 'groq' | 'openai', apiKey: string): Promise<KeyValidationResult> {
    const id = provider === 'openai' ? SummaryProvider.OPENAI_GPT4O : (provider as SummaryProvider);
    const info = runtimeInfo(id);
    const client = new OpenAI({
      apiKey,
      baseURL: info.baseURL,
      dangerouslyAllowBrowser: true,
      maxRetries: 1,
      timeout: 15_000,
    });
    const name = info.name;
    try {
      await client.models.list();
      return { valid: true };
    } catch (error) {
      // Gemini отвечает на неверный ключ кодом 400 «API key not valid»
      const badKey = error instanceof OpenAI.BadRequestError && /api[ _-]?key/i.test(error.message);
      if (badKey || error instanceof OpenAI.AuthenticationError || (error instanceof OpenAI.PermissionDeniedError && !/location|region|country/i.test(error.message))) {
        const prefix = info.keyPlaceholder.endsWith('...') ? ` (должен начинаться с ${info.keyPlaceholder.replace('...', '')})` : '';
        return { valid: false, reason: 'invalid', message: `Ключ ${name} не подошёл${prefix}` };
      }
      if (error instanceof OpenAI.RateLimitError) {
        return { valid: false, reason: 'rate_limited', message: `${name}: лимит запросов, ключ сохранён без проверки` };
      }
      return { valid: false, reason: 'network', message: `Не удалось связаться с ${name} для проверки ключа — ключ сохранён без проверки` };
    }
  }
}
