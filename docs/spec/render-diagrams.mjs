// Рисует диаграммы документа в PNG: docs/spec/diagrams/*.mmd (Mermaid) и BPMN из bpmn-processes.mjs.
// Запуск из корня: npm i --no-save mermaid@11 && node docs/spec/render-diagrams.mjs
// (или MERMAID_JS=/путь/к/mermaid.min.js, CHROME_PATH=/путь/к/chrome)
import { createRequire } from 'node:module';
import { readdirSync, readFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { renderBpmn, renderUseCases } from './bpmn.mjs';
import { PROCESSES, USE_CASES } from './bpmn-processes.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const out = join(here, '..', 'diagrams');
mkdirSync(out, { recursive: true });
const require = createRequire(import.meta.url);
const mermaidJs = process.env.MERMAID_JS ?? require.resolve('mermaid/dist/mermaid.min.js');
const { chromium } = await import(process.env.PLAYWRIGHT_CORE ?? 'playwright-core');

const browser = await chromium.launch({ ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {}) });
const page = await browser.newPage({ deviceScaleFactor: 2, viewport: { width: 1800, height: 1200 } });
await page.setContent('<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#fff;font-family:Arial,sans-serif} #c{display:inline-block;padding:16px;background:#fff}</style></head><body><div id="c"></div></body></html>');
await page.addScriptTag({ path: mermaidJs });
await page.evaluate(() =>
  window.mermaid.initialize({
    startOnLoad: false,
    theme: 'base',
    fontFamily: 'Arial, sans-serif',
    themeVariables: { primaryColor: '#fff7ed', primaryBorderColor: '#ea580c', primaryTextColor: '#111827', lineColor: '#475569', secondaryColor: '#f1f5f9', tertiaryColor: '#ffffff', actorBkg: '#fff7ed', actorBorder: '#ea580c', noteBkgColor: '#fef9c3', fontSize: '15px' },
    sequence: { mirrorActors: false, wrap: true, width: 170, messageFontSize: 15, actorFontSize: 15, noteFontSize: 14, useMaxWidth: false },
    flowchart: { htmlLabels: true, curve: 'basis', useMaxWidth: false },
    state: { useMaxWidth: false },
    er: { useMaxWidth: false },
  }),
);

for (const file of readdirSync(join(here, 'diagrams')).filter((f) => f.endsWith('.mmd')).sort()) {
  const code = readFileSync(join(here, 'diagrams', file), 'utf8');
  await page.evaluate(async ({ code, id }) => {
    const { svg } = await window.mermaid.render(id, code);
    document.getElementById('c').innerHTML = svg;
  }, { code, id: `d${file.replace(/\W/g, '')}` });
  await page.locator('#c').screenshot({ path: join(out, file.replace('.mmd', '.png')) });
  console.log('✓', file);
}
for (const [name, proc] of Object.entries(PROCESSES)) {
  await page.evaluate((svg) => (document.getElementById('c').innerHTML = svg), renderBpmn(proc));
  await page.locator('#c').screenshot({ path: join(out, `${name}.png`) });
  console.log('✓', name);
}
await page.evaluate((svg) => (document.getElementById('c').innerHTML = svg), renderUseCases(USE_CASES));
await page.locator('#c').screenshot({ path: join(out, '02-usecases.png') });
console.log('✓ 02-usecases');
await browser.close();
