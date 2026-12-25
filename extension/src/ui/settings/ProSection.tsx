// Раздел «⭐ Pro»: статус, что даёт Pro, тарифы с подарками, «Попробовать 7 дней», ввод ключа.
import { Gift, KeyRound, Loader2, Sparkles, Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import {
  daysWord,
  discountPercent,
  formatDay,
  isProActive,
  PRO_FEATURES,
  pricePerMonth,
  TARIFFS,
  TRIAL_DAYS,
  type ProStatus,
  type Tariff,
} from '@domain/valueObjects/License';
import { buildConfig } from '@infrastructure/config';
import { activateLicense, removeLicense, startTrial } from '@infrastructure/license/licenseStore';
import { Button, cx } from '../shared/components';
import { useProStatus } from '../shared/hooks';

const PLAN_NAMES: Record<string, string> = { month: '1 месяц', 'half-year': '6 месяцев', year: '1 год', 'two-years': '2 года', custom: 'особый срок' };

function StatusCard({ status }: { status: ProStatus }) {
  switch (status.kind) {
    case 'owner':
      return (
        <p className="rounded-lg bg-violet-50 px-3 py-2 text-sm text-violet-900" data-testid="pro-status">
          👑 <b>Ключ владельца</b> — все функции Pro навсегда{status.name ? ` · ${status.name}` : ''}
        </p>
      );
    case 'pro':
      return (
        <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-900" data-testid="pro-status">
          ⭐ <b>Pro активен</b> до {formatDay(status.until)} включительно (осталось {daysWord(status.daysLeft)}) · тариф «{PLAN_NAMES[status.plan] ?? status.plan}»
          {status.name ? ` · ${status.name}` : ''}
        </p>
      );
    case 'trial':
      return (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900" data-testid="pro-status">
          🎁 <b>Пробный Pro</b> до {formatDay(status.until)} (осталось {daysWord(status.daysLeft)}). Понравится — выберите тариф ниже.
        </p>
      );
    case 'expired':
      return (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-800" data-testid="pro-status">
          Срок Pro закончился {formatDay(status.until)}. Продлите — выберите тариф и введите новый ключ.
        </p>
      );
    case 'free':
      return (
        <p className="rounded-lg bg-slate-100 px-3 py-2 text-sm text-slate-700" data-testid="pro-status">
          Сейчас <b>бесплатная версия</b>: конспекты YouTube, транскрипт, скриншоты, Word и Markdown — без ограничений.
        </p>
      );
  }
}

function payLink(t: Tariff): string | null {
  if (!buildConfig.payUrl) return null;
  const url = new URL(buildConfig.payUrl);
  url.searchParams.set('plan', t.plan);
  return url.toString();
}

function TariffCard({ t }: { t: Tariff }) {
  const link = payLink(t);
  const discount = discountPercent(t);
  return (
    <div className={cx('flex flex-col rounded-xl border p-3', t.giftMonths > 0 ? 'border-orange-300 bg-orange-50/60' : 'border-slate-200')} data-testid="tariff">
      <p className="text-sm font-semibold text-slate-900">{t.title}</p>
      {t.giftMonths > 0 && (
        <p className="mt-0.5 flex items-start gap-1 text-xs font-semibold text-orange-600">
          <Gift size={12} className="mt-px shrink-0" /> +{t.giftMonths} мес. в подарок
        </p>
      )}
      <p className="mt-1 text-xl font-bold text-slate-900">{t.price.toLocaleString('ru-RU')} ₽</p>
      <p className="text-xs text-slate-500">
        {pricePerMonth(t)} ₽ в месяц{discount > 0 ? ` · выгода ${discount}%` : ''}
      </p>
      {link ? (
        <a href={link} target="_blank" rel="noreferrer" className="mt-2 rounded-lg bg-slate-900 px-2 py-1.5 text-center text-xs font-medium text-white hover:bg-slate-700">
          Оплатить
        </a>
      ) : null}
    </div>
  );
}

export function ProSection() {
  const status = useProStatus();
  const [key, setKey] = useState('');
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const ref = useRef<HTMLElement>(null);

  // Открыли настройки кнопкой «Попробовать Pro» — прокручиваем сюда
  useEffect(() => {
    const scroll = (): void => {
      void chrome.storage.session
        .get('settingsSection')
        .then((data) => {
          if (data['settingsSection'] !== 'pro') return;
          ref.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
          void chrome.storage.session.remove('settingsSection');
        })
        .catch(() => undefined);
    };
    scroll();
    if (location.hash === '#pro') ref.current?.scrollIntoView({ block: 'start' });
    const listener = (changes: Record<string, chrome.storage.StorageChange>, area: string): void => {
      if (area === 'session' && 'settingsSection' in changes) scroll();
    };
    chrome.storage.onChanged.addListener(listener);
    return () => chrome.storage.onChanged.removeListener(listener);
  }, []);

  const activate = async (): Promise<void> => {
    setBusy(true);
    setMessage(null);
    const result = await activateLicense(key);
    setBusy(false);
    if (!result.ok) setMessage({ ok: false, text: result.reason });
    else if (!isProActive(result.status)) setMessage({ ok: false, text: 'Ключ настоящий, но срок его действия уже закончился.' });
    else {
      setKey('');
      setMessage({ ok: true, text: 'Ключ принят — Pro включён. Спасибо! 🎉' });
    }
  };

  const hasKey = status?.kind === 'pro' || status?.kind === 'owner' || status?.kind === 'expired';
  return (
    <section ref={ref} id="pro" className="scroll-mt-4 rounded-2xl border-2 border-orange-200 bg-white p-5 shadow-sm" data-testid="pro-section">
      <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
        <Star size={18} className="fill-orange-400 text-orange-500" /> Pro
      </h2>
      <div className="space-y-4">
        {status ? <StatusCard status={status} /> : <Loader2 size={16} className="animate-spin text-slate-400" />}

        <div>
          <p className="mb-1.5 text-sm font-medium text-slate-800">Что даёт Pro</p>
          <ul className="space-y-1 text-sm text-slate-700">
            {PRO_FEATURES.map((f) => (
              <li key={f.id}>
                <b>{f.title}</b> — {f.hint}
              </li>
            ))}
          </ul>
        </div>

        {status?.kind === 'free' && !status.trialUsed && (
          <Button
            variant="primary"
            data-testid="start-trial"
            onClick={() => {
              void startTrial().then(() => setMessage({ ok: true, text: `Пробный Pro включён на ${daysWord(TRIAL_DAYS)}.` }));
            }}
          >
            <Sparkles size={16} /> Попробовать {daysWord(TRIAL_DAYS)} бесплатно
          </Button>
        )}

        {status?.kind !== 'owner' && (
          <div>
            <p className="mb-2 text-sm font-medium text-slate-800">Тарифы</p>
            <div className="grid grid-cols-2 gap-3 pt-1 sm:grid-cols-4">
              {TARIFFS.map((t) => (
                <TariffCard key={t.plan} t={t} />
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              {buildConfig.payUrl
                ? 'После оплаты вы получите ключ — вставьте его в поле ниже.'
                : buildConfig.proContact
                  ? `Чтобы купить, напишите: ${buildConfig.proContact} — после оплаты пришлём ключ.`
                  : 'Ключ выдаёт автор расширения после оплаты — вставьте его в поле ниже.'}
            </p>
          </div>
        )}

        <div>
          <label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium text-slate-800" htmlFor="pro-key">
            <KeyRound size={14} /> {hasKey ? 'Заменить ключ' : 'Ввести ключ'}
          </label>
          <div className="flex gap-2">
            <input
              id="pro-key"
              data-testid="pro-key"
              value={key}
              onChange={(e) => setKey(e.target.value)}
              placeholder="VNT1-…"
              className="min-w-0 flex-1 rounded-lg border border-slate-300 px-3 py-2 font-mono text-xs focus:border-orange-400 focus:outline-none"
              spellCheck={false}
            />
            <Button variant="primary" disabled={busy || key.trim().length < 10} onClick={() => void activate()} data-testid="pro-activate">
              {busy ? <Loader2 size={16} className="animate-spin" /> : null} Активировать
            </Button>
          </div>
          {message && <p className={cx('mt-1.5 text-sm', message.ok ? 'text-emerald-700' : 'text-red-600')}>{message.text}</p>}
          {hasKey && (
            <button type="button" className="mt-1.5 text-xs text-slate-500 underline hover:text-slate-700" onClick={() => void removeLicense()}>
              Убрать ключ с этого браузера
            </button>
          )}
          <p className="mt-1.5 text-xs text-slate-500">Ключ проверяется прямо в браузере, без интернета, и сохраняется в профиле Chrome — на другом компьютере с тем же профилем Pro включится сам.</p>
        </div>
      </div>
    </section>
  );
}
