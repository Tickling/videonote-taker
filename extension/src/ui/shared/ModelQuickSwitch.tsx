import { Brain } from 'lucide-react';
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

  return (
    <div className="space-y-0.5">
    <label className="flex items-center gap-2 text-xs text-slate-600">
      <Brain size={14} className="shrink-0 text-orange-500" />
      <span className="shrink-0">Нейросеть:</span>
      <select
        data-testid="model-quick-switch"
        value={current}
        onChange={(e) => choose(e.target.value)}
        className="min-w-0 flex-1 rounded-md border border-slate-200 bg-white px-2 py-1 text-xs focus:border-orange-400 focus:outline-none"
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
    {transcriptChars ? (
      <div className="pl-6">
        <SpeedLine settings={settings} chars={transcriptChars} onChoose={(provider) => void repo.save({ ...settings, summaryProvider: provider })} />
      </div>
    ) : null}
    {currentInfo && (
      <div className="pl-6">
        <ResetInfo info={currentInfo} compact />
      </div>
    )}
    {transcriptChars ? (
      <div className="pl-6 pt-1">
        <ProviderAdvice
          settings={settings}
          chars={transcriptChars}
          {...(durationSec ? { durationSec } : {})}
          onChoose={(provider) => void repo.save({ ...settings, summaryProvider: provider })}
        />
      </div>
    ) : null}
    </div>
  );
}
