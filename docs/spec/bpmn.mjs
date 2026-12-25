// Мини-рендерер BPMN 2.0 в SVG: пул с дорожками, события, задачи, шлюзы, потоки управления и сообщений.
// Узел: { id, lane, col, type: start|end|task|xor|msg|timer, text }. Ребро: [from, to, label?, 'msg'?].
const COL = 178, LANE_H = 132, LEFT = 46, TOP = 34, TASK_W = 138, TASK_H = 62;

function esc(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
}

function wrap(text, max) {
  const words = text.split(' ');
  const lines = [];
  let line = '';
  for (const w of words) {
    if ((line + ' ' + w).trim().length > max && line) {
      lines.push(line);
      line = w;
    } else line = (line + ' ' + w).trim();
  }
  if (line) lines.push(line);
  return lines;
}

function textBlock(x, y, text, max, size = 12, weight = 400) {
  const lines = wrap(text, max);
  const start = y - ((lines.length - 1) * (size + 2)) / 2;
  return lines.map((l, i) => `<text x="${x}" y="${start + i * (size + 2)}" font-size="${size}" font-weight="${weight}" text-anchor="middle" dominant-baseline="middle">${esc(l)}</text>`).join('');
}

export function renderBpmn({ title, lanes, nodes, edges, cols }) {
  const width = LEFT + 40 + cols * COL + 20;
  const height = TOP + lanes.length * LANE_H + 10;
  const pos = Object.fromEntries(nodes.map((n) => [n.id, { ...n, x: LEFT + 40 + n.col * COL + COL / 2, y: TOP + n.lane * LANE_H + LANE_H / 2 }]));
  const box = (n) => {
    if (n.type === 'task') return { w: TASK_W / 2, h: TASK_H / 2 };
    if (n.type === 'xor') return { w: 22, h: 22 };
    return { w: 17, h: 17 };
  };
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" font-family="Arial, sans-serif" fill="#111">`;
  svg += `<defs><marker id="arr" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#334155"/></marker>
  <marker id="arrO" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="9" markerHeight="9" orient="auto"><path d="M0,0 L10,5 L0,10 z" fill="#fff" stroke="#64748b"/></marker>
  <marker id="circ" viewBox="0 0 10 10" refX="5" refY="5" markerWidth="7" markerHeight="7"><circle cx="5" cy="5" r="4" fill="#fff" stroke="#64748b"/></marker></defs>`;
  svg += `<rect width="100%" height="100%" fill="#fff"/>`;
  svg += `<text x="${LEFT}" y="20" font-size="15" font-weight="700">${esc(title)}</text>`;
  // пул и дорожки
  svg += `<rect x="${LEFT - 30}" y="${TOP}" width="${width - LEFT + 10}" height="${lanes.length * LANE_H}" fill="none" stroke="#334155" stroke-width="1.5"/>`;
  lanes.forEach((name, i) => {
    const y = TOP + i * LANE_H;
    svg += `<rect x="${LEFT - 30}" y="${y}" width="${width - LEFT + 10}" height="${LANE_H}" fill="${i % 2 ? '#f8fafc' : '#ffffff'}" stroke="#94a3b8"/>`;
    svg += `<rect x="${LEFT - 30}" y="${y}" width="40" height="${LANE_H}" fill="#fff7ed" stroke="#94a3b8"/>`;
    const lines = wrap(name, 16);
    svg += `<g transform="translate(${LEFT - 10},${y + LANE_H / 2}) rotate(-90)">${lines.map((l, k) => `<text x="0" y="${(k - (lines.length - 1) / 2) * 13}" font-size="11.5" font-weight="700" text-anchor="middle" dominant-baseline="middle">${esc(l)}</text>`).join('')}</g>`;
  });
  // рёбра
  for (const [from, to, label, kind, route] of edges) {
    const a = pos[from], b = pos[to];
    const ba = box(a), bb = box(b);
    let pts;
    if (a.col === b.col) {
      const dir = b.y > a.y ? 1 : -1;
      pts = [[a.x, a.y + dir * ba.h], [b.x, b.y - dir * bb.h]];
    } else if (a.lane === b.lane) {
      pts = [[a.x + ba.w, a.y], [b.x - bb.w, b.y]];
    } else if (b.col > a.col) {
      const xm = b.x - COL / 2 + 6;
      pts = [[a.x + ba.w, a.y], [xm, a.y], [xm, b.y], [b.x - bb.w, b.y]];
      if (a.type === 'xor' && route !== 'h') pts = [[a.x, a.y + (b.y > a.y ? 22 : -22)], [a.x, b.y], [b.x - bb.w, b.y]];
    } else {
      pts = [[a.x, a.y + (b.y > a.y ? ba.h : -ba.h)], [a.x, b.y + (b.y > a.y ? -bb.h - 14 : bb.h + 14)], [b.x, b.y + (b.y > a.y ? -bb.h - 14 : bb.h + 14)], [b.x, b.y + (b.y > a.y ? -bb.h : bb.h)]];
    }
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${p[0]},${p[1]}`).join(' ');
    const msg = kind === 'msg';
    svg += `<path d="${d}" fill="none" stroke="${msg ? '#64748b' : '#334155'}" stroke-width="1.4" ${msg ? 'stroke-dasharray="6 4" marker-start="url(#circ)" marker-end="url(#arrO)"' : 'marker-end="url(#arr)"'}/>`;
    if (label) {
      const [p0, p1] = pts;
      const vertical = p0[0] === p1[0];
      const lx = vertical ? p0[0] + 6 : p0[0] + 8;
      const ly = vertical ? (p0[1] + p1[1]) / 2 : p0[1] - 8;
      svg += `<text x="${lx}" y="${ly}" font-size="11" fill="#9a3412" font-style="italic">${esc(label)}</text>`;
    }
  }
  // узлы
  for (const n of Object.values(pos)) {
    if (n.type === 'task') {
      svg += `<rect x="${n.x - TASK_W / 2}" y="${n.y - TASK_H / 2}" width="${TASK_W}" height="${TASK_H}" rx="10" fill="#fff" stroke="#ea580c" stroke-width="1.6"/>`;
      svg += textBlock(n.x, n.y, n.text, 21, 11.5);
    } else if (n.type === 'xor') {
      svg += `<path d="M${n.x},${n.y - 22} L${n.x + 22},${n.y} L${n.x},${n.y + 22} L${n.x - 22},${n.y} z" fill="#fffbeb" stroke="#b45309" stroke-width="1.6"/>`;
      svg += `<path d="M${n.x - 8},${n.y - 8} L${n.x + 8},${n.y + 8} M${n.x + 8},${n.y - 8} L${n.x - 8},${n.y + 8}" stroke="#b45309" stroke-width="2.4"/>`;
      // подпись шлюза — слева сверху, чтобы её не пересекали линии
      // lp: left (по умолчанию) | right | above | below
      const gl = wrap(n.text, 20);
      const lp = n.lp ?? 'left';
      gl.forEach((l, k) => {
        const anchor = lp === 'left' ? 'end' : lp === 'right' ? 'start' : 'middle';
        const x = lp === 'left' ? n.x - 20 : lp === 'right' ? n.x + 20 : n.x;
        const y = lp === 'below' ? n.y + 40 + k * 13 : n.y - (lp === 'above' ? 30 : 28) - (gl.length - 1 - k) * 13;
        svg += `<text x="${x}" y="${y}" font-size="11" font-weight="600" text-anchor="${anchor}">${esc(l)}</text>`;
      });
    } else {
      const stroke = n.type === 'end' ? 4 : 1.8;
      const color = n.type === 'start' ? '#16a34a' : n.type === 'end' ? '#dc2626' : '#2563eb';
      svg += `<circle cx="${n.x}" cy="${n.y}" r="17" fill="#fff" stroke="${color}" stroke-width="${stroke}"/>`;
      if (n.type === 'msg' || n.type === 'timer') svg += `<circle cx="${n.x}" cy="${n.y}" r="13" fill="none" stroke="${color}" stroke-width="1.2"/>`;
      if (n.type === 'msg') svg += `<rect x="${n.x - 7}" y="${n.y - 5}" width="14" height="10" fill="none" stroke="${color}"/><path d="M${n.x - 7},${n.y - 5} L${n.x},${n.y + 1} L${n.x + 7},${n.y - 5}" fill="none" stroke="${color}"/>`;
      if (n.type === 'timer') svg += `<path d="M${n.x},${n.y} L${n.x},${n.y - 8} M${n.x},${n.y} L${n.x + 6},${n.y}" stroke="${color}" stroke-width="1.5"/>`;
      svg += textBlock(n.x, n.y + 36, n.text, 22, 11);
    }
  }
  return svg + '</svg>';
}

// UML-диаграмма вариантов использования: актёры слева, варианты в рамке системы, внешние системы справа.
export function renderUseCases({ title, actors, cases, systems, links }) {
  const W = 1500, rowH = 64, top = 70;
  const H = top + cases.length * rowH + 40;
  const cx = 720, ex = 300, ey = 25;
  const caseY = Object.fromEntries(cases.map((c, i) => [c.id, top + 20 + i * rowH + rowH / 2]));
  const place = (items, x) => Object.fromEntries(items.map((a) => [a.id, { x, y: a.y ? caseY[a.y] : top + 20 + a.row * rowH + rowH / 2 }]));
  const ap = place(actors, 120), sp = place(systems, 1330);
  let svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" font-family="Arial, sans-serif"><rect width="100%" height="100%" fill="#fff"/>`;
  svg += `<text x="40" y="34" font-size="20" font-weight="700">${esc(title)}</text>`;
  svg += `<rect x="${cx - ex - 50}" y="${top - 10}" width="${2 * ex + 100}" height="${cases.length * rowH + 40}" rx="14" fill="#fffaf5" stroke="#ea580c" stroke-width="2"/>`;
  svg += `<text x="${cx}" y="${top + 12}" font-size="15" font-weight="700" text-anchor="middle" fill="#9a3412">Система VideoNote Taker</text>`;
  for (const [from, to, dashed] of links) {
    const a = ap[from] ?? sp[from], b = caseY[to];
    const fromActor = Boolean(ap[from]);
    const x1 = fromActor ? a.x + 40 : a.x - 90, x2 = fromActor ? cx - ex : cx + ex;
    svg += `<line x1="${x1}" y1="${a.y}" x2="${x2}" y2="${b}" stroke="${dashed ? '#94a3b8' : '#475569'}" stroke-width="1.4" ${dashed ? 'stroke-dasharray="6 4"' : ''}/>`;
  }
  cases.forEach((c) => {
    const y = caseY[c.id];
    svg += `<ellipse cx="${cx}" cy="${y}" rx="${ex}" ry="${ey}" fill="${c.pro ? '#fef3c7' : '#fff'}" stroke="${c.pro ? '#b45309' : '#ea580c'}" stroke-width="1.6"/>`;
    svg += `<text x="${cx}" y="${y + 5}" font-size="15" text-anchor="middle">${esc(c.text)}</text>`;
  });
  for (const a of actors) {
    const { x, y } = ap[a.id];
    svg += `<g stroke="#334155" stroke-width="2" fill="none"><circle cx="${x}" cy="${y - 34}" r="10" fill="#fff7ed"/><line x1="${x}" y1="${y - 24}" x2="${x}" y2="${y + 4}"/><line x1="${x - 16}" y1="${y - 14}" x2="${x + 16}" y2="${y - 14}"/><line x1="${x}" y1="${y + 4}" x2="${x - 12}" y2="${y + 22}"/><line x1="${x}" y1="${y + 4}" x2="${x + 12}" y2="${y + 22}"/></g>`;
    wrap(a.text, 18).forEach((l, k) => (svg += `<text x="${x}" y="${y + 40 + k * 16}" font-size="14" font-weight="600" text-anchor="middle">${esc(l)}</text>`));
  }
  for (const s of systems) {
    const { x, y } = sp[s.id];
    svg += `<rect x="${x - 90}" y="${y - 24}" width="180" height="48" fill="#f1f5f9" stroke="#475569" stroke-width="1.4"/><text x="${x}" y="${y - 30}" font-size="11" text-anchor="middle" fill="#64748b">«система»</text>`;
    svg += textBlock(x, y, s.text, 22, 14);
  }
  return svg + '</svg>';
}
