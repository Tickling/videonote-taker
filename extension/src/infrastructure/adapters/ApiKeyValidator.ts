import OpenAI from 'openai';
import type { IApiKeyValidator, KeyValidationResult } from '@domain/ports/IApiKeyValidator';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { runtimeInfo } from '../providers/llm/GroqProvider';
import { isBadKeyMessage, isLocationBlocked, unwrapArrayErrors } from '../providers/llm/providerFetch';

/** Проверка ключа тестовым запросом (список моделей — бесплатный и быстрый). */
export class ApiKeyValidator implements IApiKeyValidator {
  async validate(provider: SummaryProvider | 'groq' | 'openai', apiKey: string): Promise<KeyValidationResult> {
    const id = provider === 'openai' ? SummaryProvider.OPENAI_GPT4O : (provider as SummaryProvider);
    const info = runtimeInfo(id);
    const client = new OpenAI({
      apiKey,
      baseURL: info.baseURL,
      dangerouslyAllowBrowser: true,
      fetch: unwrapArrayErrors,
      maxRetries: 1,
      timeout: 15_000,
    });
    const name = info.name;
    try {
      await client.models.list();
      // Список моделей Gemini отдаёт из любой страны, а писать текст — нет. Проверяем
      // одним крошечным запросом, чтобы сразу сказать про VPN, а не при первом конспекте
      if (id === SummaryProvider.GEMINI) {
        try {
          await client.chat.completions.create({ model: info.models.at(-1)?.id ?? 'gemini-2.0-flash', max_tokens: 1, messages: [{ role: 'user', content: 'ok' }] });
        } catch (probe) {
          const text = probe instanceof Error ? probe.message : String(probe);
          if (isLocationBlocked(text)) {
            return { valid: false, reason: 'network', message: 'Ключ Gemini сохранён, но Google не пускает к Gemini API из вашей страны — нужен VPN. Без него используйте Groq или OpenRouter' };
          }
          if (probe instanceof OpenAI.BadRequestError && isBadKeyMessage(text)) {
            return { valid: false, reason: 'invalid', message: 'Ключ Google Gemini не подошёл — скопируйте его заново кнопкой «Copy key» в AI Studio' };
          }
        }
      }
      return { valid: true };
    } catch (error) {
      // Gemini отвечает на неверный ключ кодом 400 «API key not valid»
      const badKey = error instanceof OpenAI.BadRequestError && isBadKeyMessage(error.message);
      if (badKey || error instanceof OpenAI.AuthenticationError || (error instanceof OpenAI.PermissionDeniedError && !/location|region|country/i.test(error.message))) {
        const prefix = /^[\w-]+\.\.\.$/.test(info.keyPlaceholder) ? ` (должен начинаться с ${info.keyPlaceholder.replace('...', '')})` : '';
        return { valid: false, reason: 'invalid', message: `Ключ ${name} не подошёл${prefix}` };
      }
      if (error instanceof OpenAI.RateLimitError) {
        return { valid: false, reason: 'rate_limited', message: `${name}: лимит запросов, ключ сохранён без проверки` };
      }
      return { valid: false, reason: 'network', message: `Не удалось связаться с ${name} для проверки ключа — ключ сохранён без проверки` };
    }
  }
}
