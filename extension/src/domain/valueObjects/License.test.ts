import { describe, expect, it } from 'vitest';
import { addMonths, computeProStatus, daysWord, discountPercent, isProActive, licenseEnd, pricePerMonth, TARIFFS, type LicensePayload } from './License';

const key = (exp: string | null, plan: LicensePayload['plan'] = 'year'): LicensePayload => ({ v: 1, id: 'a1', plan, iat: '2026-01-01', exp });

describe('License', () => {
  it('месяцы: конец месяца не «перепрыгивает»', () => {
    expect(addMonths('2026-01-31', 1)).toBe('2026-02-28');
    expect(addMonths('2028-01-31', 1)).toBe('2028-02-29');
    expect(addMonths('2026-12-18', 14)).toBe('2028-02-18');
  });

  it('срок ключа: год + 2 месяца подарка, последний день включительно', () => {
    expect(licenseEnd('2026-12-18', 14)).toBe('2028-02-17');
    expect(licenseEnd('2026-03-01', 1)).toBe('2026-03-31');
  });

  it('тарифы: подарок снижает цену за месяц', () => {
    const [month, half, year, two] = TARIFFS;
    expect(year!.giftMonths).toBe(2);
    expect(two!.giftMonths).toBe(6);
    expect(pricePerMonth(month!)).toBe(299);
    expect(pricePerMonth(year!)).toBe(178);
    expect(pricePerMonth(two!)).toBe(133);
    expect(discountPercent(half!)).toBe(17);
    expect(discountPercent(month!)).toBe(0);
  });

  it('статус: владелец, действующий, истёкший, пробный, бесплатный', () => {
    expect(computeProStatus({ license: key(null, 'owner'), trialStart: null, today: '2030-01-01' }).kind).toBe('owner');
    expect(computeProStatus({ license: key('2026-12-31'), trialStart: null, today: '2026-12-31' })).toMatchObject({ kind: 'pro', daysLeft: 1 });
    expect(computeProStatus({ license: key('2026-12-31'), trialStart: null, today: '2027-01-01' }).kind).toBe('expired');
    expect(computeProStatus({ license: null, trialStart: '2026-12-18', today: '2026-12-24' })).toMatchObject({ kind: 'trial', until: '2026-12-24', daysLeft: 1 });
    expect(computeProStatus({ license: null, trialStart: '2026-12-18', today: '2026-12-25' })).toEqual({ kind: 'free', trialUsed: true });
    // ключ истёк, но пробный ещё идёт
    expect(isProActive(computeProStatus({ license: key('2026-01-31'), trialStart: '2026-12-18', today: '2026-12-20' }))).toBe(true);
  });

  it('склонение дней', () => {
    expect([1, 2, 5, 11, 21, 22, 25].map(daysWord)).toEqual(['1 день', '2 дня', '5 дней', '11 дней', '21 день', '22 дня', '25 дней']);
  });
});
