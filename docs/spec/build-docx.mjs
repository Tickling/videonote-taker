// Собирает docs/VideoNote-Taker-Spec.docx — ТЗ и описание системы (бизнес- и системный анализ,
// варианты использования, сиквенс-диаграммы, BPMN, дизайн форм, технологии).
// Картинки берутся из docs/diagrams (их рисует render-diagrams.mjs) и docs/spec/forms (скриншоты e2e).
// Запуск из корня репозитория: node docs/spec/build-docx.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AlignmentType, Bookmark, BorderStyle, Document, Footer, Header, HeadingLevel, ImageRun, InternalHyperlink,
  LevelFormat, Packer, PageBreak, PageNumber, PageOrientation, Paragraph, ShadingType, Table, TableCell,
  TableRow, TextRun, VerticalAlign, WidthType,
} from 'docx';
import { CHANGES, DESIGN, FORMS, TECH, TESTS, UC, CONTENT } from './spec-content.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(root, 'docs/VideoNote-Taker-Spec.docx');
const FONT = 'Arial';
const ACCENT = 'C2410C'; // оранжевый бренда
const PORTRAIT_W = 9638; // ширина текста A4 при полях 2 см, DXA
const LANDSCAPE_W = 14570;

// ---------- текст ----------
/** Строка с разметкой **жирный** и `код` → набор TextRun. */
function runs(text, base = {}) {
  const out = [];
  const re = /(\*\*[^*]+\*\*|`[^`]+`)/g;
  let last = 0;
  for (const m of text.matchAll(re)) {
    if (m.index > last) out.push(new TextRun({ text: text.slice(last, m.index), font: FONT, ...base }));
    const t = m[0];
    if (t.startsWith('**')) out.push(new TextRun({ text: t.slice(2, -2), bold: true, font: FONT, ...base }));
    else out.push(new TextRun({ text: t.slice(1, -1), font: 'Consolas', size: (base.size ?? 21) - 1, color: '9A3412', ...base, }));
    last = m.index + t.length;
  }
  if (last < text.length) out.push(new TextRun({ text: text.slice(last), font: FONT, ...base }));
  return out;
}
const p = (text, opts = {}) => new Paragraph({ children: runs(text, opts.run), spacing: { after: 120, line: 288 }, ...opts.par });
const bullet = (text, level = 0) => new Paragraph({ numbering: { reference: 'bul', level }, children: runs(text), spacing: { after: 60, line: 276 } });
const num = (text, ref) => new Paragraph({ numbering: { reference: ref, level: 0 }, children: runs(text), spacing: { after: 60, line: 276 } });
let numCounter = 0;
const numberings = [];
/** Нумерованный список с собственной нумерацией (каждый список начинается с 1). */
function olist(items) {
  const ref = `num${numCounter++}`;
  numberings.push({ reference: ref, levels: [{ level: 0, format: LevelFormat.DECIMAL, text: '%1.', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 540, hanging: 300 } } } }] });
  return items.map((t) => num(t, ref));
}

// ---------- заголовки и содержание ----------
const toc = [];
let hCount = 0;
function heading(text, level) {
  const id = `h${++hCount}`;
  if (level <= 2) toc.push({ text, level, id });
  const lv = [HeadingLevel.HEADING_1, HeadingLevel.HEADING_2, HeadingLevel.HEADING_3][level - 1];
  return new Paragraph({ heading: lv, children: [new Bookmark({ id, children: [new TextRun({ text, font: FONT })] })] });
}
const h1 = (t) => heading(t, 1);
const h2 = (t) => heading(t, 2);
const h3 = (t) => heading(t, 3);

// ---------- таблицы ----------
const border = { style: BorderStyle.SINGLE, size: 4, color: 'D6D3D1' };
const borders = { top: border, bottom: border, left: border, right: border };
function cell(text, width, { head = false, fill, keep = false } = {}) {
  const parts = Array.isArray(text) ? text : String(text).split('\n');
  return new TableCell({
    width: { size: width, type: WidthType.DXA },
    borders,
    verticalAlign: VerticalAlign.TOP,
    shading: head ? { fill: 'FFEDD5', type: ShadingType.CLEAR, color: 'auto' } : fill ? { fill, type: ShadingType.CLEAR, color: 'auto' } : undefined,
    margins: { top: 60, bottom: 60, left: 100, right: 100 },
    children: parts.map((t) => new Paragraph({ keepNext: keep, children: runs(t, { size: 18, bold: head || undefined }), spacing: { after: 20, line: 252 } })),
  });
}
/** Таблица: headers — заголовки, rows — строки, rel — относительные ширины колонок. */
function table(headers, rows, rel, total = PORTRAIT_W) {
  const sum = rel.reduce((a, b) => a + b, 0);
  const widths = rel.map((r) => Math.floor((r / sum) * total));
  widths[widths.length - 1] += total - widths.reduce((a, b) => a + b, 0);
  return new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: widths,
    rows: [
      new TableRow({ tableHeader: true, children: headers.map((h, i) => cell(h, widths[i], { head: true })) }),
      ...rows.map((r, ri) => new TableRow({ cantSplit: true, children: r.map((c, i) => cell(c, widths[i], { fill: ri % 2 ? 'FAFAF9' : undefined })) })),
    ],
  });
}
/** Таблица «поле — значение» для спецификаций вариантов использования. */
function kv(rows, total = PORTRAIT_W) {
  const w = [Math.round(total * 0.24), total - Math.round(total * 0.24)];
  return new Table({
    width: { size: total, type: WidthType.DXA },
    columnWidths: w,
    // keepNext во всех строках, кроме последней: Word не разрывает такую таблицу между страницами
    rows: rows.map(([k, v], i) => { const keep = i < rows.length - 1; return new TableRow({ cantSplit: true, children: [cell(k, w[0], { head: true, keep }), cell(v, w[1], { keep })] }); }),
  });
}
const gap = () => new Paragraph({ children: [], spacing: { after: 80 } });

// ---------- картинки ----------
function pngSize(file) {
  const b = fs.readFileSync(file);
  return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
}
let figN = 0;
/** Картинка с подписью. maxW/maxH — в пикселях документа (96 dpi). */
function figure(rel, caption, { maxW = 640, maxH = 820, scale = 1 } = {}) {
  const file = path.join(root, rel);
  const { w, h } = pngSize(file);
  let width = Math.min(maxW, w * scale);
  let height = (h * width) / w;
  if (height > maxH) { height = maxH; width = (w * height) / h; }
  figN += 1;
  return [
    new Paragraph({ alignment: AlignmentType.CENTER, keepNext: true, spacing: { before: 120, after: 60 },
      children: [new ImageRun({ type: 'png', data: fs.readFileSync(file), transformation: { width: Math.round(width), height: Math.round(height) }, altText: { title: caption, description: caption, name: path.basename(rel) } })] }),
    new Paragraph({ alignment: AlignmentType.CENTER, spacing: { after: 200 }, children: runs(`Рисунок ${figN}. ${caption}`, { size: 18, italics: true, color: '57534E' }) }),
  ];
}
const pageBreak = () => new Paragraph({ children: [new PageBreak()] });

// ---------- разделы документа (портрет / альбом) ----------
const sections = [];
let current = null;
function startSection(landscape) {
  current = { landscape, children: [] };
  sections.push(current);
}
const add = (...items) => current.children.push(...items.flat());
const W = () => (current.landscape ? LANDSCAPE_W : PORTRAIT_W);

// =====================================================================
// Титул
// =====================================================================
startSection(false);
add(
  new Paragraph({ spacing: { before: 2400, after: 200 }, children: [new TextRun({ text: 'VideoNote Taker', font: FONT, size: 64, bold: true, color: ACCENT })] }),
  new Paragraph({ spacing: { after: 120 }, children: [new TextRun({ text: 'Техническое задание и описание системы', font: FONT, size: 36, bold: true })] }),
  new Paragraph({ spacing: { after: 600 }, children: [new TextRun({ text: 'Бизнес-анализ · системный анализ · варианты использования · сиквенс-диаграммы · BPMN · дизайн форм · технологии', font: FONT, size: 22, color: '57534E' })] }),
  kv([
    ['Продукт', 'Расширение Chrome «VideoNote Taker» и локальный сервер VideoNote'],
    ['Версия продукта', '1.3.0'],
    ['Дата документа', '25.12.2026'],
    ['Репозиторий', 'github.com/Tickling/videonote-taker'],
    ['Статус', 'Реализовано; документ описывает фактическое поведение кода'],
  ]),
  pageBreak(),
);
const tocAnchor = current.children.length; // сюда вставим содержание после сборки

// =====================================================================
// 1. О документе
// =====================================================================
add(h1('1. О документе'));
add(p(CONTENT.about.purpose));
add(h2('1.1. Для кого документ'));
CONTENT.about.readers.forEach((t) => add(bullet(t)));
add(h2('1.2. Термины'));
add(table(['Термин', 'Значение'], CONTENT.glossary, [1, 3]));
add(h2('1.3. История версий'));
add(table(['Версия', 'Что изменилось'], CHANGES, [1, 5]));

// =====================================================================
// 2. Бизнес-анализ
// =====================================================================
add(pageBreak(), h1('2. Бизнес-анализ'));
const BA = CONTENT.business;
add(h2('2.1. Проблема'));
BA.problem.forEach((t) => add(p(t)));
add(h2('2.2. Решение и ценность'));
add(p(BA.solution));
BA.value.forEach((t) => add(bullet(t)));
add(h2('2.3. Целевая аудитория'));
add(table(['Сегмент', 'Задача', 'Что важно', 'Как продукт помогает'], BA.personas, [1.2, 1.6, 1.5, 2]));
add(h2('2.4. Цели и метрики'));
add(table(['Цель', 'Метрика', 'Целевое значение'], BA.kpi, [2, 2.2, 1.3]));
add(h2('2.5. Заинтересованные стороны'));
add(table(['Сторона', 'Интерес', 'Влияние'], BA.stakeholders, [1.3, 3, 1]));
add(h2('2.6. Монетизация: бесплатно и Pro'));
add(p(BA.monetization));
add(table(['Возможность', 'Бесплатно', 'Pro', 'Автор'], BA.featureMatrix, [2.6, 1, 1, 1]));
add(gap(), p('**Тарифы.** Цена указана за весь срок; в годовых тарифах — подарочные месяцы.'));
add(table(['Тариф', 'Цена', 'Подарок', 'Итого месяцев', 'Цена в месяц', 'Выгода'], BA.tariffs, [1.2, 1, 1, 1, 1, 0.9]));
add(gap());
BA.monetizationNotes.forEach((t) => add(bullet(t)));
add(h2('2.7. Бизнес-правила'));
add(table(['№', 'Правило', 'Где в коде'], BA.rules, [0.6, 4, 2]));
add(h2('2.8. Риски и допущения'));
add(table(['Риск', 'Вероятность', 'Последствие', 'Что сделано'], BA.risks, [1.5, 1.1, 1.5, 2.3]));

// BPMN — на альбомных страницах
startSection(true);
add(h2('2.9. Бизнес-процессы (BPMN 2.0)'));
add(p(BA.bpmnIntro));
for (const b of BA.bpmn) {
  add(h3(b.title));
  add(figure(b.file, b.caption, { maxW: 960, maxH: 470 }));
  b.notes.forEach((t) => add(bullet(t)));
  add(pageBreak());
}
current.children.pop(); // последний разрыв страницы не нужен — дальше новый раздел

// =====================================================================
// 3. Системный анализ
// =====================================================================
startSection(false);
const SA = CONTENT.system;
add(h1('3. Системный анализ'));
add(h2('3.1. Границы системы'));
SA.scope.forEach((t) => add(p(t)));
add(table(['Внешняя система', 'Что даёт', 'Как связана'], SA.externals, [1.4, 2.4, 2.2]));

startSection(true);
add(h2('3.2. Архитектура'));
add(figure('docs/diagrams/01-architecture.png', 'Компоненты системы и связи между ними', { maxW: 960, maxH: 560 }));
add(p(SA.archNote));

startSection(false);
add(h3('Компоненты'));
add(table(['Компонент', 'Где работает', 'Ответственность', 'Главные файлы'], SA.components, [1.3, 1.2, 2.6, 2.2]));
add(h3('Слои кода (гексагональная архитектура)'));
add(table(['Слой', 'Что внутри', 'Правило'], SA.layers, [1.1, 2.6, 2.2]));
add(h2('3.3. Функциональные требования'));
add(table(['№', 'Требование', 'UC', 'Статус'], SA.fr, [0.7, 4.4, 0.8, 0.9]));
add(h2('3.4. Нефункциональные требования'));
add(table(['№', 'Категория', 'Требование', 'Как обеспечено'], SA.nfr, [0.7, 1.1, 2.4, 2.6]));

startSection(true);
add(h2('3.5. Модель данных'));
add(figure('docs/diagrams/11-data.png', 'Сущности и их связи (ER-диаграмма)', { maxW: 960, maxH: 400 }));
add(table(['Хранилище', 'Ключ', 'Что хранит', 'Кто пишет', 'Кто читает'], SA.storage, [1.1, 1.2, 2.6, 1.4, 1.4], LANDSCAPE_W));

startSection(false);
add(h2('3.6. Состояния'));
add(figure('docs/diagrams/09-states.png', 'Состояния задачи конспекта и подкаста', { maxW: 420, maxH: 760 }));
add(figure('docs/diagrams/10-pro-states.png', 'Состояния лицензии Pro', { maxW: 640 }));
add(table(['Состояние Pro', 'Когда', 'Что видит пользователь'], SA.proStates, [1, 2.4, 2.6]));
add(h2('3.7. API сервера VideoNote'));
add(p(SA.apiNote));
add(table(['Метод и путь', 'Назначение', 'Запрос', 'Ответ'], SA.api, [1.7, 1.8, 1.7, 1.8]));
add(h2('3.8. Сообщения внутри расширения'));
add(p(SA.messagesNote));
add(table(['Сообщение', 'Откуда → куда', 'Зачем'], SA.messages, [1.9, 1.5, 2.6]));
add(h2('3.9. Коды ошибок'));
add(p(SA.errorsNote));
add(table(['Код', 'Когда', 'Что предлагает интерфейс'], SA.errors, [2.1, 2.2, 2.2]));
add(h2('3.10. Лицензионный ключ Pro'));
SA.license.forEach((t) => add(p(t)));
add(table(['Поле', 'Тип', 'Смысл'], SA.licenseFields, [0.8, 1, 3.4]));
add(h2('3.11. Разрешения браузера'));
add(table(['Разрешение / хост', 'Зачем нужно'], SA.permissions, [1.4, 4]));

// =====================================================================
// 4. Варианты использования
// =====================================================================
add(pageBreak(), h1('4. Варианты использования (UC)'));
add(p(UC.intro));
add(figure('docs/diagrams/02-usecases.png', 'Диаграмма вариантов использования', { maxW: 640 }));
add(table(['UC', 'Название', 'Актёр', 'Цель', 'Pro'], UC.list.map((u) => [u.id, u.name, u.actor, u.goal, u.pro ? 'да' : '—']), [0.7, 1.7, 1.1, 2.6, 0.5]));
for (const u of UC.list) {
  add(h3(`${u.id}. ${u.name}`));
  add(kv([
    ['Актёр', u.actor],
    ['Цель', u.goal],
    ['Предусловия', u.pre],
    ['Триггер', u.trigger],
    ['Основной поток', u.main.map((s, i) => `${i + 1}. ${s}`)],
    ['Альтернативы и ошибки', u.alt.map((s) => `• ${s}`)],
    ['Результат', u.post],
    ['Диаграммы', u.refs],
  ]));
  add(gap());
}

// =====================================================================
// 5. Флоу и сиквенс-диаграммы
// =====================================================================
add(pageBreak(), h1('5. Флоу и сиквенс-диаграммы'));
add(p(CONTENT.flows.intro));
add(h2('5.1. Сквозной пользовательский флоу'));
add(...olist(CONTENT.flows.journey));
for (const s of CONTENT.flows.sequences) {
  add(pageBreak(), h2(s.title));
  s.text.forEach((t) => add(p(t)));
  add(figure(s.file, s.caption, { maxW: 640, maxH: 760 }));
  if (s.steps) add(...olist(s.steps));
}

// =====================================================================
// 6. Дизайн форм
// =====================================================================
add(pageBreak(), h1('6. Дизайн форм'));
add(h2('6.1. Дизайн-система'));
DESIGN.principles.forEach((t) => add(bullet(t)));
add(table(['Токен', 'Значение', 'Где применяется'], DESIGN.tokens, [1.2, 1.6, 3]));
add(h3('Общие компоненты'));
add(table(['Компонент', 'Вид', 'Поведение'], DESIGN.components, [1.3, 2.2, 2.6]));
for (const group of FORMS) {
  add(pageBreak(), h2(group.title));
  group.intro.forEach((t) => add(p(t)));
  for (const f of group.forms) {
    add(h3(f.title));
    if (f.text) add(p(f.text));
    add(figure(f.file, f.caption, { maxW: f.maxW ?? 640, maxH: f.maxH ?? 620 }));
    if (f.elements) add(table(['Элемент', 'Назначение', 'Поведение и проверки'], f.elements, [1.3, 2, 2.7]));
    add(gap());
  }
}

// =====================================================================
// 7. Технологии
// =====================================================================
add(pageBreak(), h1('7. Применённые технологии'));
add(p(TECH.intro));
for (const g of TECH.groups) {
  add(h2(g.title));
  add(table(['Технология', 'Версия', 'Для чего'], g.rows, [1.4, 0.8, 3.8]));
}
add(h2(`7.${TECH.groups.length + 1}. Ключевые технические решения`));
add(table(['Решение', 'Почему так'], TECH.decisions, [1.8, 4]));

// =====================================================================
// 8. Тестирование и приёмка
// =====================================================================
add(pageBreak(), h1('8. Тестирование и приёмка'));
add(table(['Набор', 'Что проверяет', 'Результат'], TESTS.suites, [1.4, 3.4, 1.1]));
add(h2('8.1. Критерии приёмки'));
add(table(['№', 'Критерий', 'Как проверяется'], TESTS.acceptance, [0.6, 3.2, 2.2]));
add(h2('8.2. Сборка и запуск'));
TESTS.build.forEach((t) => add(bullet(t)));

// =====================================================================
// 9. Матрица трассировки
// =====================================================================
add(pageBreak(), h1('9. Матрица трассировки'));
add(p('Связь вариантов использования с требованиями, кодом и тестами.'));
add(table(['UC', 'Требования', 'Код', 'Тесты'], UC.trace, [0.6, 1, 3, 2]));

// ---------- содержание ----------
const tocParas = [
  new Paragraph({ heading: HeadingLevel.HEADING_1, children: [new TextRun({ text: 'Содержание', font: FONT })] }),
  ...toc.map((t) => new Paragraph({
    indent: { left: t.level === 2 ? 400 : 0 },
    spacing: { after: t.level === 1 ? 40 : 0, before: t.level === 1 ? 80 : 0, line: 252 },
    children: [new InternalHyperlink({ anchor: t.id, children: [new TextRun({ text: t.text, font: FONT, size: t.level === 1 ? 21 : 19, bold: t.level === 1, color: t.level === 1 ? '1C1917' : '44403C' })] })],
  })),
  pageBreak(),
];
sections[0].children.splice(tocAnchor, 0, ...tocParas);

// ---------- документ ----------
const footer = new Footer({ children: [new Paragraph({ alignment: AlignmentType.CENTER, children: [
  new TextRun({ text: 'VideoNote Taker · ТЗ v1.3.0 · стр. ', font: FONT, size: 16, color: '78716C' }),
  new TextRun({ children: [PageNumber.CURRENT], font: FONT, size: 16, color: '78716C' }),
] })] });
const header = new Header({ children: [new Paragraph({ alignment: AlignmentType.RIGHT, border: { bottom: { style: BorderStyle.SINGLE, size: 4, color: 'FDBA74', space: 4 } }, children: [new TextRun({ text: 'Техническое задание и описание системы', font: FONT, size: 16, color: 'A8A29E' })] })] });

const doc = new Document({
  creator: 'VideoNote Taker',
  title: 'VideoNote Taker — ТЗ и описание системы',
  styles: {
    default: { document: { run: { font: FONT, size: 21 } } },
    paragraphStyles: [
      { id: 'Heading1', name: 'Heading 1', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 34, bold: true, color: ACCENT }, paragraph: { spacing: { before: 360, after: 160 }, keepNext: true, keepLines: true, outlineLevel: 0 } },
      { id: 'Heading2', name: 'Heading 2', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 27, bold: true, color: '1C1917' }, paragraph: { spacing: { before: 280, after: 120 }, keepNext: true, keepLines: true, outlineLevel: 1 } },
      { id: 'Heading3', name: 'Heading 3', basedOn: 'Normal', next: 'Normal', quickFormat: true, run: { font: FONT, size: 23, bold: true, color: '44403C' }, paragraph: { spacing: { before: 220, after: 100 }, keepNext: true, keepLines: true, outlineLevel: 2 } },
    ],
  },
  numbering: {
    config: [
      { reference: 'bul', levels: [
        { level: 0, format: LevelFormat.BULLET, text: '•', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 500, hanging: 260 } } } },
        { level: 1, format: LevelFormat.BULLET, text: '–', alignment: AlignmentType.LEFT, style: { paragraph: { indent: { left: 900, hanging: 260 } } } },
      ] },
      ...numberings,
    ],
  },
  sections: sections.map((s) => ({
    properties: {
      page: {
        size: { width: 11906, height: 16838, orientation: s.landscape ? PageOrientation.LANDSCAPE : PageOrientation.PORTRAIT },
        margin: { top: 1134, bottom: 1134, left: 1134, right: 1134 },
      },
    },
    headers: { default: header },
    footers: { default: footer },
    children: s.children,
  })),
});

fs.writeFileSync(OUT, await Packer.toBuffer(doc));
console.log(`✓ ${path.relative(root, OUT)} — разделов: ${sections.length}, рисунков: ${figN}, заголовков: ${hCount}`);
