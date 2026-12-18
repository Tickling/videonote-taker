import type { Summary } from '@domain/entities/Summary';
import { VideoType } from '@domain/valueObjects/VideoType';
import type { RawSummary } from '@shared/summaryContract';
import { buildSummarySections, type SummarySection } from '@shared/summaryLayout';

/** Конспект домена → общий формат (секунды вместо Timestamp) для раскладки по типу видео. */
export function toRawSummary(summary: Summary): RawSummary {
  return {
    shortResume: summary.shortResume,
    keyPoints: summary.keyPoints.map((k) => ({ text: k.text, timestamp: k.timestamp.seconds })),
    detailedNotes: summary.detailedNotes,
    topics: [], // темы уже сохранены в detailedNotes
    quotes: summary.quotes.map((q) => ({ text: q.text, timestamp: q.timestamp.seconds })),
    ideas: summary.ideas ?? [],
    conclusions: summary.conclusions ?? [],
    characters: summary.characters ?? [],
    rating: summary.rating ?? null,
    furtherReading: summary.furtherReading ?? [],
    example: summary.example ?? '',
  };
}

export function summarySections(summary: Summary): SummarySection[] {
  // Конспект всегда пишется по конкретному типу; «Авто» здесь только у битых данных
  const type = summary.videoType === VideoType.AUTO ? VideoType.EDUCATIONAL : summary.videoType;
  return buildSummarySections(toRawSummary(summary), type);
}

export type { SummarySection };
