// «Как пользоваться»: быстрый старт, нейросети, типы видео, форматы, подкаст, Pro.
import { BookOpen } from 'lucide-react';
import type { ReactNode } from 'react';
import { LLM_CATALOG } from '@domain/valueObjects/LlmCatalog';
import { VIDEO_TYPES } from '@domain/valueObjects/VideoType';
import { VIDEO_TYPE_HINTS, VIDEO_TYPE_LABELS } from '@infrastructure/exporters/labels';
import { AccessBadge } from '../shared/components';

function Topic({ title, children, open }: { title: string; children: ReactNode; open?: boolean }) {
  return (
    <details className="group rounded-xl border border-slate-200 bg-slate-50/60 px-4 py-3" {...(open ? { open: true } : {})}>
      <summary className="cursor-pointer list-none text-sm font-semibold text-slate-900 marker:hidden">
        <span className="mr-1.5 inline-block text-slate-400 transition group-open:rotate-90">▸</span>
        {title}
      </summary>
      <div className="mt-3 space-y-2 text-sm leading-relaxed text-slate-700">{children}</div>
    </details>
  );
}

const Kbd = ({ children }: { children: ReactNode }) => <kbd className="rounded border border-slate-300 bg-white px-1 text-xs">{children}</kbd>;

/** Раздел «Как пользоваться»: быстрый старт, нейросети, типы видео, форматы выгрузки. */
export function HowToUse() {
  return (
    <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm" data-testid="how-to-use">
      <h2 className="mb-4 flex items-center gap-2 text-base font-semibold text-slate-900">
        <BookOpen size={18} className="text-orange-500" /> Как пользоваться
      </h2>
      <div className="space-y-2">
        <Topic title="🚀 Быстрый старт — 3 шага">
          <ol className="list-decimal space-y-1 pl-5">
            <li>
              Добавьте бесплатный ключ нейросети в разделе <b>«Нейросеть для конспекта»</b> ниже (проще всего — Groq или Google Gemini, ключ за 2 минуты).
            </li>
            <li>Откройте видео на YouTube и нажмите значок расширения на панели браузера.</li>
            <li>
              Нажмите <b>«Создать конспект»</b>. Внизу окна видно, сколько осталось. Окно можно закрыть — работа продолжится, конспект сохранится в «Истории».
            </li>
          </ol>
          <p>
            Скриншот кадра — <Kbd>Ctrl</Kbd>+<Kbd>Shift</Kbd>+<Kbd>S</Kbd> во время просмотра. На странице видео справа внизу есть оранжевая кнопка — там конспект рядом с видео, а
            клик по таймкоду перематывает видео.
          </p>
        </Topic>

        <Topic title="🧠 Зачем нейросети и что они дают">
          <p>Работа идёт в два этапа:</p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>Транскрипт</b> — текст того, что говорят в видео. Берётся из субтитров YouTube бесплатно и за секунды. Если субтитров нет — нужен Whisper (раздел
              «Транскрибация»).
            </li>
            <li>
              <b>Конспект</b> — нейросеть читает транскрипт и пишет главные мысли, выводы, таймкоды. Это самый долгий этап, и от выбранной нейросети зависит скорость.
            </li>
          </ul>
          <p>
            <b>Какую выбрать?</b> Любую бесплатную — качество близкое, отличаются скорость и лимиты. В окне расширения под выбором нейросети видно, сколько займёт именно это видео,
            а кнопка «Сравнить» показывает все варианты.
          </p>
          <ul className="space-y-1.5">
            {LLM_CATALOG.map((p) => (
              <li key={p.id} className="flex flex-wrap items-baseline gap-x-2">
                <b className="text-slate-900">{p.name}</b>
                <AccessBadge access={p.access} />
                <span className="text-slate-600">— {p.tagline}</span>
              </li>
            ))}
          </ul>
          <p>
            <b>«🪄 авто»</b> — расширение само берёт подходящие модели этой нейросети и пишет части видео параллельно. Конкретную модель стоит выбирать, только если она вам больше
            нравится.
          </p>
          <p>
            <b>Добавьте 2–3 бесплатных ключа.</b> Если у одной нейросети кончится лимит или она недоступна (например, Gemini в России без VPN), конспект продолжит следующая — об
            этом будет написано внизу окна, готовые части не теряются.
          </p>
        </Topic>

        <Topic title="🎬 Типы видео — что попадёт в конспект">
          <p>От типа зависит, из каких разделов будет конспект. Не уверены — оставьте «Авто».</p>
          <ul className="space-y-1.5">
            {VIDEO_TYPES.map((t) => (
              <li key={t}>
                <b className="text-slate-900">
                  {VIDEO_TYPE_LABELS[t].emoji} {VIDEO_TYPE_LABELS[t].label}
                </b>{' '}
                — {VIDEO_TYPE_HINTS[t].charAt(0).toLowerCase() + VIDEO_TYPE_HINTS[t].slice(1)}
              </li>
            ))}
          </ul>
          <p className="text-slate-500">Тип можно поменять и после: внизу полного конспекта есть «Пересоздать» — транскрипт заново не скачивается.</p>
        </Topic>

        <Topic title="📄 Word, Markdown или «Копировать» — что выгружать">
          <div className="overflow-hidden rounded-lg border border-slate-200 bg-white">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-3 py-2">Формат</th>
                  <th className="px-3 py-2">Что это</th>
                  <th className="px-3 py-2">Когда выбирать</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 align-top">
                <tr>
                  <td className="px-3 py-2 font-semibold">Word (.docx)</td>
                  <td className="px-3 py-2">Готовый красивый документ: заголовки, жирный, скриншоты, ссылки-таймкоды.</td>
                  <td className="px-3 py-2">Распечатать, отправить коллеге, открыть в Word / Google Docs / Pages. <b>Если сомневаетесь — берите Word.</b></td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-semibold">Markdown (.md)</td>
                  <td className="px-3 py-2">Простой текстовый файл с разметкой (**жирный**, # заголовок). Лёгкий, открывается где угодно.</td>
                  <td className="px-3 py-2">Для заметок в Obsidian, Notion, Bear, GitHub — они показывают его красиво и позволяют искать и связывать заметки.</td>
                </tr>
                <tr>
                  <td className="px-3 py-2 font-semibold">Копировать</td>
                  <td className="px-3 py-2">Текст конспекта в буфер обмена, без картинок.</td>
                  <td className="px-3 py-2">Быстро вставить в чат, письмо или заметку.</td>
                </tr>
              </tbody>
            </table>
          </div>
        </Topic>

        <Topic title="⭐ Pro — что бесплатно, а что платно">
          <p>
            Бесплатно и без ограничений: конспекты YouTube, транскрипт, скриншоты, экспорт в Word и Markdown, история. В Pro добавляются подкаст и конспекты Rutube и VK
            Видео.
          </p>
          <p>
            Сначала можно попробовать Pro 7 дней бесплатно, кнопка — в разделе «⭐ Pro» ниже. После оплаты вы получите ключ <code>VNT1-…</code>: вставьте его в
            тот же раздел и нажмите «Активировать». Ключ хранится в профиле Chrome — на другом компьютере с тем же профилем Pro включится сам.
          </p>
        </Topic>

        <Topic title="🎧 Подкаст — видео в аудиофайл">
          <p>
            Подкаст — это вся звуковая дорожка видео одним файлом: слушать в дороге, на прогулке, в наушниках. Нейросеть и ключи не нужны, тип видео не важен — подкаст одинаковый для любого видео. Кнопка «Создать подкаст» включается в
            разделе «Общие» ниже: можно показывать только конспект (по умолчанию), только подкаст или обе кнопки.
          </p>
          <ul className="list-disc space-y-1 pl-5">
            <li>
              <b>YouTube, открытый во вкладке</b> — звук скачивает сам браузер: видео без звука прокрутится с начала до конца на скорости 16×, файл .webm (или .m4a)
              сохранится в «Загрузки». Работает с VPN в браузере (Browsec и т. п.) и с VPN на весь компьютер, сервер не нужен. Пока идёт подкаст, вкладку не
              закрывайте; если так не получится — расширение само попробует через сервер.
            </li>
            <li>
              <b>Быстро, MP3</b> — через сервер VideoNote (полная версия, start-backend): обычно это занимает минуты. Файл появится в «Загрузках», кнопка «Показать»
              откроет папку.
            </li>
            <li>
              <b>Без сервера</b> — «Записать звук вкладки»: видео проиграется с начала до конца, звук записывается в реальном времени (файл .webm, открывается в браузере и VLC).
              Запись остановится сама в конце, или нажмите «Остановить и сохранить».
            </li>
          </ul>
        </Topic>

        <Topic title="🪟 Окно расширения и настройки">
          <ul className="list-disc space-y-1 pl-5">
            <li>
              Внизу окна — <b>«Новый конспект»</b> и <b>«История»</b> (все сохранённые конспекты с поиском).
            </li>
            <li>Кнопки «Конспект», «Транскрипт», «Скриншоты» открывают раздел прямо в окне, назад — стрелкой «← Назад».</li>
            <li>Что показывать в окне, выбирается в разделе «Общие» ниже.</li>
            <li>
              После «Сохранить» нажмите «Вернуться к видео», а «Отмена» — вернуться без сохранения. Обе кнопки возвращают на вкладку, с которой вы открыли настройки.
            </li>
          </ul>
        </Topic>
      </div>
    </section>
  );
}
