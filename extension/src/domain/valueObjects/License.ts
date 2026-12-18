// Pro-версия: тарифы, ключи лицензий и что из этого следует (без браузерных API — чистая логика).

export type LicensePlan = 'month' | 'half-year' | 'year' | 'two-years' | 'owner' | 'custom';

/** Содержимое ключа. Подпись проверяется отдельно (infrastructure/license). */
export interface LicensePayload {
  v: 1;
  /** Короткий номер ключа — для учёта продаж */
  id: string;
  plan: LicensePlan;
  /** Кому выдан (необязательно) */
  name?: string;
  /** Дата выдачи, YYYY-MM-DD */
  iat: string;
  /** Последний день действия (включительно), YYYY-MM-DD; null — бессрочно (ключ владельца) */
  exp: string | null;
}

export interface Tariff {
  plan: Exclude<LicensePlan, 'owner' | 'custom'>;
  title: string;
  months: number;
  /** Подарочные месяцы сверху */
  giftMonths: number;
  /** Цена в рублях */
  price: number;
}

export const TARIFFS: readonly Tariff[] = [
  { plan: 'month', title: '1 месяц', months: 1, giftMonths: 0, price: 299 },
  { plan: 'half-year', title: '6 месяцев', months: 6, giftMonths: 0, price: 1490 },
  { plan: 'year', title: '1 год', months: 12, giftMonths: 2, price: 2490 },
  { plan: 'two-years', title: '2 года', months: 24, giftMonths: 6, price: 3990 },
];

export const TRIAL_DAYS = 7;

/** Что входит в Pro. */
export type ProFeature = 'podcast' | 'other-platforms';

export const PRO_FEATURES: readonly { id: ProFeature; title: string; hint: string }[] = [
  { id: 'podcast', title: '🎧 Подкаст', hint: 'вся аудиодорожка видео одним файлом — слушать в дороге' },
  { id: 'other-platforms', title: '📺 Rutube и VK Видео', hint: 'конспекты не только с YouTube' },
];

export function totalMonths(t: Tariff): number {
  return t.months + t.giftMonths;
}

/** Цена за месяц с учётом подарка, округлённая до рубля. */
export function pricePerMonth(t: Tariff): number {
  return Math.round(t.price / totalMonths(t));
}

/** Скидка относительно помесячной оплаты, % (0 — без скидки). */
export function discountPercent(t: Tariff): number {
  const monthly = TARIFFS[0]!.price;
  return Math.max(0, Math.round((1 - pricePerMonth(t) / monthly) * 100));
}

export function isoDay(date: Date): string {
  return date.toISOString().slice(0, 10);
}

/** Прибавить месяцы к дате YYYY-MM-DD (31 января + 1 месяц = 28/29 февраля). */
export function addMonths(day: string, months: number): string {
  const [y, m, d] = day.split('-').map(Number) as [number, number, number];
  const target = new Date(Date.UTC(y, m - 1 + months, 1));
  const lastDay = new Date(Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0)).getUTCDate();
  target.setUTCDate(Math.min(d, lastDay));
  return isoDay(target);
}

export function addDays(day: string, days: number): string {
  const date = new Date(`${day}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDay(date);
}

/** Последний день действия ключа с началом from: тариф + подарок, минус один день. */
export function licenseEnd(from: string, months: number): string {
  return addDays(addMonths(from, months), -1);
}

export type ProStatus =
  | { kind: 'owner'; name?: string }
  | { kind: 'pro'; until: string; plan: LicensePlan; name?: string; daysLeft: number }
  | { kind: 'trial'; until: string; daysLeft: number }
  | { kind: 'expired'; until: string; plan: LicensePlan }
  | { kind: 'free'; trialUsed: boolean };

export function isProActive(status: ProStatus): boolean {
  return status.kind === 'owner' || status.kind === 'pro' || status.kind === 'trial';
}

function daysBetween(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** Статус Pro по проверенному ключу и дате начала пробного периода. */
export function computeProStatus(input: { license: LicensePayload | null; trialStart: string | null; today: string }): ProStatus {
  const { license, trialStart, today } = input;
  if (license?.plan === 'owner' || (license && license.exp === null)) return { kind: 'owner', ...(license.name ? { name: license.name } : {}) };
  if (license && license.exp && today <= license.exp) {
    return { kind: 'pro', until: license.exp, plan: license.plan, daysLeft: daysBetween(today, license.exp) + 1, ...(license.name ? { name: license.name } : {}) };
  }
  if (trialStart) {
    const until = addDays(trialStart, TRIAL_DAYS - 1);
    if (today <= until && today >= trialStart) return { kind: 'trial', until, daysLeft: daysBetween(today, until) + 1 };
  }
  if (license?.exp) return { kind: 'expired', until: license.exp, plan: license.plan };
  return { kind: 'free', trialUsed: trialStart !== null };
}

export function formatDay(day: string): string {
  const [y, m, d] = day.split('-');
  return `${d}.${m}.${y}`;
}

/** «3 дня», «1 день», «5 дней». */
export function daysWord(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} день`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} дня`;
  return `${n} дней`;
}
