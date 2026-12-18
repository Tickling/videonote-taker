import { describe, expect, it, vi } from 'vitest';
import { MissingApiKeyError, SummarizationError } from '@domain/errors';
import type { Summary } from '@domain/entities/Summary';
import type { ISummaryService } from '@domain/ports/ISummaryService';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { DEFAULT_SETTINGS } from '@domain/valueObjects/UserSettings';
import { InMemorySettingsRepository } from '../testing/fakes';
import { SummaryServiceFactory } from './SummaryServiceFactory';

const service = (name: string, impl?: () => Promise<Summary>): ISummaryService =>
  ({ generate: vi.fn(impl ?? (async () => ({ provider: name }) as unknown as Summary)) }) as ISummaryService;
const limited = (name: string) =>
  service(name, async () => {
    throw new SummarizationError(`${name}: лимит`, 'RATE_LIMITED');
  });

const groq = service('groq');
const openai = service('openai');

const factory = (patch: Partial<typeof DEFAULT_SETTINGS>, services: Partial<Record<SummaryProvider, ISummaryService>> = { groq, gpt4o: openai }) =>
  new SummaryServiceFactory(services, new InMemorySettingsRepository({ ...DEFAULT_SETTINGS, ...patch }));

describe('SummaryServiceFactory', () => {
  it('uses Groq by default', async () => {
    const { service: s, provider } = await factory({ groqApiKey: 'gsk_1' }).getService();
    expect(s).toBe(groq);
    expect(provider).toBe(SummaryProvider.GROQ);
  });

  it('uses GPT-4o when selected and key is present', async () => {
    const { service: s } = await factory({ summaryProvider: SummaryProvider.OPENAI_GPT4O, openaiApiKey: 'sk-1' }).getService();
    expect(s).toBe(openai);
  });

  it('falls back to Groq when GPT-4o is selected without an OpenAI key', async () => {
    const { service: s } = await factory({ summaryProvider: SummaryProvider.OPENAI_GPT4O, groqApiKey: 'gsk_1' }).getService();
    expect(s).toBe(groq);
  });

  it('asks for a free Groq key when nothing is configured', async () => {
    await expect(factory({}).getService()).rejects.toThrow(MissingApiKeyError);
  });

  it('uses a selected free provider (Gemini) with its own key', async () => {
    const gemini = service('gemini');
    const { service: s, provider } = await factory({ summaryProvider: SummaryProvider.GEMINI, extraApiKeys: { gemini: 'AIza1' } }, { groq, gemini }).getService();
    expect(provider).toBe(SummaryProvider.GEMINI);
    expect(s).toBe(gemini);
  });

  it('asks for the Gemini key when Gemini is selected without keys', async () => {
    await expect(factory({ summaryProvider: SummaryProvider.GEMINI }, { groq, gemini: service('gemini') }).getService()).rejects.toThrow(/Google Gemini/);
  });

  it('on a rate limit switches to the next free provider that has a key (not to trial/paid ones)', async () => {
    const gemini = limited('gemini');
    const cerebras = service('cerebras');
    const openrouter = service('openrouter');
    const { service: s } = await factory(
      { summaryProvider: SummaryProvider.GEMINI, groqApiKey: null, extraApiKeys: { gemini: 'AIza1', cerebras: 'csk-1', openrouter: 'sk-or' } },
      { groq, gemini, cerebras, openrouter },
    ).getService();
    const summary = await s.generate({ segments: [] } as never, 'educational' as never);
    expect(summary.provider).toBe('openrouter');
    expect(gemini.generate).toHaveBeenCalledOnce();
    expect(cerebras.generate).not.toHaveBeenCalled(); // пробный кредит не тратим без спроса
    expect(groq.generate).not.toHaveBeenCalled(); // у Groq нет ключа
  });

  it('does not switch providers on other errors', async () => {
    const broken = service('gemini', async () => {
      throw new SummarizationError('Ключ не подошёл', 'INVALID_API_KEY');
    });
    const backup = service('groq');
    const { service: s } = await factory({ summaryProvider: SummaryProvider.GEMINI, groqApiKey: 'gsk', extraApiKeys: { gemini: 'AIza1' } }, { groq: backup, gemini: broken }).getService();
    await expect(s.generate({ segments: [] } as never, 'educational' as never)).rejects.toThrow(/не подошёл/);
    expect(backup.generate).not.toHaveBeenCalled();
  });

  it('chain: selected first, then free providers with keys, paid only if selected', () => {
    expect(
      SummaryServiceFactory.chain({ ...DEFAULT_SETTINGS, summaryProvider: SummaryProvider.MISTRAL, groqApiKey: 'g', openaiApiKey: 'sk', extraApiKeys: { mistral: 'm', openrouter: 'o' } }),
    ).toEqual([SummaryProvider.MISTRAL, SummaryProvider.GROQ, SummaryProvider.OPENROUTER]);
  });
});

describe('SummaryServiceFactory: tells the user about a switch', () => {
  it('reports why the selected provider failed and who writes the summary instead', async () => {
    const gemini = service('gemini', async () => {
      throw new SummarizationError('Google Gemini: недоступен в вашей стране. Включите VPN или выберите Groq.', 'PROVIDER_UNAVAILABLE');
    });
    const notices: string[] = [];
    const { service: s } = await factory({ summaryProvider: SummaryProvider.GEMINI, groqApiKey: 'gsk_1', extraApiKeys: { gemini: 'AIza1' } }, { groq, gemini }).getService();
    await s.generate({ segments: [] } as never, 'auto' as never, [], { language: 'ru', onNotice: (m) => notices.push(m) });
    expect(notices).toEqual(['Google Gemini не сработал (недоступен в вашей стране), поэтому конспект пишет Groq.']);
  });
});
