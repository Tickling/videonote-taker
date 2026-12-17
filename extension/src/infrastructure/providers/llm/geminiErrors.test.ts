import { afterEach, describe, expect, it, vi } from 'vitest';
import { SummaryServiceFactory } from '@application/services/SummaryServiceFactory';
import { InMemorySettingsRepository, silentLogger } from '@application/testing/fakes';
import type { Transcript } from '@domain/entities/Transcript';
import { Timestamp } from '@domain/valueObjects/Timestamp';
import { DomainError } from '@domain/errors';
import type { Summary } from '@domain/entities/Summary';
import type { ISummaryService } from '@domain/ports/ISummaryService';
import { providerInfo } from '@domain/valueObjects/LlmCatalog';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { DEFAULT_SETTINGS } from '@domain/valueObjects/UserSettings';
import { VideoType } from '@domain/valueObjects/VideoType';
import { OpenAICompatibleSummaryProvider } from './OpenAICompatibleSummaryProvider';
import { isLocationBlocked, unwrapArrayErrors } from './providerFetch';

// Ровно так отвечает Gemini (проверено запросом к generativelanguage.googleapis.com)
const geminiError = (message: string, status = 'FAILED_PRECONDITION') =>
  new Response(JSON.stringify([{ error: { code: 400, message, status } }]), { status: 400, headers: { 'content-type': 'application/json' } });

const settings = new InMemorySettingsRepository({ ...DEFAULT_SETTINGS, summaryProvider: SummaryProvider.GEMINI, extraApiKeys: { gemini: 'AIza-test' } });
const gemini = () => new OpenAICompatibleSummaryProvider({ ...providerInfo(SummaryProvider.GEMINI), discoverModels: false }, settings, silentLogger);

afterEach(() => vi.unstubAllGlobals());

const lesson = (): Transcript =>
  ({ source: 'subtitles', totalDuration: 10, segments: [{ id: 's1', start: Timestamp.of(0), end: Timestamp.of(5), text: 'Привет, это лекция про нефть' }] }) as unknown as Transcript;

describe('Gemini errors', () => {
  it('unwraps the array body so the real reason is visible', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiError('User location is not supported for the API use.')));
    const res = await unwrapArrayErrors('https://x');
    expect(await res.json()).toEqual({ error: { code: 400, message: 'User location is not supported for the API use.', status: 'FAILED_PRECONDITION' } });
    expect(isLocationBlocked('User location is not supported for the API use.')).toBe(true);
    expect(isLocationBlocked('Please pass a valid API key')).toBe(false);
  });

  it('location block → clear message about VPN instead of «400 status code (no body)»', async () => {
    const fetchMock = vi.fn(async () => geminiError('User location is not supported for the API use.'));
    vi.stubGlobal('fetch', fetchMock);
    const error = await gemini()
      .generate(lesson(), VideoType.EDUCATIONAL)
      .catch((e: unknown) => e);
    expect(error).toBeInstanceOf(DomainError);
    expect((error as DomainError).code).toBe('PROVIDER_UNAVAILABLE');
    expect((error as Error).message).toMatch(/VPN/);
    expect((error as Error).message).not.toMatch(/no body/);
  });

  it('new-style AQ. key rejected («Invalid Auth key.») → «ключ не подошёл»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiError('Invalid Auth key.', 'INVALID_ARGUMENT')));
    const error = await gemini().generate(lesson(), VideoType.EDUCATIONAL).catch((e: unknown) => e);
    expect((error as DomainError).code).toBe('INVALID_API_KEY');
  });

  it('bad key → «ключ не подошёл»', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiError('API key not valid. Please pass a valid API key.', 'INVALID_ARGUMENT')));
    const error = await gemini().generate(lesson(), VideoType.EDUCATIONAL).catch((e: unknown) => e);
    expect((error as DomainError).code).toBe('INVALID_API_KEY');
  });

  it('factory continues with Groq when Gemini is unavailable in the country', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => geminiError('User location is not supported for the API use.')));
    const groq = { generate: vi.fn(async () => ({ provider: SummaryProvider.GROQ }) as unknown as Summary) } as ISummaryService;
    const repo = new InMemorySettingsRepository({ ...DEFAULT_SETTINGS, summaryProvider: SummaryProvider.GEMINI, groqApiKey: 'gsk', extraApiKeys: { gemini: 'AIza-test' } });
    const factory = new SummaryServiceFactory({ gemini: new OpenAICompatibleSummaryProvider({ ...providerInfo(SummaryProvider.GEMINI), discoverModels: false }, repo, silentLogger), groq }, repo);
    const { service } = await factory.getService();
    const summary = await service.generate(lesson(), VideoType.EDUCATIONAL);
    expect(summary.provider).toBe(SummaryProvider.GROQ);
  });
});
