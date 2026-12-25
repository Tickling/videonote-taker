import { countMergeSteps } from '@shared/summarize';
import { LLM_CATALOG, type LlmProviderInfo } from '@domain/valueObjects/LlmCatalog';
import type { Transcript } from '@domain/entities/Transcript';

export interface ProviderEstimate {
  info: LlmProviderInfo;
  /** Сколько запросов к модели уйдёт на это видео */
  requests: number;
  seconds: number;
  /** Хватит ли бесплатного дневного лимита запросов */
  fitsDaily: boolean;
  /** Сколько таких видео в день позволяет лимит (если он есть) */
  videosPerDay?: number;
}

/** Символов, которые уйдут в модель: текст + таймкоды «[ММ:СС] » у каждой реплики. */
export function promptChars(transcript: Pick<Transcript, 'segments'>): number {
  return transcript.segments.reduce((sum, s) => sum + s.text.length + 9, 0);
}

/**
 * Оценка времени конспекта у провайдера: части пишутся параллельно (по потоку на модель),
 * затем объединяются. Цифры приблизительные: реальная скорость зависит от загрузки провайдера.
 */
export function estimateProvider(info: LlmProviderInfo, chars: number): ProviderEstimate {
  const parts = Math.max(1, Math.ceil(chars / info.maxCharsPerRequest));
  const merges = countMergeSteps(parts);
  const requests = parts + merges + 1; // +1 — определить тип видео («Авто»)
  const lanes = Math.max(1, Math.min(info.maxParallel, parts));
  const seconds = Math.ceil(parts / lanes) * info.secondsPerRequest + merges * info.secondsPerRequest + 10;
  const fitsDaily = info.dailyRequests === undefined || requests <= info.dailyRequests;
  return {
    info,
    requests,
    seconds,
    fitsDaily,
    ...(info.dailyRequests !== undefined ? { videosPerDay: Math.floor(info.dailyRequests / requests) } : {}),
  };
}

/** Все провайдеры, от быстрого к медленному; не влезающие в дневной лимит — в конце. */
export function estimateAll(chars: number): ProviderEstimate[] {
  return LLM_CATALOG.map((info) => estimateProvider(info, chars)).sort(
    (a, b) => Number(b.fitsDaily) - Number(a.fitsDaily) || a.seconds - b.seconds,
  );
}

/** «≈ 3 мин», «≈ 1 ч 10 мин», «< 1 мин» */
export function formatDuration(seconds: number): string {
  if (seconds < 60) return '< 1 мин';
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) return `≈ ${minutes} мин`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return `≈ ${h} ч${m ? ` ${m} мин` : ''}`;
}
