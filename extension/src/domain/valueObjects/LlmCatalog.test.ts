import { describe, expect, it } from 'vitest';
import { FREE_PROVIDERS, LLM_CATALOG, nextDailyReset, nextMidnight, providerInfo } from './LlmCatalog';
import { SummaryProvider } from './Providers';

describe('LlmCatalog', () => {
  it('every provider says how long it is free and when limits reset', () => {
    for (const p of LLM_CATALOG) {
      expect(p.freeFor.length, p.id).toBeGreaterThan(5);
      expect(p.resetText.length, p.id).toBeGreaterThan(5);
      expect(p.free, p.id).toBe(p.access === 'free');
    }
  });

  it('only truly free providers take part in auto-switching', () => {
    expect(FREE_PROVIDERS).toEqual([SummaryProvider.GROQ, SummaryProvider.GEMINI, SummaryProvider.OPENROUTER]);
  });

  it('Gemini resets at midnight Pacific: 08:00 UTC in winter, 07:00 UTC in summer', () => {
    expect(nextMidnight(new Date('2026-12-17T20:00:00Z'), 'America/Los_Angeles').toISOString()).toBe('2026-12-18T08:00:00.000Z');
    expect(nextMidnight(new Date('2026-07-01T06:30:00Z'), 'America/Los_Angeles').toISOString()).toBe('2026-07-01T07:00:00.000Z');
    const r = nextDailyReset(providerInfo(SummaryProvider.GEMINI), new Date('2026-12-18T03:00:00Z'));
    expect(r?.inMs).toBe(5 * 3_600_000);
  });

  it('OpenRouter resets at midnight UTC; Groq (rolling) and trial providers have no fixed time', () => {
    expect(nextMidnight(new Date('2026-12-17T23:59:00Z'), 'UTC').toISOString()).toBe('2026-12-18T00:00:00.000Z');
    expect(nextDailyReset(providerInfo(SummaryProvider.GROQ))).toBeNull();
    expect(nextDailyReset(providerInfo(SummaryProvider.CEREBRAS))).toBeNull();
  });
});
