// Сохранение настроек с проверкой новых ключей. Для продукта: uC «Настроить».
import type { IApiKeyValidator } from '@domain/ports/IApiKeyValidator';
import type { ISettingsRepository } from '@domain/ports/ISettingsRepository';
import { SummaryProvider, TranscriptionProvider } from '@domain/valueObjects/Providers';
import { providerInfo } from '@domain/valueObjects/LlmCatalog';
import { normalizeApiKey, summaryApiKey, type UserSettings } from '@domain/valueObjects/UserSettings';

export type SettingsFieldError = { field: 'groqApiKey' | 'openaiApiKey' | 'backendUrl' | 'extraApiKey'; message: string };

export type SaveSettingsResult =
  | { ok: true; settings: UserSettings; warnings: string[] }
  | { ok: false; errors: SettingsFieldError[] };

export class SaveSettingsUseCase {
  constructor(
    private readonly settings: ISettingsRepository,
    private readonly validator: IApiKeyValidator,
  ) {}

  async execute(input: UserSettings): Promise<SaveSettingsResult> {
    const next: UserSettings = {
      ...input,
      groqApiKey: normalizeApiKey(input.groqApiKey),
      openaiApiKey: normalizeApiKey(input.openaiApiKey),
      extraApiKeys: Object.fromEntries(
        Object.entries(input.extraApiKeys ?? {}).flatMap(([p, k]) => (normalizeApiKey(k) ? [[p, normalizeApiKey(k)!]] : [])),
      ),
      summaryModels: Object.fromEntries(Object.entries(input.summaryModels ?? {}).flatMap(([p, m]) => (m?.trim() ? [[p, m.trim()]] : []))),
      backendUrl: input.backendUrl.trim().replace(/\/+$/, ''),
    };
    const previous = await this.settings.get();
    const errors: SettingsFieldError[] = [];
    const warnings: string[] = [];

    if (!/^https?:\/\/[^\s/]+/i.test(next.backendUrl)) {
      errors.push({ field: 'backendUrl', message: 'Адрес сервера должен начинаться с http:// или https://' });
    }

    const needsOpenAi =
      next.summaryProvider === SummaryProvider.OPENAI_GPT4O ||
      next.transcriptionProvider === TranscriptionProvider.OPENAI_WHISPER;
    if (needsOpenAi && !next.openaiApiKey) {
      errors.push({ field: 'openaiApiKey', message: 'Для выбранных функций OpenAI нужен API-ключ' });
    }

    const extra = next.summaryProvider !== SummaryProvider.GROQ && next.summaryProvider !== SummaryProvider.OPENAI_GPT4O;
    if (extra && !summaryApiKey(next)) {
      errors.push({ field: 'extraApiKey', message: `Для ${providerInfo(next.summaryProvider).name} нужен ключ — инструкция ниже` });
    }

    // Проверяем тестовым запросом только новые/изменённые ключи
    const checks: Array<[SummaryProvider | 'groq' | 'openai', string]> = [];
    if (next.groqApiKey && next.groqApiKey !== previous.groqApiKey) checks.push(['groq', next.groqApiKey]);
    if (next.openaiApiKey && next.openaiApiKey !== previous.openaiApiKey) checks.push(['openai', next.openaiApiKey]);
    for (const [p, key] of Object.entries(next.extraApiKeys) as Array<[SummaryProvider, string]>) {
      if (key !== summaryApiKey(previous, p)) checks.push([p, key]);
    }

    const results = await Promise.all(checks.map(async ([provider, key]) => ({ provider, result: await this.validator.validate(provider, key) })));
    for (const { provider, result } of results) {
      if (result.valid) continue;
      const field = provider === 'groq' ? 'groqApiKey' : provider === 'openai' ? 'openaiApiKey' : 'extraApiKey';
      if (result.reason === 'invalid') errors.push({ field, message: result.message });
      else warnings.push(result.message);
    }

    if (errors.length > 0) return { ok: false, errors };
    await this.settings.save(next);
    return { ok: true, settings: next, warnings };
  }
}
