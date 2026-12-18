import { Zap } from 'lucide-react';
import { estimateAll, formatDuration } from '@application/services/SummaryEstimate';
import type { SummaryProvider } from '@domain/valueObjects/Providers';
import { summaryApiKey, type UserSettings } from '@domain/valueObjects/UserSettings';
import { openSettings } from './actions';
import { AccessBadge, cx } from './components';

function videoLength(seconds: number): string {
  const m = Math.round(seconds / 60);
  return m >= 60 ? `${Math.floor(m / 60)} ч ${m % 60} мин` : `${m} мин`;
}

const FASTEST = '__fastest__';

const NOTES: Partial<Record<string, string>> = {
  gemini: 'в России — только с VPN',
  cerebras: 'тратит пробный кредит',
};

/**
 * «Что быстрее для этого видео»: оценка времени у каждой нейросети по длине транскрипта,
 * с учётом параллельных потоков и дневных лимитов. Выбрать — одной кнопкой.
 */
export function ProviderAdvice({ settings, chars, durationSec, onChoose }: { settings: UserSettings; chars: number; durationSec?: number; onChoose: (p: SummaryProvider) => void }) {
  const all = estimateAll(chars).filter((e) => e.info.access !== 'paid' || e.info.id === settings.summaryProvider);
  const current = all.find((e) => e.info.id === settings.summaryProvider);
  const fastestFree = all.find((e) => e.info.free && e.fitsDaily);
  // Раскрываем сразу, если есть бесплатный вариант хотя бы вдвое быстрее текущего
  const muchFaster = Boolean(current && fastestFree && fastestFree.info.id !== current.info.id && fastestFree.seconds * 2 <= current.seconds);
  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-2 text-xs" data-testid="provider-advice" data-much-faster={muchFaster}>
      <summary className="flex cursor-pointer items-center gap-1.5 font-medium text-slate-800">
        <Zap size={13} className="text-orange-500" />
        Сравнить нейросети для этого видео{durationSec ? ` (${videoLength(durationSec)})` : ''}
        {current && <span className="ml-auto whitespace-nowrap font-normal text-slate-500">сейчас {formatDuration(current.seconds)}</span>}
      </summary>
      <ul className="mt-2 space-y-1">
        {all.map((e) => {
          const hasKey = summaryApiKey(settings, e.info.id) !== null;
          const selected = e.info.id === settings.summaryProvider;
          const parts = [
            !e.fitsDaily
              ? `не хватит дневного лимита: нужно ${e.requests} запросов, а в день ${e.info.dailyRequests}`
              : e.videosPerDay !== undefined
                ? `лимита хватит на ${e.videosPerDay} таких видео в день`
                : '',
            NOTES[e.info.id] ?? '',
          ].filter(Boolean);
          const note = parts.length > 0 ? parts.join(' · ') : e === fastestFree ? FASTEST : '';
          return (
            <li key={e.info.id} className={cx('rounded-md px-1.5 py-1', selected && 'bg-orange-50 ring-1 ring-orange-200')}>
              <div className="flex items-center gap-1.5">
                <span className="font-medium text-slate-800">{e.info.name}</span>
                <AccessBadge access={e.info.access} />
                <span className={cx('ml-auto tabular-nums', e.fitsDaily ? 'font-semibold text-slate-900' : 'text-slate-400 line-through')}>{formatDuration(e.seconds)}</span>
                {selected ? (
                  <span className="w-16 shrink-0 text-center text-[11px] text-orange-700">выбрано</span>
                ) : hasKey ? (
                  <button type="button" onClick={() => onChoose(e.info.id)} className="w-16 shrink-0 rounded border border-slate-300 bg-white px-1 py-0.5 text-[11px] hover:border-orange-400">
                    Выбрать
                  </button>
                ) : (
                  <button type="button" onClick={openSettings} className="w-16 shrink-0 rounded border border-dashed border-slate-300 px-1 py-0.5 text-[11px] text-slate-600 hover:border-orange-400">
                    + ключ
                  </button>
                )}
              </div>
              {note && <p className="text-[11px] leading-snug text-slate-500">{e === fastestFree && <b className="text-emerald-700">⚡ быстрее всех бесплатных{note === FASTEST ? '' : ' · '}</b>}{note === FASTEST ? '' : note}</p>}
            </li>
          );
        })}
      </ul>
      <p className="mt-1.5 text-[11px] text-slate-500">Оценка приблизительная: скорость зависит от загрузки сервиса. Готовые части сохраняются, при смене нейросети работа продолжится.</p>
    </details>
  );
}

/**
 * Одна строка прямо под «Нейросеть»: сколько займёт это видео у выбранной и есть ли
 * бесплатная заметно быстрее — с кнопкой «Выбрать».
 */
export function SpeedLine({ settings, chars, onChoose }: { settings: UserSettings; chars: number; onChoose: (p: SummaryProvider) => void }) {
  const all = estimateAll(chars);
  const current = all.find((e) => e.info.id === settings.summaryProvider);
  const fastestFree = all.find((e) => e.info.free && e.fitsDaily);
  if (!current) return null;
  const better = fastestFree && fastestFree.info.id !== current.info.id && fastestFree.seconds * 1.5 <= current.seconds ? fastestFree : null;
  return (
    <div data-testid="speed-line" className={cx('flex flex-wrap items-center gap-x-1.5 gap-y-1 rounded-md px-2 py-1 text-xs', better ? 'bg-amber-50 text-amber-900' : 'bg-emerald-50 text-emerald-800')}>
      <span>
        <Zap size={13} className="-mt-0.5 mr-1 inline" />
        Это видео: <b>{formatDuration(current.seconds)}</b>
        {!better && current.info.id === fastestFree?.info.id ? ' — самый быстрый из бесплатных' : ''}
      </span>
      {better && (
        <>
          <span>
            · быстрее: <b>{better.info.name} {formatDuration(better.seconds)}</b>
          </span>
          {summaryApiKey(settings, better.info.id) !== null ? (
            <button type="button" onClick={() => onChoose(better.info.id)} className="rounded border border-amber-300 bg-white px-1.5 py-0.5 font-medium hover:border-orange-400">
              Выбрать
            </button>
          ) : (
            <button type="button" onClick={openSettings} className="rounded border border-dashed border-amber-400 px-1.5 py-0.5 font-medium">
              + ключ
            </button>
          )}
        </>
      )}
    </div>
  );
}
