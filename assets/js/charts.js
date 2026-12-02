// Small dependency-free SVG chart: temperature lines and bands on top, precipitation bars below,
// one slot per hour or per day, with a hover / touch tooltip. Redrawn on resize by the caller.

const NS = 'http://www.w3.org/2000/svg';

function niceStep(range) {
  if (range <= 8) return 1;
  if (range <= 16) return 2;
  if (range <= 40) return 5;
  return 10;
}

function pathFrom(points) {
  // points: [x, y|null]; a null breaks the line
  let d = '', pen = false;
  for (const [x, y] of points) {
    if (y == null) { pen = false; continue; }
    d += `${pen ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`;
    pen = true;
  }
  return d;
}

/**
 * @param {HTMLElement} el
 * @param {object} o
 *   n            number of slots
 *   xLabels      [{ i, text }] labels under slot i
 *   separators   [i] vertical lines at the left edge of slot i
 *   shades       [{ from, to }] shaded slot ranges (night)
 *   bands        [{ lo: [], hi: [], cls }]
 *   lines        [{ values: [], cls, labels: 'above' | 'below' }]
 *   bars         { values: [], cls, floor } precipitation (mm), scale max >= floor
 *   probs        [] 0–100, drawn as a thin strip above the bars
 *   points       [{ values: [], cls }] dots, e.g. measurements
 *   nowIndex     slot of the current hour, or null
 *   tooltip      (i) => HTML string (only trusted, generated content)
 */
export function renderChart(el, o) {
  const W = Math.max(300, el.clientWidth);
  const compact = W < 560;
  const H = o.height ?? (compact ? 230 : 270);
  const padL = 30, padR = 8, top = 18;
  const barH = 46, labelH = 22, probH = o.probs ? 8 : 0;
  const tempH = H - top - barH - labelH - probH - 14;
  const barTop = top + tempH + 10 + probH;
  const slot = (W - padL - padR) / o.n;
  const x = (i) => padL + (i + 0.5) * slot;

  // temperature scale
  const all = [];
  (o.lines || []).forEach((l) => l.values.forEach((v) => v != null && all.push(v)));
  (o.bands || []).forEach((b) => [...b.lo, ...b.hi].forEach((v) => v != null && all.push(v)));
  (o.points || []).forEach((p) => p.values.forEach((v) => v != null && all.push(v)));
  let tMin = all.length ? Math.min(...all) : 0, tMax = all.length ? Math.max(...all) : 10;
  const step = niceStep(tMax - tMin + 2);
  tMin = Math.floor((tMin - 0.5) / step) * step;
  tMax = Math.ceil((tMax + 0.5) / step) * step;
  if (tMax - tMin < 4 * step) tMax = tMin + 4 * step;
  const y = (v) => (v == null ? null : top + ((tMax - v) / (tMax - tMin)) * tempH);

  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
  svg.setAttribute('width', W);
  svg.setAttribute('height', H);
  svg.setAttribute('class', 'chart-svg');
  let s = '';

  // night shading
  for (const sh of o.shades || []) {
    s += `<rect class="c-shade" x="${padL + sh.from * slot}" y="${top}" width="${(sh.to - sh.from) * slot}" height="${barTop + barH - top}"/>`;
  }

  // grid + y labels
  for (let v = tMin; v <= tMax + 1e-9; v += step) {
    const yy = y(v);
    s += `<line class="${v === 0 ? 'c-zero' : 'c-grid'}" x1="${padL}" x2="${W - padR}" y1="${yy}" y2="${yy}"/>`;
    s += `<text class="c-ylabel" x="${padL - 5}" y="${yy + 4}" text-anchor="end">${v}°</text>`;
  }
  for (const i of o.separators || []) {
    const xx = padL + i * slot;
    s += `<line class="c-sep" x1="${xx}" x2="${xx}" y1="${top}" y2="${barTop + barH}"/>`;
  }

  // probability strip
  if (o.probs) {
    o.probs.forEach((p, i) => {
      if (p == null || p < 20) return;
      s += `<rect class="c-prob" x="${padL + i * slot}" y="${barTop - probH - 2}" width="${slot + 0.3}" height="${probH}" style="opacity:${(p / 100).toFixed(2)}"/>`;
    });
  }

  // precipitation bars
  if (o.bars) {
    const vals = o.bars.values;
    const maxV = Math.max(o.bars.floor ?? 5, ...vals.filter((v) => v != null));
    const bw = Math.max(1, slot * 0.72);
    s += `<line class="c-base" x1="${padL}" x2="${W - padR}" y1="${barTop + barH}" y2="${barTop + barH}"/>`;
    vals.forEach((v, i) => {
      if (!v || v < 0.05) return;
      const h = Math.max(1.5, (v / maxV) * barH);
      s += `<rect class="${o.bars.cls || 'c-bar'}" x="${x(i) - bw / 2}" y="${barTop + barH - h}" width="${bw}" height="${h}" rx="${Math.min(2, bw / 4)}"/>`;
      if (o.bars.labels && slot >= 26 && v >= 0.5) {
        s += `<text class="c-barlabel" x="${x(i)}" y="${barTop + barH - h - 3}" text-anchor="middle">${Math.round(v)}</text>`;
      }
    });
    s += `<text class="c-ylabel" x="${padL - 5}" y="${barTop + 8}" text-anchor="end">mm</text>`;
  }

  // bands
  for (const b of o.bands || []) {
    const upper = b.hi.map((v, i) => [x(i), y(v)]).filter((p) => p[1] != null);
    const lower = b.lo.map((v, i) => [x(i), y(v)]).filter((p) => p[1] != null).reverse();
    if (upper.length > 1 && lower.length > 1) {
      s += `<path class="${b.cls}" d="${pathFrom(upper)}${pathFrom(lower).replace('M', 'L')}Z"/>`;
    }
  }

  // lines
  for (const l of o.lines || []) {
    const style = l.color ? ` style="stroke:${l.color}"` : '';
    s += `<path class="${l.cls}"${style} d="${pathFrom(l.values.map((v, i) => [x(i), y(v)]))}"/>`;
    if (l.labels) {
      l.values.forEach((v, i) => {
        if (v == null) return;
        s += `<circle class="${l.cls} c-dot" cx="${x(i)}" cy="${y(v)}" r="3"/>`;
        if (slot >= 22) {
          const dy = l.labels === 'above' ? -8 : 15;
          s += `<text class="c-vlabel ${l.cls}-t" x="${x(i)}" y="${y(v) + dy}" text-anchor="middle">${Math.round(v) || 0}°</text>`;
        }
      });
    }
  }

  // measured points (e.g. station observations)
  for (const pt of o.points || []) {
    pt.values.forEach((v, i) => {
      if (v != null) s += `<circle class="${pt.cls}" cx="${x(i)}" cy="${y(v)}" r="${pt.r ?? 3}"/>`;
    });
  }

  // now marker
  if (o.nowIndex != null && o.nowIndex >= 0 && o.nowIndex < o.n) {
    const xx = x(o.nowIndex);
    s += `<line class="c-now" x1="${xx}" x2="${xx}" y1="${top - 6}" y2="${barTop + barH}"/>`;
    s += `<text class="c-nowlabel" x="${xx}" y="${top - 8}" text-anchor="middle">maint.</text>`;
  }

  // x labels
  for (const lb of o.xLabels || []) {
    s += `<text class="c-xlabel" x="${x(lb.i)}" y="${barTop + barH + 16}" text-anchor="middle">${lb.text}</text>`;
  }

  s += `<line class="c-guide" x1="0" x2="0" y1="${top}" y2="${barTop + barH}" visibility="hidden"/>`;
  s += `<rect class="c-hit" x="${padL}" y="0" width="${W - padL - padR}" height="${H}"/>`;
  svg.innerHTML = s;

  el.replaceChildren(svg);
  if (!o.tooltip) return;

  const tip = document.createElement('div');
  tip.className = 'chart-tip';
  tip.hidden = true;
  el.append(tip);
  const guide = svg.querySelector('.c-guide');
  const hit = svg.querySelector('.c-hit');

  const show = (ev) => {
    const r = svg.getBoundingClientRect();
    const px = ((ev.clientX - r.left) / r.width) * W;
    const i = Math.min(o.n - 1, Math.max(0, Math.floor((px - padL) / slot)));
    const html = o.tooltip(i);
    if (!html) { tip.hidden = true; return; }
    guide.setAttribute('x1', x(i));
    guide.setAttribute('x2', x(i));
    guide.setAttribute('visibility', 'visible');
    tip.innerHTML = html;
    tip.hidden = false;
    const tw = tip.offsetWidth;
    const left = (x(i) / W) * r.width;
    tip.style.left = `${Math.min(Math.max(4, left - tw / 2), r.width - tw - 4)}px`;
  };
  const hide = () => { tip.hidden = true; guide.setAttribute('visibility', 'hidden'); };
  hit.addEventListener('pointermove', show);
  hit.addEventListener('pointerdown', show);
  hit.addEventListener('pointerleave', hide);
}
