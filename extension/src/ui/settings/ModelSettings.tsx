import { ExternalLink } from 'lucide-react';
import { useState } from 'react';
import type { LlmProviderInfo } from '@domain/valueObjects/LlmCatalog';
import { AccessBadge, cx, ResetInfo } from '../shared/components';

const CUSTOM = '__custom__';
const ACCESS_SHORT = { free: 'бесплатно', trial: 'пробный кредит', paid: 'платно' } as const;

/** Карточка провайдера: название, «Бесплатно»/«Платно», чем хорош, есть ли ключ. */
export function ProviderOption({ info, checked, hasKey, onChange }: { info: LlmProviderInfo; checked: boolean; hasKey: boolean; onChange: () => void }) {
  return (
    <label
      data-provider={info.id}
      className={cx('flex cursor-pointer gap-3 rounded-lg border p-3 transition', checked ? 'border-orange-400 bg-orange-50/60' : 'border-slate-200 hover:bg-slate-50')}
    >
      <input type="radio" checked={checked} onChange={onChange} className="mt-0.5 accent-orange-500" />
      <span className="min-w-0 flex-1">
        <span className="flex flex-wrap items-center gap-2 text-sm font-medium text-slate-900">
          {info.name} <AccessBadge access={info.access} />
          {hasKey && <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-normal text-slate-600">🔑 ключ добавлен</span>}
        </span>
        <span className="block text-xs text-slate-500">{info.tagline}</span>
        <ResetInfo info={info} compact />
      </span>
    </label>
  );
}

/** Выбор модели: «Авто», модели из каталога или своя (если провайдер выпустил новую). */
export function ModelPicker({ info, value, onChange }: { info: LlmProviderInfo; value: string; onChange: (model: string) => void }) {
  const known = value === '' || info.models.some((m) => m.id === value);
  const [custom, setCustom] = useState(!known);
  const selectValue = custom ? CUSTOM : value;
  return (
    <div className="space-y-2">
      <label className="block">
        <span className="mb-1 block text-sm font-medium text-slate-700">🧠 Модель {info.name}</span>
        <select
          data-testid="model-select"
          value={selectValue}
          onChange={(e) => {
            if (e.target.value === CUSTOM) {
              setCustom(true);
              return;
            }
            setCustom(false);
            onChange(e.target.value);
          }}
          className="w-full rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm focus:border-orange-400 focus:outline-none"
        >
          <option value="">🪄 Авто — лучшая доступная, при лимите переключается сама</option>
          {info.models.map((m) => (
            <option key={m.id} value={m.id}>
              {m.label}
              {m.note ? ` — ${m.note}` : ''} · {ACCESS_SHORT[info.access]}
            </option>
          ))}
          <option value={CUSTOM}>✏️ Своя модель (вписать название)…</option>
        </select>
      </label>
      {custom && (
        <input
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={`например, ${info.models[0]?.id ?? 'model-name'}`}
          spellCheck={false}
          className="w-full rounded-lg border border-slate-200 px-3 py-2 font-mono text-sm focus:border-orange-400 focus:outline-none"
        />
      )}
      <p className="text-xs text-slate-500">
        {value
          ? 'Конспект пишет выбранная модель. Если у неё кончится лимит, на время возьмём другую модель этого провайдера.'
          : 'Длинные видео пишутся сразу в нескольких моделях — так быстрее, а лимиты у моделей раздельные.'}
      </p>
    </div>
  );
}

/** Как получить ключ: шаги, ссылка, лимиты бесплатного тарифа. */
export function KeyHowTo({ info }: { info: LlmProviderInfo }) {
  return (
    <details className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm" open={info.free}>
      <summary className="cursor-pointer font-medium text-slate-800">Как получить {info.free ? 'бесплатный ' : ''}ключ {info.name}</summary>
      <ol className="mt-2 list-decimal space-y-1 pl-5 text-slate-700">
        {info.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <a href={info.keyUrl} target="_blank" rel="noreferrer" className="mt-2 inline-flex items-center gap-1 font-medium text-orange-700 hover:underline">
        Открыть страницу ключей <ExternalLink size={12} />
      </a>
      <p className="mt-2 text-xs text-slate-500">
        {info.free ? 'Лимиты бесплатного тарифа: ' : 'Условия: '}
        {info.limits}
      </p>
      <ResetInfo info={info} />
    </details>
  );
}
