/* Interactive figures of the perft post. Each <figure class="pviz" data-viz="name"> is filled by the function of that name. */
(() => {
'use strict';
const fmt = n => n.toLocaleString('en-US');
const sq = s => 'abcdefgh'[s & 7] + ((s >> 3) + 1);
const isW = c => c >= 'A' && c <= 'Z';
const btn = (label, on, data, cls = '') => `<button type="button" class="b ${cls} ${on ? 'on' : ''}" ${on === undefined ? '' : `aria-pressed="${!!on}"`} ${data}>${label}</button>`;
/* Colors are defined in perft-viz.css. */
const C1 = 'var(--c1)', C2 = 'var(--c2)', C3 = 'var(--c3)', C4 = 'var(--c4)', NODE = 'var(--node)', INK = 'var(--ink)', TEXT = 'var(--node-text)';

/* Pieces and boards */
const PATHS = {
  p: '<path d="M22.5 8a5.6 5.6 0 0 0-4.3 9.2c-3 1.7-4.6 5-3.9 8.3.4 1.9 1.3 3.1 2.5 4.2-3.7 1.6-6.3 4.7-6.3 8.800h24c0-4.1-2.600-7.200-6.300-8.800 1.200-1.100 2.100-2.300 2.500-4.200.7-3.300-.9-6.600-3.900-8.300A5.600 5.600 0 0 0 22.500 8z"/>',
  r: '<path d="M11 8h5v3.500h4V8h5v3.500h4V8h5v8.500l-3.500 3v11l3 3H36V39H9v-5.500h2.500l3-3v-11L11 16.500z"/><path d="M14.500 19.500h16M14.500 30.500h16" fill="none"/>',
  n: '<path d="M21 8l1.500 3.500C31 12.500 36 20 35 39H14c0-8 8-9.500 8-15.500-2.500 2-5.500 2-7.500 4.500l-3 1.500-3-3.500c2-4.500 4.500-7 5.500-11.500 1-3 3-3.500 4.500-4.500z"/><circle cx="18.500" cy="17" r="1"/>',
  b: '<path d="M22.500 6.500a2.800 2.800 0 0 0-1.800 4.900C15.500 15 13 19.500 14 24c.5 2.200 1.800 3.500 3 4.500l-1.500 5C13 34.500 10 34 9 36v3h27v-3c-1-2-4-1.500-6.500-2.500l-1.500-5c1.200-1 2.500-2.300 3-4.500 1-4.500-1.500-9-6.700-12.600a2.800 2.800 0 0 0-1.800-4.900z"/><path d="M22.500 16v8M18.500 20h8M17 28.500h11" fill="none"/>',
  q: '<path d="M9 25L6.500 13l7 8.500L15 10l5 10.500L22.500 8 25 20.500 30 10l1.500 11.500 7-8.500L36 25l-3 7 2 7H10l2-7z"/><path d="M12 32h21M9.500 26c8-2.500 18-2.500 26 0" fill="none"/>',
  k: '<path d="M21 5h3v3h3v3h-3v3.500c1.500 1 2.300 2.300 2.500 4C32 14.500 39 18 38 24c-.6 3.500-3.500 6-5 8l1 7H11l1-7c-1.500-2-4.400-4.500-5-8-1-6 6-9.500 11.500-5.500.2-1.700 1-3 2.500-4V11h-3V8h3z"/><path d="M12 32c7-2 14-2 21 0M22.500 19v11" fill="none"/>'
};
const START = [...'RNBQKBNRPPPPPPPP' + '.'.repeat(32) + 'pppppppprnbqkbnr'];
const NAMES = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
const board = (b, marked = [], play) => {
  let h = '';
  for (let r = 7; r >= 0; r--) for (let f = 0; f < 8; f++) {
    const s = r * 8 + f, c = b[s], cls = [(r + f) % 2 ? '' : 'd', isW(c) ? 'w' : '', marked.includes(s) ? 'z' : ''];
    const piece = c === '.' ? '' : `<svg viewBox="0 0 45 45" aria-hidden="true">${PATHS[c.toLowerCase()]}</svg>`;
    if (!play) { h += `<span class="${cls.join(' ')}">${piece}</span>`; continue; }
    if (play.sel === s) cls.push('s');
    if (play.to.includes(s)) cls.push('t', c === '.' ? '' : 'c');
    h += `<button type="button" class="${cls.join(' ')}" data-s="${s}" aria-label="${sq(s)}${c === '.' ? '' : ` ${isW(c) ? 'white' : 'black'} ${NAMES[c.toLowerCase()]}`}">${piece}</button>`;
  }
  return `<div class="bd">${h}</div>`;
};

/* Legal moves. A position has 64 pieces, castling rights (K1 Q2 k4 q8), an en passant square and the side to move. */
const STEPS = { n: [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]], b: [[1, 1], [1, -1], [-1, 1], [-1, -1]], r: [[1, 0], [-1, 0], [0, 1], [0, -1]] };
STEPS.q = STEPS.k = [...STEPS.b, ...STEPS.r];
const at = (s, df, dr) => { const f = (s & 7) + df, r = (s >> 3) + dr; return f < 0 || f > 7 || r < 0 || r > 7 ? -1 : r * 8 + f; };
const attacked = (b, s, byWhite) => {
  for (const d of [-1, 1]) { const t = at(s, d, byWhite ? -1 : 1); if (t >= 0 && b[t] === (byWhite ? 'P' : 'p')) return true; }
  for (const k of 'nbrqk') for (const [df, dr] of STEPS[k]) {
    let t = at(s, df, dr);
    if (k !== 'n' && k !== 'k') while (t >= 0 && b[t] === '.') t = at(t, df, dr);
    if (t >= 0 && b[t] === (byWhite ? k.toUpperCase() : k)) return true;
  }
  return false;
};
const make = (p, [f, t]) => {
  const b = [...p.b], c = b[f], k = c.toLowerCase();
  let ep = -1;
  if (k === 'p' && t === p.ep) b[t + (p.w ? -8 : 8)] = '.';
  if (k === 'p' && Math.abs(t - f) === 16) ep = (f + t) / 2;
  if (k === 'k' && Math.abs(t - f) === 2) { const [a, z] = t > f ? [f + 3, f + 1] : [f - 4, f - 1]; b[z] = b[a]; b[a] = '.'; }
  b[t] = k === 'p' && (t > 55 || t < 8) ? (p.w ? 'Q' : 'q') : c;
  b[f] = '.';
  let rights = p.c;
  for (const s of [f, t]) rights &= ~({ 4: 3, 0: 2, 7: 1, 60: 12, 56: 8, 63: 4 }[s] || 0);
  return { b, c: rights, ep, w: !p.w, last: [f, t] };
};
const legal = p => {
  const out = [], own = c => c !== '.' && isW(c) === p.w;
  for (let s = 0; s < 64; s++) {
    if (!own(p.b[s])) continue;
    const k = p.b[s].toLowerCase();
    if (k === 'p') {
      const d = p.w ? 1 : -1, one = at(s, 0, d);
      if (p.b[one] === '.') { out.push([s, one]); const two = at(s, 0, 2 * d); if ((s >> 3) === (p.w ? 1 : 6) && p.b[two] === '.') out.push([s, two]); }
      for (const f of [-1, 1]) { const t = at(s, f, d); if (t >= 0 && (t === p.ep || (p.b[t] !== '.' && !own(p.b[t])))) out.push([s, t]); }
      continue;
    }
    for (const [df, dr] of STEPS[k]) for (let t = at(s, df, dr); t >= 0 && !own(p.b[t]); t = at(t, df, dr)) { out.push([s, t]); if (k === 'n' || k === 'k' || p.b[t] !== '.') break; }
    const free = (...x) => x.every(i => p.b[i] === '.'), safe = (...x) => x.every(i => !attacked(p.b, i, !p.w));
    if (k === 'k' && (s === 4 || s === 60)) {
      if (p.c & (p.w ? 1 : 4) && free(s + 1, s + 2) && safe(s, s + 1)) out.push([s, s + 2]);
      if (p.c & (p.w ? 2 : 8) && free(s - 1, s - 2, s - 3) && safe(s, s - 1)) out.push([s, s - 2]);
    }
  }
  return out.filter(m => { const q = make(p, m); return !attacked(q.b, q.b.indexOf(p.w ? 'K' : 'k'), !p.w); });
};

/* The tiny game: White may play e4, d4 or Nf3, Black e5 or Nc6, each once. */
const WM = ['e4', 'd4', 'Nf3'], BM = ['e5', 'Nc6'], NODES = [];
{
  let col = 0;
  const add = (m, up) => {
    const n = { m, up, ply: up ? up.ply + 1 : 0, w: up ? [...up.w] : [], b: up ? [...up.b] : [], kids: [] };
    if (m) (n.ply % 2 ? n.w : n.b).push(m);
    n.key = n.ply + '|' + [...n.w].sort() + '|' + [...n.b].sort();
    NODES.push(n);
    if (n.ply < 4) {
      const [all, used] = n.ply % 2 ? [BM, n.b] : [WM, n.w];
      for (const x of all) if (!used.includes(x)) n.kids.push(add(x, n));
      n.x = (n.kids[0].x + n.kids.at(-1).x) / 2;
    } else n.x = col++;
    return n;
  };
  add('', null);
}
const W = 660, CW = W / 12, X = n => (n.x + .5) * CW, Y = p => 20 + p * 64;
const line = (x1, y1, x2, y2, extra) => `<path d="M${x1} ${y1}L${x2} ${y2}" stroke="currentColor" fill="none" ${extra}/>`;
const box = (x, y, w, h, fill, extra = '') => `<rect x="${x - w / 2}" y="${y - h / 2}" width="${w}" height="${h}" rx="7" fill="${fill}" ${extra}/>`;
const txt = (x, y, s, color, extra = '') => `<text x="${x}" y="${y}" fill="${color}" ${extra}>${s}</text>`;
const svg = (h, body, label) => `<div class="scroll"><svg class="t" viewBox="0 0 ${W} ${h}" role="img" aria-label="${label}">${body}</svg></div>`;
/* Calls step() until it returns false. */
const player = (ms, step, draw) => {
  let t = 0;
  const stop = () => { clearInterval(t); t = 0; };
  return { stop, get on() { return !!t; }, toggle() { if (t) stop(); else t = setInterval(() => { if (!step()) stop(); draw(); }, ms); draw(); } };
};

const VIZ = {
  /* Depth first against row by row */
  tree(el) {
    const order = NODES, counts = [1, 3, 6, 12, 12];
    const text = ['the start position', 'White plays e4, d4 or Nf3', 'Black plays e5 or Nc6', 'White plays one of the two moves left', 'Black plays the move left'];
    let rows = false, k = order.length;
    const size = () => rows ? 5 : order.length;
    const play = player(300, () => { k++; return k < size(); }, () => draw());
    const slow = player(1100, () => { k++; return k < size(); }, () => draw());
    const draw = () => {
      const p = rows ? slow : play;
      let a = '', b = '';
      order.forEach((n, i) => {
        const seen = rows ? n.ply < k : i < k, now = k < size() || p.on ? (rows ? n.ply === k - 1 : i === k - 1) : n.ply === 4;
        if (n.up) a += line(X(n.up), Y(n.ply - 1) + 14, X(n), Y(n.ply) - 14, `stroke-width="${seen ? 1.8 : 1}" opacity="${seen ? .8 : .2}"`);
        b += `<g opacity="${seen ? 1 : .3}">${box(X(n), Y(n.ply), n.ply ? CW - 5 : 58, 28, now ? C1 : NODE)}${txt(X(n), Y(n.ply) + 4.5, n.ply ? n.m : 'start', now ? INK : TEXT)}</g>`;
      });
      const done = k >= size() && !p.on;
      el.innerHTML = `<div class="row-b">${btn('One line at a time', !rows, 'data-r="0"')}${btn('One ply at a time', rows, 'data-r="1"')}</div>` +
        svg(292, a + b, 'All lines of the tiny game as a tree') +
        `<p class="cap" aria-live="polite">${done ? (rows ? 'The whole tree takes <b>5 steps</b>, one for each list. The last list has <b>12</b> entries, the same count as before.' : 'A recursive perft needs <b>34 visits</b>, one after the other. The last ply has <b>12</b> entries, so perft(4) of this tiny game is 12.')
          : rows ? `Step ${k} of 5: ${text[k - 1]}. <b>${counts[k - 1]}</b> ${k > 1 ? 'positions at once' : 'position'}.` : `Visit ${k} of 34. Lines finished: <b>${order.slice(0, k).filter(n => n.ply === 4).length}</b>.`}</p>
        <div class="row-b below">${btn(p.on ? 'Pause' : 'Play', undefined, 'data-p', 'go')}</div>`;
    };
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.r) { play.stop(); slow.stop(); rows = b.dataset.r === '1'; k = size(); draw(); return; }
      if (k >= size()) k = 1;
      (rows ? slow : play).toggle();
    };
    draw();
  },

  /* Four threads reserve space in one list */
  slots(el) {
    const colors = [C1, C2, C3, C4], count = [3, 1, 4, 2];
    el.innerHTML = `<div class="jobs">${count.map((c, i) => `<div style="background:${colors[i]}"><b>${c}</b>${c > 1 ? 'children' : 'child'}<br>Thread ${i + 1}</div>`).join('')}</div>
      <p>The new list, with 3 + 1 + 4 + 2 = 10 reserved places. The number shows which thread writes there:</p>
      <div class="slots">${count.flatMap((c, i) => Array(c).fill(`<i style="background:${colors[i]}">${i + 1}</i>`)).join('')}</div>`;
  },

  /* Equal positions merged */
  merge(el) {
    const groups = new Map(), rows = [[], [], [], [], []], edges = new Set();
    for (const n of NODES) {
      let g = groups.get(n.key);
      if (!g) { g = { n, c: 0 }; groups.set(n.key, g); rows[n.ply].push(g); }
      g.c++;
      if (n.up) edges.add(n.up.key + '>' + n.key);
    }
    rows.forEach((r, p) => {
      if (p > 2) {
        for (const g of r) { const up = [...edges].map(e => e.split('>')).filter(e => e[1] === g.n.key).map(e => groups.get(e[0]).x); g.o = up.reduce((a, b) => a + b) / up.length; }
        r.sort((a, b) => a.o - b.o);
      }
      r.forEach((g, i) => { g.x = (i + .5) * W / r.length; });
    });
    const y = p => 24 + p * 84;
    let a = '', b = '';
    for (const e of edges) { const [u, v] = e.split('>').map(k => groups.get(k)); a += line(u.x, y(u.n.ply) + 20, v.x, y(v.n.ply) - 20, 'stroke-width="1.4" opacity=".45"'); }
    for (const { n, c, x } of groups.values()) {
      const white = WM.filter(m => n.w.includes(m)).join(' '), black = BM.filter(m => n.b.includes(m)).join(' '), yy = y(n.ply);
      const ink = c > 1 ? INK : TEXT;
      b += box(x, yy, 104, 40, c > 1 ? C1 : NODE) + txt(x - (c > 1 ? 13 : 0), yy + (black ? -3 : 4.5), white || 'start', ink) + (black ? txt(x - (c > 1 ? 13 : 0), yy + 13, black, ink, 'style="font-weight:400"') : '');
      if (c > 1) b += txt(x + 35, yy + 6, `×${c}`, INK, 'style="font-size:17px;font-weight:700"');
    }
    el.innerHTML = svg(384, a + b, 'The tiny game with equal positions merged and their path counts') +
      '<p>Each box lists the moves played so far, White’s on top and Black’s below. Blue positions were reached by more than one path, and the number is their path count. The last ply has only <b>3</b> different positions left, but 4 + 4 + 4 still gives <b>12</b>.</p>';
  },

  /* N + P(from) - P(to) on Kiwipete */
  bulk(el) {
    const kiwi = [...'R...K..RPPPBBPPP..N..Q.p.p..P......PN...bn..pnp.p.ppqpb.r...k..r'];
    const list = [
      ['Nb5', 18, 33, -1, 3, 39, 'The knight leaves c3, so Black can no longer capture it there. On b5 it takes four moves from the bishop on a6 but can be captured itself, a net loss of three.'],
      ['Nd1', 18, 3, -1, 0, 42, 'Black loses the capture on c3, and nothing else changes.'],
      ['Qf5', 21, 37, 0, -2, 45, 'Two black pawns can capture a queen on f5, which gives Black two more replies.'],
      ['Qxh3', 21, 23, 0, 0, 43, 'A capture. Black loses the reply hxg2 with the captured pawn, but the rook on h8 can now take the queen.'],
      ['a3', 8, 16, 0, -1, 44, 'The pawn on a3 can be captured, so Black gains a reply.'],
      ['Bh6', 11, 47, 0, 2, 41, 'The bishop on h6 takes away more replies than it offers.'],
      ['Bc4', 12, 26, 1, 2, 41, 'Irregular. The bishop stays on the line of the black bishop on a6. So leaving e2 does not open the way to f1, and the formula is wrong.'],
      ['a4', 8, 24, 0, 0, 44, 'Irregular. After the double step, Black can capture en passant.']];
    const sign = n => (n < 0 ? '− ' : '+ ') + Math.abs(n);
    let i = 0;
    const draw = () => {
      const [, f, t, pf, pt, real, why] = list[i], v = 43 + pf - pt;
      el.innerHTML = `<div class="row-b">${list.map((m, j) => btn(m[0], j === i, `data-i="${j}"`)).join('')}</div><div class="two">${board(kiwi, [f, t])}
        <div aria-live="polite"><div class="eq">43 ${sign(pf)} ${sign(-pt)} = ${v}</div><p class="muted">43 replies if White passed, ${sign(pf)} for leaving ${sq(f)}, ${sign(-pt)} for entering ${sq(t)}.</p>
        <p>${v === real ? `<span class="good">Correct:</span> playing the move also gives ${real}.` : `<span class="bad">Wrong:</span> playing the move gives ${real}, so the engine has to play it.`}</p><p>${why}</p></div></div>`;
    };
    el.onclick = e => { const b = e.target.closest('[data-i]'); if (b) { i = +b.dataset.i; draw(); el.querySelector(`[data-i="${i}"]`).focus(); } };
    draw();
  },

  /* Grouping by the waiting side against grouping by hash */
  waiting(el) {
    const place = (...moves) => { const b = [...START]; for (const [f, t] of moves) { b[t] = b[f]; b[f] = '.'; } return b; };
    const w1 = [[12, 28], [6, 21]], w2 = [[11, 27], [10, 26]], e5 = [52, 36], nc6 = [57, 42], nf6 = [62, 45], e6 = [52, 44];
    const all = { A: [w1, e5, nc6, 'Black has played e5', 'Nc6'], B: [w1, nc6, e5, 'Black has played Nc6', 'e5'], C: [w2, nf6, e6, 'Black has played Nf6', 'e6'], D: [w2, e6, nf6, 'Black has played e6', 'Nf6'] };
    let hash = false;
    const draw = () => {
      const group = ([a, b], i) => {
        const start = k => `<div>${board(place(...all[k][0], all[k][1]), all[k][0].map(m => m[1]))}${all[k][3]}</div>`;
        const end = k => `<div>${board(place(...all[k][0], all[k][1], all[k][2]), [all[k][1][1], all[k][2][1]])}${hash ? '<span class="bad">Its copy is in the other group, so it is searched twice.</span>' : '<span class="good">Both become this position. It is searched once.</span>'}</div>`;
        return `<div class="grp"><b>Group ${i + 1}: ${hash ? 'chosen by hash' : i ? 'White has pawns on c4 and d4' : 'White has e4 and Nf3'}</b><div class="pair">${start(a)}${start(b)}</div><p class="ar">↓ Black plays ${all[a][4]} on the left, ${all[b][4]} on the right</p><div class="pair">${end(a)}${hash ? end(b) : ''}</div></div>`;
      };
      el.innerHTML = `<div class="row-b">${btn('Group by the waiting side', !hash, 'data-h="0"')}${btn('Group by hash', hash, 'data-h="1"')}</div><div class="two">${(hash ? ['AC', 'BD'] : ['AB', 'CD']).map(group).join('')}</div>
        <p class="ver" aria-live="polite">${hash ? '4 positions to search. Half of that work is repeated.' : '2 positions to search. No work is repeated.'}</p>`;
    };
    el.onclick = e => { const b = e.target.closest('[data-h]'); if (b) { hash = b.dataset.h === '1'; draw(); el.querySelector(`[data-h="${+hash}"]`).focus(); } };
    draw();
  },

  /* One run, runs per first move, runs per part */
  runs(el) {
    const PARTS = [['e4', 'Nf3'], ['e4', 'd4'], ['d4', 'Nf3']], colors = [C1, C2, C3];
    const partOf = n => PARTS.findIndex(p => n.w.every(m => p.includes(m)));
    const events = (mode, job) => {
      const out = [], seen = new Set();
      const go = n => {
        if (mode === 1 && n.ply === 1 && n.m !== WM[job]) return;
        if (mode === 2 && n.ply && n.ply < 4 && !n.w.every(m => PARTS[job].includes(m))) { out.push([n, 'zero']); return; }
        if (n.ply > 1 && seen.has(n.key)) { out.push([n, 'hit']); return; }
        seen.add(n.key); out.push([n, n.ply === 4 ? 'deep' : 'on']); n.kids.forEach(go);
      };
      go(NODES[0]); return out;
    };
    const deep = (m, j) => events(m, j).filter(e => e[1] === 'deep').length;
    const modes = [['One run', 1, 'must hold 6 positions of ply 3'], ['One run per first move', 3, 'holds 4 at a time'], ['One run per part', 3, 'holds 2 at a time']];
    const sums = modes.map(([, k], i) => Array.from({ length: k }, (_, j) => deep(i, j)).reduce((a, b) => a + b));
    let mode = 2, job = 0, ev = events(2, 0), k = ev.length;
    const play = player(600, () => { k++; return k < ev.length; }, () => draw());
    const draw = () => {
      const seen = new Map(ev.slice(0, k)), last = k < ev.length ? ev[k - 1] : null;
      let a = '', b = '';
      for (const n of NODES) {
        const q = seen.get(n), x = X(n), y = Y(n.ply), zero = q === 'zero';
        if (n.up) a += line(X(n.up), Y(n.ply - 1) + 14, x, y - 14, `stroke-width="${q && !zero ? 1.8 : 1}" opacity="${q ? .75 : .15}" ${zero ? 'stroke-dasharray="4 4"' : ''}`);
        const fill = zero ? 'none' : n.ply === 3 ? colors[partOf(n)] : NODE;
        b += `<g opacity="${q ? 1 : .22}">${box(x, y, n.ply ? CW - 5 : 58, 28, fill, zero ? 'stroke="currentColor" stroke-dasharray="4 3"' : last && last[0] === n ? 'stroke="currentColor" stroke-width="3"' : '')}<text x="${x}" y="${y + 4.5}" fill="${zero ? 'currentColor' : n.ply === 3 ? INK : TEXT}">${n.ply ? n.m : 'start'}</text>`;
        if (zero || q === 'hit') b += `<text x="${x}" y="${y + 29}" fill="currentColor">${zero ? '→ 0' : 'seen'}</text>`;
        if (q === 'deep') b += `<path d="M${x} ${y + 19}L${x + 23} ${y + 60}H${x - 23}Z" fill="${C1}"/>`;
        b += '</g>';
      }
      const names = { on: 'visit this position and go on', zero: 'this position cannot be in the part, so drop it', hit: 'this position was already searched in this run', deep: 'a new position, so search everything below it (the triangle)' };
      const missing = WM.find(m => !PARTS[job].includes(m));
      const final = ['One table catches every repeat, so only <b>3</b> big searches remain. But it has to hold all 6 different positions of ply 3 at once, which is what no longer fits in deep searches.',
        `This run needs <b>2</b> big searches. The other two runs reach the same positions again, so all three together need <b>6</b>.`,
        `This run drops every position where White has played ${missing}. It holds only 2 positions of ply 3 and needs <b>1</b> big search. All three runs together need <b>3</b>, as few as one run with a big table.`];
      el.innerHTML = `<div class="modes">${modes.map(([t, , h], i) => `<button type="button" class="${i === mode ? 'on' : ''}" aria-pressed="${i === mode}" data-m="${i}"><b>${sums[i]}</b>big searches<br><strong>${t}</strong><br>${h}</button>`).join('')}</div>
        <div class="row-b">${mode ? [0, 1, 2].map(j => btn(mode === 1 ? `Run for 1.${WM[j]}` : `Part ${PARTS[j].join(' + ')}`, j === job, `data-j="${j}"`)).join('') : ''}</div>` +
        svg(342, a + b, 'The tiny game as a tree, showing which positions the selected run visits') +
        `<p class="cap" aria-live="polite">${last ? `Step ${k} of ${ev.length}: ${names[last[1]]}.` : final[mode] + (mode ? ` Faded boxes are not searched in this run${mode === 2 ? ', and → 0 marks where it drops a position' : ''}.` : '')}</p><div class="row-b below">${btn(play.on ? 'Pause' : 'Play this run', undefined, 'data-p', 'go')}${btn('One step', undefined, 'data-s')}</div>`;
    };
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const d = b.dataset;
      if (d.p !== undefined) { if (k >= ev.length) k = 1; play.toggle(); return; }
      play.stop();
      if (d.s !== undefined) k = k >= ev.length ? 1 : k + 1;
      else { if (d.m) { mode = +d.m; job = 0; } else job = +d.j; ev = events(mode, job); k = ev.length; }
      draw();
    };
    draw();
  },

  /* All 20,283 parts of depth 15 */
  map(el) {
    const RATIO = 1.2, plan = window.PERFT_PLAN, leaves = [];
    if (!plan) { el.textContent = 'The map could not be loaded.'; return; }
    let pos = 0;
    const read = (up, yes, depth) => {
      const c = plan[pos++], n = { up, yes, depth, n: 1 };
      if (c === '.') { leaves.push(n); return n; }
      n.bit = c < 'a' ? c.charCodeAt(0) - 65 : c.charCodeAt(0) - 71;
      n.y = read(n, true, depth + 1); n.o = read(n, false, depth + 1); n.n = n.y.n + n.o.n;
      return n;
    };
    const root = read(null, false, 0);
    const layout = (n, x, y, w, h) => {
      n.r = [x, y, w, h]; if (!n.y) return;
      const s = n.y.n / n.n;
      if (w > h) { layout(n.y, x, y, w * s, h); layout(n.o, x + w * s, y, w * (1 - s), h); }
      else { layout(n.y, x, y, w, h * s); layout(n.o, x, y + h * s, w, h * (1 - s)); }
    };
    layout(root, 0, 0, RATIO, 1);
    /* The engine sorts its parts by this hash, so the numbers are the same. */
    const M = (1n << 64n) - 1n, mix = h => { h = ((h ^ (h >> 30n)) * 0xbf58476d1ce4e5b9n) & M; h = ((h ^ (h >> 27n)) * 0x94d049bb133111ebn) & M; return h ^ (h >> 31n); };
    leaves.map(l => { let m = 0n, v = 0n; for (let n = l; n.up; n = n.up) { const b = 1n << BigInt(n.up.bit); m |= b; if (n.yes) v |= b; } return [mix(mix(m) ^ v), l]; })
      .sort((a, b) => a[0] < b[0] ? -1 : 1).forEach((x, i) => { x[1].id = i; });
    const has = (b, bit) => bit < 24 ? isW(b[bit]) && b[bit] !== 'P' : b[bit - 16] === 'P';
    const find = b => { let n = root; while (n.y) n = has(b, n.bit) ? n.y : n.o; return n; };
    const path = n => { const p = []; for (; n.up; n = n.up) p.unshift(n); return p; };
    const ask = bit => bit < 24 ? `Piece on ${sq(bit)}?` : `Pawn on ${sq(bit - 16)}?`;
    const uci = s => s.split(' ').map(m => [0, 2].map(i => (m.charCodeAt(i + 1) - 49) * 8 + m.charCodeAt(i) - 97));
    const lines = { 'Italian Game': 'e2e4 e7e5 g1f3 b8c6 f1c4 f8c5 e1g1 g8f6 d2d3 d7d6 c2c3', 'Queen’s Gambit': 'd2d4 d7d5 c2c4 e7e6 b1c3 g8f6 c1g5 f8e7 e2e3 e8g8 g1f3', 'London System': 'd2d4 d7d5 c1f4 g8f6 e2e3 e7e6 g1f3 c7c5 c2c3 b8c6 b1d2' };
    let game, from = -1, tapped = null, base = null;
    const start = s => { game = [{ b: START, c: 15, ep: -1, w: true }]; for (const m of s ? uci(s) : []) game.push(make(game.at(-1), m)); from = -1; tapped = null; };
    el.innerHTML = `<div class="row-b" data-lines>${Object.keys(lines).map(k => btn(k, undefined, `data-l="${k}"`)).join('')}</div>
      <div class="two"><div><div data-board></div><div class="row-b below">${btn('Undo', undefined, 'data-a="undo"')}${btn('Random move', undefined, 'data-a="random"')}${btn('New game', undefined, 'data-a="new"')}</div><p data-status aria-live="polite"></p></div>
      <div><canvas role="img" aria-label="Map of all 20,283 parts with the part of the current position marked"></canvas><p data-part class="ver" aria-live="polite"></p><p class="muted">Every small tile is one of the 20,283 parts, and the ring marks the one your position belongs to. Each question cuts the remaining area in two, and the frames show the side that is left. The labels name the sides ruled out by the first three questions, which are dimmed. Brighter tiles need fewer questions. Tap a tile to see its questions.</p></div></div><ol class="qs"></ol>`;
    const $ = s => el.querySelector(s), cv = $('canvas');
    const FRAME = '#f2b872', GAP = '#070b12';
    const ramp = [[214, 233, 255], [124, 183, 255], [58, 116, 190], [30, 62, 108], [16, 30, 54]];
    const color = d => { const t = Math.max(0, Math.min(1, (d - 9) / 18)) * 4, i = Math.min(3, Math.floor(t)); return `rgb(${ramp[i].map((v, j) => Math.round(v + (ramp[i + 1][j] - v) * (t - i)))})`; };
    const paint = () => {
      const d = Math.min(2, window.devicePixelRatio || 1), w = Math.round(cv.clientWidth * d), k = w / RATIO;
      if (!w) return;
      if (!base || base.width !== w) {
        base = document.createElement('canvas'); base.width = w; base.height = Math.round(k);
        const c = base.getContext('2d'); c.fillStyle = GAP; c.fillRect(0, 0, w, k);
        for (const l of leaves) { const [x, y, a, b] = l.r, g = Math.min(1, a * k * .16); c.fillStyle = color(l.depth); c.fillRect(x * k, y * k, a * k - g, b * k - g); }
      }
      cv.width = w; cv.height = base.height;
      const c = cv.getContext('2d'), n = tapped || find(game.at(-1).b), p = path(n);
      c.drawImage(base, 0, 0);
      const z = p[Math.min(2, p.length - 1)].r;
      c.fillStyle = 'rgba(5,8,14,.55)'; c.beginPath(); c.rect(0, 0, w, k); c.rect(...z.map(v => v * k)); c.fill('evenodd');
      c.strokeStyle = FRAME;
      p.forEach((q, i) => { if (q.r[2] * k < 5 * d && i < p.length - 1) return; c.lineWidth = Math.max(1, 3.2 - i * .22) * d; c.strokeRect(...q.r.map(v => v * k)); });
      /* Name the sides that the first three questions rule out, where the text fits. */
      c.font = `600 ${12 * d}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
      for (const q of p.slice(0, 3)) {
        const [x, y, a, b] = (q.yes ? q.up.o : q.up.y).r.map(v => v * k), t = `${ask(q.up.bit).replace('?', ':')} ${q.yes ? 'no' : 'yes'}`;
        const tw = c.measureText(t).width + 12 * d, th = 18 * d, turn = tw > a - 4 * d;
        if (turn ? tw > b - 4 * d || th > a - 4 * d : th > b - 4 * d) continue;
        c.save(); c.translate(x + a / 2, y + b / 2); if (turn) c.rotate(-Math.PI / 2);
        c.fillStyle = GAP; c.fillRect(-tw / 2, -th / 2, tw, th);
        c.fillStyle = FRAME; c.fillText(t, 0, d); c.restore();
      }
      const [x, y, a, b] = n.r;
      c.fillStyle = FRAME; c.fillRect(x * k, y * k, Math.max(a * k, 3 * d), Math.max(b * k, 3 * d));
      for (const [s, lw] of [[GAP, 6], [FRAME, 3]]) { c.beginPath(); c.arc((x + a / 2) * k, (y + b / 2) * k, 13 * d, 0, 7); c.strokeStyle = s; c.lineWidth = lw * d; c.stroke(); }
    };
    const draw = () => {
      const p = game.at(-1), ply = game.length - 1, moves = legal(p), done = ply >= 11, n = tapped || find(p.b), q = path(n);
      $('[data-board]').innerHTML = board(p.b, p.last, { sel: from, to: done ? [] : moves.filter(m => m[0] === from).map(m => m[1]) });
      $('[data-status]').innerHTML = done ? '<b>Ply 11.</b> Four plies are left, so the part is now final.' : !moves.length ? '<b>The game is over</b>, so it adds nothing to the count.' : `<b>Ply ${ply}, ${p.w ? 'White' : 'Black'} to move.</b> ${from < 0 ? 'Press a piece, then a square.' : ''} The part is final at ply 11.`;
      $('[data-part]').textContent = `${tapped ? 'Tapped: part' : 'Part'} ${fmt(n.id)}, ${q.length} questions`;
      $('[data-a=undo]').disabled = !ply; $('[data-a=random]').disabled = done || !moves.length;
      $('.qs').innerHTML = q.map(x => `<li><span>${ask(x.up.bit)}</span><b class="${x.yes ? 'y' : ''}">${x.yes ? 'yes' : 'no'}</b><em>${x.n === 1 ? 'found' : fmt(x.n) + ' left'}</em></li>`).join('');
      paint();
    };
    el.onclick = e => {
      const b = e.target.closest('button'); if (!b) return;
      const p = game.at(-1);
      if (b.dataset.l) start(lines[b.dataset.l]);
      else if (b.dataset.a) {
        tapped = null; from = -1;
        if (b.dataset.a === 'new') start();
        else if (b.dataset.a === 'undo') game.pop();
        else { const l = legal(p); game.push(make(p, l[Math.floor(Math.random() * l.length)])); }
      } else {
        if (game.length > 11) return;
        const s = +b.dataset.s, m = legal(p).find(x => x[0] === from && x[1] === s);
        tapped = null;
        if (m) { game.push(make(p, m)); from = -1; } else from = p.b[s] !== '.' && isW(p.b[s]) === p.w && s !== from ? s : -1;
        draw(); $(`[data-s="${s}"]`).focus({ preventScroll: true }); return;
      }
      draw();
    };
    cv.onclick = e => {
      const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * RATIO, y = (e.clientY - r.top) / r.height;
      let n = root; while (n.y) { const [a, b, w, h] = n.y.r; n = x < a + w && y < b + h ? n.y : n.o; }
      tapped = n; draw();
    };
    start(lines['Italian Game']); draw();
    new ResizeObserver(paint).observe(cv);
  }
};

const init = () => document.querySelectorAll('.pviz[data-viz]').forEach(el => VIZ[el.dataset.viz](el));
if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
