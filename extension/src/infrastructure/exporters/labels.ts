// Подписи типов видео и платформ.
import { providerLabel } from '@domain/valueObjects/LlmCatalog';
import { SummaryProvider, type TranscriptSource } from '@domain/valueObjects/Providers';
import { VideoPlatform } from '@domain/valueObjects/VideoPlatform';
import { VideoType } from '@domain/valueObjects/VideoType';

export const VIDEO_TYPE_LABELS: Record<VideoType, { emoji: string; label: string }> = {
  [VideoType.AUTO]: { emoji: '🪄', label: 'Авто' },
  [VideoType.EDUCATIONAL]: { emoji: '🎓', label: 'Обучающий' },
  [VideoType.INTERVIEW]: { emoji: '🎙️', label: 'Интервью' },
  [VideoType.ENTERTAINMENT]: { emoji: '🎬', label: 'Развлечение' },
  [VideoType.MOVIE]: { emoji: '🎞️', label: 'Фильм' },
};

/** Что войдёт в конспект для каждого типа видео (подсказки в интерфейсе). */
export const VIDEO_TYPE_HINTS: Record<VideoType, string> = {
  [VideoType.AUTO]: 'Не знаете, какой тип? ИИ сам определит по названию и транскрипту и сделает подходящий конспект',
  [VideoType.EDUCATIONAL]: 'Главные мысли и идеи, о чём видео, таймкоды + помощь от ИИ: что почитать по теме и практический пример',
  [VideoType.INTERVIEW]: 'Основные идеи собеседников, яркие цитаты, выводы и таймкоды',
  [VideoType.ENTERTAINMENT]: 'Коротко: суть видео и таймкоды',
  [VideoType.MOVIE]: 'Мысли и идеи, о чём фильм, герои по именам, таймкоды и оценка ИИ из 10',
};

/** «🎓 Обучающий», с пометкой, если тип определил ИИ. */
export function videoTypeText(note: { videoType: VideoType; summary?: { videoType: VideoType; autoDetected?: boolean } | null }): string {
  const type = VIDEO_TYPE_LABELS[note.summary?.videoType ?? note.videoType];
  return `${type.emoji} ${type.label}${note.summary?.autoDetected ? ' (определён автоматически)' : ''}`;
}

export const PLATFORM_LABELS: Record<VideoPlatform, string> = {
  [VideoPlatform.YOUTUBE]: 'YouTube',
  [VideoPlatform.RUTUBE]: 'Rutube',
  [VideoPlatform.VK_VIDEO]: 'VK Видео',
};

export const SUMMARY_PROVIDER_LABELS = Object.fromEntries(
  Object.values(SummaryProvider).map((p) => [p, p === SummaryProvider.OPENAI_GPT4O ? 'OpenAI GPT-4o' : providerLabel(p)]),
) as Record<SummaryProvider, string>;

/** «GPT-OSS 120B · Groq (бесплатно)» — какой моделью написан конспект. */
export function summaryProviderText(summary: { provider: SummaryProvider; model?: string }): string {
  return summary.model ? providerLabel(summary.provider, summary.model) : SUMMARY_PROVIDER_LABELS[summary.provider];
}

export const TRANSCRIPT_SOURCE_LABELS: Record<TranscriptSource, string> = {
  subtitles: 'Автосубтитры',
  whisper: 'OpenAI Whisper',
  local_whisper: 'Локальный Whisper',
};
