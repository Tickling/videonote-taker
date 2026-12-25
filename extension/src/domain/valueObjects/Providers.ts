// Провайдеры транскрипции и конспекта.
export enum TranscriptionProvider {
  SUBTITLES = 'subtitles', // Бесплатно, по умолчанию
  OPENAI_WHISPER = 'whisper', // Платно, опционально
  LOCAL_WHISPER = 'local_whisper', // Бесплатно, требует whisper.cpp рядом с backend
}

export enum SummaryProvider {
  GROQ = 'groq', // Бесплатно, по умолчанию
  GEMINI = 'gemini', // Бесплатно (ключ Google AI Studio)
  OPENROUTER = 'openrouter', // Бесплатно (модели «:free»)
  CEREBRAS = 'cerebras', // Бесплатно
  MISTRAL = 'mistral', // Бесплатно (тариф Experiment)
  OPENAI_GPT4O = 'gpt4o', // Платно, опционально
}

export type TranscriptSource = 'subtitles' | 'whisper' | 'local_whisper';
