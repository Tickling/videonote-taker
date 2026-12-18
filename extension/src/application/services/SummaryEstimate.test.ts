import { describe, expect, it } from 'vitest';
import { SummaryProvider } from '@domain/valueObjects/Providers';
import { estimateAll, estimateProvider, formatDuration } from './SummaryEstimate';
import { providerInfo } from '@domain/valueObjects/LlmCatalog';

// 5-часовое видео «Нефтяная игла»: 8205 реплик ≈ 360 тыс. символов с таймкодами
const FIVE_HOURS = 360_000;

describe('SummaryEstimate', () => {
  it('for a 5-hour video Gemini is the fastest free option, Groq takes ~a quarter hour', () => {
    const all = estimateAll(FIVE_HOURS);
    const free = all.filter((e) => e.info.free);
    expect(free[0]?.info.id).toBe(SummaryProvider.GEMINI);
    const gemini = estimateProvider(providerInfo(SummaryProvider.GEMINI), FIVE_HOURS);
    const groq = estimateProvider(providerInfo(SummaryProvider.GROQ), FIVE_HOURS);
    expect(gemini.requests).toBe(7); // 5 частей (по 3 параллельно) + объединение + тип видео
    expect(gemini.seconds).toBeLessThan(180);
    expect(groq.requests).toBe(44); // 36 частей + 7 объединений + определение типа
    expect(groq.seconds).toBeGreaterThan(10 * 60);
  });

  it('flags when a daily request limit is not enough', () => {
    const openrouter = estimateProvider(providerInfo(SummaryProvider.OPENROUTER), FIVE_HOURS);
    expect(openrouter.fitsDaily).toBe(true);
    expect(openrouter.videosPerDay).toBeGreaterThanOrEqual(3);
    const huge = estimateProvider(providerInfo(SummaryProvider.OPENROUTER), 3_000_000);
    expect(huge.fitsDaily).toBe(false);
    expect(estimateAll(3_000_000).at(-1)?.fitsDaily).toBe(false);
  });

  it('formats durations', () => {
    expect(formatDuration(30)).toBe('< 1 мин');
    expect(formatDuration(170)).toBe('≈ 3 мин');
    expect(formatDuration(4200)).toBe('≈ 1 ч 10 мин');
  });
});
