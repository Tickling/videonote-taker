// Карточка «Нейросеть»: выбор, время на это видео, лимит.
import { Brain, ChevronDown } from 'lucide-react';
import { useState } from 'react';
import { LLM_CATALOG } from '@domain/valueObjects/LlmCatalog';
import type { SummaryProvider } from '@domain/valueObjects/Providers';
import { selectedModel, summaryApiKey } from '@domain/valueObjects/UserSettings';
import { openSettings } from './actions';
import { ResetInfo } from './components';
import { ProviderAdvice, SpeedLine } from './ProviderAdvice';
import { useContainer, useSettings } from './hooks';

const ADD = '__add__';
const TAG = { free: 'бесплатно', trial: 'пробно $5', paid: 'платно' } as const;

/**
 * Быстрое переключение нейросети прямо у кнопки «Создать конспект»: все провайдеры, для
 * которых есть ключ, и их модели. Бесплатные помечены. Выбор сразу сохраняется в настройках.
 */
export function ModelQuickSwitch({ transcriptChars, durationSec }: { transcriptChars?: number; durationSec?: number } = {}) {
  const { settings, loaded } = useSettings();
  const { settings: repo } = useContainer();
  const [compare, setCompare] = useState(false);
  if (!loaded) return null;
  const providers = LLM_CATALOG.filter((p) => p.id === settings.summaryProvider || summaryApiKey(settings, p.id) !== null);
  if (!providers.some((p) => summaryApiKey(settings, p.id) !== null)) return null;

  const current = `${settings.summaryProvider}|${selectedModel(settings) ?? ''}`;
  const choose = (value: string): void => {
    if (value === ADD) {
      openSettings();
      return;
    }
    const [provider, model = ''] = value.split('|') as [SummaryProvider, string?];
    void repo.save({ ...settings, summaryProvider: provider, summaryModels: { ...settings.summaryModels, [provider]: model } });
  };
  const custom = selectedModel(settings);
  const currentInfo = providers.find((p) => p.id === settings.summaryProvider);
  const customMissing = custom && currentInfo && !currentInfo.models.some((m) => m.id === custom);

  const choosePreset = (provider: SummaryProvider): void => void repo.save({ ...settings, summaryProvider: provider });
  return (
    <div className="space-y-1.5 rounded-lg border border-slate-200 p-2" data-testid="model-card">
      <label className="flex items-center gap-1.5">
        <Brain size={15} className="shrink-0 text-orange-500" aria-hidden />
        <span className="sr-only">Нейросеть</span>
        <select
          data-testid="model-quick-switch"
          aria-label="Нейросеть для конспекта"
          value={current}
          onChange={(e) => choose(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs font-medium text-slate-800 focus:border-orange-400 focus:outline-none"
        >
          {providers.map((p) => (
            <optgroup key={p.id} label={`${p.name} · ${TAG[p.access]}`}>
              <option value={`${p.id}|`}>
                {p.name}: 🪄 авто ({TAG[p.access]})
              </option>
              {p.models.map((m) => (
                <option key={m.id} value={`${p.id}|${m.id}`}>
                  {m.label}
                  {` (${TAG[p.access]})`}
                </option>
              ))}
              {customMissing && p.id === settings.summaryProvider && <option value={current}>{custom}</option>}
            </optgroup>
          ))}
          <option value={ADD}>➕ Добавить другую бесплатную нейросеть…</option>
        </select>
      </label>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 pl-5 text-[11px] text-slate-500">
        {transcriptChars ? <SpeedLine settings={settings} chars={transcriptChars} onChoose={choosePreset} /> : null}
        {currentInfo && <ResetInfo info={currentInfo} mini />}
        {transcriptChars ? (
          <button
            type="button"
            data-testid="compare-toggle"
            aria-expanded={compare}
            onClick={() => setCompare((v) => !v)}
            className="ml-auto inline-flex items-center gap-0.5 font-medium text-orange-700 hover:underline"
          >
            Сравнить <ChevronDown size={12} className={compare ? 'rotate-180 transition' : 'transition'} />
          </button>
        ) : null}
      </div>
      {compare && transcriptChars ? <ProviderAdvice settings={settings} chars={transcriptChars} {...(durationSec ? { durationSec } : {})} onChoose={choosePreset} /> : null}
    </div>
  );
}
