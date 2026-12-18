import { describe, expect, it } from 'vitest';
import { ModelRouter, parseRateLimit, parseTryAgain, RateLimitExhaustedError, SkipModelError } from './modelRouter';

class Limit extends Error {
  constructor(message: string) {
    super(message);
  }
}
const rateLimit = (e: unknown) => (e instanceof Limit ? parseRateLimit(e.message) : null);

function clock() {
  let t = 0;
  const sleeps: number[] = [];
  return {
    now: () => t,
    sleep: async (ms: number) => {
      sleeps.push(ms);
      t += ms;
    },
    sleeps,
  };
}

describe('parseTryAgain / parseRateLimit', () => {
  it('reads Groq-style waits', () => {
    expect(parseTryAgain('Please try again in 1h2m3.5s.')).toBe(3_723_500);
    expect(parseTryAgain('try again in 7m12.5s')).toBe(432_500);
    expect(parseTryAgain('try again in 450ms')).toBe(450);
    expect(parseTryAgain('no hint')).toBeNull();
  });

  it('detects daily limits and falls back to retry-after, then 60s', () => {
    expect(parseRateLimit('Limit on tokens per day (TPD): try again in 2h')).toEqual({ waitMs: 7_200_000, daily: true });
    expect(parseRateLimit('Too many requests', '12')).toEqual({ waitMs: 12_000, daily: false });
    expect(parseRateLimit('Too many requests')).toEqual({ waitMs: 60_000, daily: false });
  });
});

describe('ModelRouter', () => {
  it('switches to the next model on a rate limit instead of failing', async () => {
    const c = clock();
    const router = new ModelRouter(c);
    const calls: string[] = [];
    const answer = await router.run(
      ['a', 'b'],
      async (m) => {
        calls.push(m);
        if (m === 'a') throw new Limit('try again in 30s');
        return m;
      },
      rateLimit,
    );
    expect(answer).toBe('b');
    // «a» остывает — следующий запрос сразу идёт в «b»
    calls.length = 0;
    await router.run(['a', 'b'], async (m) => (calls.push(m), m), rateLimit);
    expect(calls).toEqual(['b']);
    expect(c.sleeps).toEqual([]);
  });

  it('waits out a short limit when every model is cooling', async () => {
    const c = clock();
    const router = new ModelRouter(c);
    let n = 0;
    const answer = await router.run(
      ['a'],
      async () => {
        if (n++ === 0) throw new Limit('try again in 20s');
        return 'ok';
      },
      rateLimit,
    );
    expect(answer).toBe('ok');
    expect(c.sleeps).toEqual([20_000]);
  });

  it('throws RateLimitExhaustedError for a long (daily) limit on all models', async () => {
    const router = new ModelRouter(clock());
    const run = router.run(['a', 'b'], async () => {
      throw new Limit('tokens per day (TPD): try again in 1h');
    }, rateLimit);
    await expect(run).rejects.toBeInstanceOf(RateLimitExhaustedError);
    await expect(run).rejects.toMatchObject({ daily: true, waitMs: 3_600_000 });
  });

  it('skips unavailable models for good and rethrows other errors', async () => {
    const router = new ModelRouter(clock());
    const answer = await router.run(['gone', 'ok'], async (m) => {
      if (m === 'gone') throw new SkipModelError(m);
      return m;
    }, rateLimit);
    expect(answer).toBe('ok');
    expect(router.isSkipped('gone')).toBe(true);
    await expect(router.run(['ok'], async () => { throw new Error('boom'); }, rateLimit)).rejects.toThrow('boom');
  });
});

describe('ModelRouter onWait', () => {
  it('tells how long it waits for a limit', async () => {
    const c = clock();
    const waits: number[] = [];
    let n = 0;
    await new ModelRouter(c).run(['a'], async () => {
      if (n++ === 0) throw new Limit('try again in 25s');
      return 'ok';
    }, rateLimit, (ms) => waits.push(ms));
    expect(waits).toEqual([25_000]);
  });
});
