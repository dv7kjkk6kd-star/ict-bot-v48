/* ICT bot v48 – společný skript pro všechny stránky; moduly, jejichž prvek na stránce není, tiše skončí */
const RM = matchMedia('(prefers-reduced-motion: reduce)').matches;
const FINE = matchMedia('(pointer: fine)').matches;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const nf = (v, d = 0) => Number(v).toLocaleString('cs-CZ', {minimumFractionDigits: d, maximumFractionDigits: d});
const usd = (v, d = 0) => (v < 0 ? '−' : v > 0 ? '+' : '') + nf(Math.abs(v), d) + ' $';
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const czDate = s => { const [y, m, d] = s.slice(0, 10).split('-'); return `${+d}. ${+m}. ${y}`; };
const czShort = s => { const [, m, d] = s.slice(0, 10).split('-'); return `${+d}. ${+m}.`; };
const days = (a, b) => Math.round((new Date(b.slice(0, 10)) - new Date(a.slice(0, 10))) / 864e5);
function fig(el, draw) { const go = () => { const W = el.clientWidth, H = el.clientHeight; if (W && H) draw(W, H); }; new ResizeObserver(go).observe(el); return go; }
function onVisible(el, cb, th = .25) { if (!el) return; const io = new IntersectionObserver(es => { for (const e of es) if (e.isIntersecting) { cb(); io.disconnect(); } }, {threshold: th}); io.observe(el); }
function countUp(el, to, o = {}) {
  const {dec = 0, dur = 1400, pre = '', suf = '', sign = false} = o;
  const f = v => pre + (sign && to > 0 ? '+' : to < 0 ? '−' : '') + nf(Math.abs(v), dec) + suf;
  if (RM) { el.textContent = f(to); return; }
  const t0 = performance.now(), tick = t => { const k = Math.min(1, (t - t0) / dur); el.textContent = f(to * (1 - (1 - k) ** 3)); if (k < 1) requestAnimationFrame(tick); };
  requestAnimationFrame(tick);
}

/* ---------- statistiky z obchodů (TRADES z data.js) ---------- */
const T = typeof TRADES !== 'undefined' ? TRADES : [];
const ST = (() => {
  let eq = 0, peak = 0, dd = 0, gp = 0, gl = 0;
  const curve = T.map(t => { eq += t.p; peak = Math.max(peak, eq); dd = Math.max(dd, peak - eq); t.p > 0 ? gp += t.p : gl -= t.p; return eq; });
  const wins = T.filter(t => t.p > 0).length, byDay = {};
  T.forEach(t => byDay[t.b.slice(0, 10)] = (byDay[t.b.slice(0, 10)] || 0) + t.p);
  return {total: eq, dd, pf: gp / gl, gp, gl, wins, n: T.length, wr: wins / T.length * 100, curve,
    R: T.reduce((s, t) => s + t.r, 0), bestDay: Math.max(...Object.values(byDay)), avgWin: gp / wins, avgLoss: gl / (T.length - wins)};
})();
if (T.length) console.assert(Math.round(ST.total) === 5708 && Math.round(ST.dd) === 967 && ST.pf.toFixed(3) === '2.218', 'statistiky nesedí s TradingView');

/* ---------- Tradeify simulace (stejná logika jako bot: EOD trailing DD, intraday kontrola přes MAE) ---------- */
function simTradeify({acct = 'Select', maxDays = 0, mul = 1, startIdx = 0, target = 3000, dd = 2000, cons = .4, dll = 1250} = {}) {
  const out = [];
  let i = startIdx;
  while (i < T.length) {
    const base = 50000, A = {start: T[i].a, trades: [], res: 'běží', end: null, curve: []};
    let eq = base, peak = base, last = null, dayPnl = {}, dayBlocked = null;
    while (i < T.length) {
      const t = T[i], day = t.b.slice(0, 10);
      if (maxDays && days(A.start, t.a) > maxDays) { A.res = 'vypršel'; A.end = last; break; }
      if (last && day !== last) peak = Math.max(peak, eq);            // trailing se posune jen koncem dne
      const floor = Math.min(peak, base + dd) - dd;
      if (acct === 'Growth' && dayBlocked === day) { i++; continue; } // denní limit Growth: zbytek dne bez obchodů
      A.trades.push(t);
      if (eq + t.mae * mul <= floor) { eq += t.mae * mul; A.res = 'spálen'; A.end = day; A.curve.push([t.b, eq - base, floor - base]); i++; break; }
      eq += t.p * mul; dayPnl[day] = (dayPnl[day] || 0) + t.p * mul; last = day; i++;
      if (acct === 'Growth' && dayPnl[day] <= -dll) dayBlocked = day;
      A.curve.push([t.b, eq - base, Math.min(peak, base + dd) - dd - base]);
      const pnl = eq - base, best = Math.max(...Object.values(dayPnl));
      if (pnl >= target && Object.keys(dayPnl).length >= 3 && (acct !== 'Select' || best <= cons * pnl)) { A.res = 'splněn'; A.end = day; break; }
    }
    A.pnl = eq - base; A.best = Math.max(0, ...Object.values(dayPnl)); A.days = A.end ? days(A.start, A.end) : days(A.start, T[T.length - 1].b);
    out.push(A);
    if (A.res === 'běží') break;
  }
  return out;
}
if (T.length) { const s = simTradeify(); console.assert(s[0].res === 'splněn' && s[0].end === '2026-09-10' && s[1].end === '2026-10-20', 'Tradeify simulace nesedí s Pythonem'); }

/* ---------- samoučení: přesně jako v Pine (rozhoduje jen z obchodů uzavřených dřív) ---------- */
function learn({start = 20, minN = 8, minR = -.1, probe = .34} = {}) {
  const S = {}, C = {}, flags = []; let n = 0, R0 = 0, R1 = 0;
  for (const t of T) {
    let mul = 1, why = '';
    if (n >= start) for (const k of t.k) if ((C[k] || 0) >= minN && S[k] / C[k] < minR) { mul = probe; why = k; }
    R0 += t.r; R1 += t.r * mul;
    if (mul < 1) flags.push({t, why, avg: S[why] / C[why], n: C[why]});
    for (const k of t.k) { S[k] = (S[k] || 0) + t.r; C[k] = (C[k] || 0) + 1; }
    n++;
  }
  return {flags, R0, R1, S, C};
}
if (T.length) console.assert(learn().flags.map(f => f.t.n).join() === '22,24,25', 'samoučení nesedí s Pine');

/* ---------- intro: svíčky se poskládají (jen poprvé v relaci, klik přeskočí) ---------- */
(function intro() {
  const el = $('#intro'); if (!el || !document.documentElement.classList.contains('intro')) return;
  const cs = $('.cs', el), H = [40, 62, 48, 75, 58, 88, 70, 96];
  cs.innerHTML = H.map((h, i) => `<i style="height:${h}%;background:${i % 3 === 1 ? 'var(--coral)' : 'var(--green)'};animation-delay:${i * .08}s"></i>`).join('');
  const done = () => { el.classList.add('out'); sessionStorage.setItem('introSeen', 1); setTimeout(() => document.documentElement.classList.remove('intro'), 460); };
  el.addEventListener('click', done); setTimeout(done, 1150);
})();

/* ---------- progress čtení + parallax blobů ---------- */
(function scroll() {
  const bar = $('#progress'), blobs = $$('.blob');
  const on = () => {
    const h = document.documentElement.scrollHeight - innerHeight;
    if (bar) bar.style.transform = `scaleX(${h > 0 ? scrollY / h : 0})`;
    if (!RM) blobs.forEach(b => b.style.transform = `translateY(${scrollY * (+b.dataset.speed || .1)}px)`);
  };
  addEventListener('scroll', on, {passive: true}); on();
})();

/* ---------- světlo za kurzorem, magnetická tlačítka, 3D tilt + spotlight, wordmark ---------- */
(function pointer() {
  if (!FINE || RM) return;
  const glow = $('#glow'), wm = $('.wordmark');
  addEventListener('pointermove', e => {
    if (glow) glow.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
    if (wm) { const r = wm.getBoundingClientRect(); wm.style.setProperty('--mx', e.clientX - r.left + 'px'); wm.style.setProperty('--my', e.clientY - r.top + 'px'); }
  }, {passive: true});
  $$('.mag').forEach(b => {
    b.addEventListener('pointermove', e => { const r = b.getBoundingClientRect(); b.style.transform = `translate(${(e.clientX - r.left - r.width / 2) * .25}px,${(e.clientY - r.top - r.height / 2) * .35}px)`; });
    b.addEventListener('pointerleave', () => b.style.transform = '');
  });
  $$('.card, .tilt').forEach(c => {
    c.addEventListener('pointermove', e => {
      const r = c.getBoundingClientRect(), x = (e.clientX - r.left) / r.width, y = (e.clientY - r.top) / r.height;
      c.style.setProperty('--x', x * 100 + '%'); c.style.setProperty('--y', y * 100 + '%');
      c.style.transform = `rotateX(${(.5 - y) * 10}deg) rotateY(${(x - .5) * 12}deg) translateZ(0)`;
    });
    c.addEventListener('pointerleave', () => c.style.transform = '');
  });
})();

/* ---------- částice: konfety, jiskry po kliknutí ---------- */
const FX = [], COLS = ['#22f59a', '#3b6cff', '#ffd84d', '#ff5d6c', '#ffffff'];
const fxc = $('#fx'), fx = fxc && fxc.getContext ? fxc.getContext('2d') : null;
let fxOn = false;
function fxLoop() {
  if (!fx) return;
  const d = devicePixelRatio || 1;
  if (fxc.width !== innerWidth * d) { fxc.width = innerWidth * d; fxc.height = innerHeight * d; }
  fx.setTransform(d, 0, 0, d, 0, 0); fx.clearRect(0, 0, innerWidth, innerHeight);
  for (let i = FX.length - 1; i >= 0; i--) {
    const p = FX[i]; p.vx *= p.drag; p.vy = p.vy * p.drag + p.g; p.x += p.vx; p.y += p.vy; p.r += p.vr; p.life -= p.decay;
    if (p.life <= 0) { FX.splice(i, 1); continue; }
    fx.globalAlpha = Math.min(1, p.life * 1.5); fx.fillStyle = p.c;
    fx.save(); fx.translate(p.x, p.y); fx.rotate(p.r);
    p.kind === 'rect' ? fx.fillRect(-p.s, -p.s / 2, p.s * 2, p.s) : (fx.beginPath(), fx.arc(0, 0, p.s, 0, 7), fx.fill());
    fx.restore();
  }
  fxOn = FX.length > 0; if (fxOn) requestAnimationFrame(fxLoop); else fx.clearRect(0, 0, innerWidth, innerHeight);
}
const part = o => ({vx: 0, vy: 0, g: 0, drag: 1, life: 1, decay: .016, r: 0, vr: 0, s: 3, kind: 'dot', c: COLS[Math.random() * 5 | 0], ...o});
function emit(list) { if (RM || !fx) return; FX.push(...list); if (!fxOn) { fxOn = true; requestAnimationFrame(fxLoop); } }
function confetti(x = innerWidth / 2, y = innerHeight / 2, n = 140) {
  emit(Array.from({length: n}, () => { const a = Math.random() * 6.28, v = 4 + Math.random() * 9; return part({x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 6, g: .25, drag: .985, s: 4 + Math.random() * 4, kind: 'rect', vr: Math.random() * .3 - .15, decay: .008 + Math.random() * .008}); }));
}
addEventListener('click', e => { if (e.target.closest('input,select')) return; emit(Array.from({length: 10}, () => { const a = Math.random() * 6.28, v = 2 + Math.random() * 3; return part({x: e.clientX, y: e.clientY, vx: Math.cos(a) * v, vy: Math.sin(a) * v, s: 2, decay: .04}); })); });
document.addEventListener('click', e => {
  const b = e.target.closest('.btn'); if (!b) return;
  const r = b.getBoundingClientRect(), s = Math.max(r.width, r.height), i = document.createElement('i');
  i.className = 'rip'; i.style.cssText = `width:${s}px;height:${s}px;left:${e.clientX - r.left - s / 2}px;top:${e.clientY - r.top - s / 2}px`;
  b.appendChild(i); setTimeout(() => i.remove(), 700);
  if (b.dataset.confetti !== undefined) confetti(e.clientX, e.clientY);
});

/* ---------- kawai: blur-in po písmenkách, typewriter, shuffle čísel ---------- */
$$('.split').forEach(el => {
  el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
  const walk = n => [...n.childNodes].forEach(c => {
    if (c.nodeType === 3) {
      const f = document.createDocumentFragment();
      c.textContent.split(/(\s+)/).forEach(w => {
        if (!w) return; if (/^\s+$/.test(w)) { f.append(' '); return; }
        const s = document.createElement('span'); s.className = 'w'; s.setAttribute('aria-hidden', 'true');
        [...w].forEach(ch => { const x = document.createElement('span'); x.className = 'ch'; x.textContent = ch; s.append(x); });
        f.append(s);
      });
      c.replaceWith(f);
    } else if (c.nodeType === 1) walk(c);
  });
  walk(el);
  $$('.ch', el).forEach((c, i) => c.style.transitionDelay = i * 28 + 'ms');
});
(function typer() {
  const el = $('#typed'); if (!el) return;
  const W = JSON.parse(el.dataset.words); let w = 0, i = 0, del = false;
  if (RM) { el.textContent = W[0]; return; }
  (function tick() {
    const s = W[w]; i += del ? -1 : 1; el.textContent = s.slice(0, i);
    if (!del && i === s.length) { del = true; return setTimeout(tick, 1800); }
    if (del && i === 0) { del = false; w = (w + 1) % W.length; }
    setTimeout(tick, del ? 30 : 60);
  })();
})();
function shuffle(el, txt) {
  if (RM) { el.textContent = txt; return; }
  const G = '0123456789$%+#'; let f = 0;
  const id = setInterval(() => { f++; el.textContent = [...txt].map((c, i) => i < f / 2 || c === ' ' ? c : G[Math.random() * G.length | 0]).join(''); if (f / 2 > txt.length) { clearInterval(id); el.textContent = txt; } }, 30);
}

/* ---------- objevení při scrollu + počítadla ---------- */
const io = new IntersectionObserver(es => es.forEach(e => {
  if (!e.isIntersecting) return; const t = e.target; t.classList.add('in'); io.unobserve(t);
  if (t.dataset.count !== undefined) countUp(t, +t.dataset.count, {dec: +(t.dataset.dec || 0), suf: t.dataset.suf || '', pre: t.dataset.pre || '', sign: t.dataset.sign !== undefined});
  if (t.dataset.shuffle !== undefined) shuffle(t, t.dataset.shuffle);
}), {threshold: .15});
$$('.reveal, .split, [data-count], [data-shuffle]').forEach(n => io.observe(n));
$$('.split[data-auto]').forEach(n => setTimeout(() => n.classList.add('in'), document.documentElement.classList.contains('intro') ? 1200 : 100));

/* ---------- marquee z posledních obchodů + reakce na rychlost scrollu ---------- */
(function marquee() {
  const a = $('#mq1'), b = $('#mq2'); if (!a || !T.length) return;
  const h1 = T.slice().reverse().map(t => `<span>${t.s === 'L' ? '▲' : '▼'} ${t.m} · ${czShort(t.b)} · <span class="${t.p < 0 ? 'n' : ''}">${usd(t.p)}</span></span><span>✦</span>`).join('');
  a.innerHTML = h1 + h1;
  const B = ['🤖 učí se sám', '🎯 TP 2R', '🛡️ BE po 1R', '⏰ 15:30–17:50 Praha', '📉 SL 30–50 bodů', '🏁 Tradeify 50k', '🧠 walk-forward'].map(x => `<span>${x}</span><span>✦</span>`).join('');
  b.innerHTML = B + B + B + B;
  if (RM) return;
  let last = scrollY, v = 0;
  const tracks = $$('.marquee .track');
  (function f() { v = v * .9 + Math.abs(scrollY - last) * .1; last = scrollY; tracks.forEach(t => t.style.animationDuration = (t.closest('.b') ? 50 : 40) / (1 + v * .08) + 's'); requestAnimationFrame(f); })();
})();

/* ---------- menu, šipky mezi stránkami, přepínač den/noc ---------- */
(function nav() {
  const btn = $('.menu-btn'), nav = $('#nav');
  if (btn && nav) btn.addEventListener('click', () => { const o = nav.classList.toggle('open'); btn.setAttribute('aria-expanded', o); btn.textContent = o ? '✕' : '☰'; });
  const pg = $('.pager');
  addEventListener('keydown', e => {
    if (!pg || e.target.closest('input,select,textarea')) return;
    const a = e.key === 'ArrowRight' ? $('[data-next]', pg) : e.key === 'ArrowLeft' ? $('[data-prev]', pg) : null;
    if (a) location.href = a.href;
  });
  const th = $('.theme');
  const set = d => { document.documentElement.classList.toggle('day', d); if (th) th.textContent = d ? '🌙' : '☀️'; };
  set(localStorage.getItem('day') === '1');
  if (th) th.addEventListener('click', () => { const d = !document.documentElement.classList.contains('day'); localStorage.setItem('day', d ? '1' : '0'); set(d); });
  const quiet = vt => vt && [vt.ready, vt.finished, vt.updateCallbackDone].forEach(p => p && p.catch(() => {}));
  addEventListener('pageswap', e => quiet(e.viewTransition)); addEventListener('pagereveal', e => quiet(e.viewTransition));
})();

/* canvas: DPR + běží jen když je vidět */
function loop(cv, draw) {
  const g = cv.getContext && cv.getContext('2d'); if (!g) return;
  let vis = true, W = 0, H = 0, t0 = performance.now();
  const size = () => { const d = Math.min(2, devicePixelRatio || 1); W = cv.clientWidth; H = cv.clientHeight; cv.width = W * d; cv.height = H * d; g.setTransform(d, 0, 0, d, 0, 0); };
  new ResizeObserver(size).observe(cv); size();
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; if (vis && !RM) requestAnimationFrame(f); }).observe(cv);
  function f(t) { if (!vis) return; draw(g, W, H, (t - t0) / 1000); if (!RM) requestAnimationFrame(f); }
  requestAnimationFrame(f);
}

/* ---------- originkit Glimmer Vale → krajina z třpytivých částic, kopce kopírují equity křivku, myš je zvedá ---------- */
(function vale() {
  const cv = $('#vale'); if (!cv || !T.length) return;
  let mx = -1e3, my = -1e3;
  addEventListener('pointermove', e => { const r = cv.getBoundingClientRect(); mx = e.clientX - r.left; my = e.clientY - r.top; }, {passive: true});
  const eq = [0, ...ST.curve], lo = Math.min(...eq), hi = Math.max(...eq);
  const curveAt = u => { const x = u * (eq.length - 1), i = Math.floor(x), f = x - i; return ((eq[i] * (1 - f) + (eq[Math.min(i + 1, eq.length - 1)]) * f) - lo) / (hi - lo); };
  const ROWS = 34, COLN = 90;
  loop(cv, (g, W, H, t) => {
    g.clearRect(0, 0, W, H);
    for (let r = 0; r < ROWS; r++) {
      const z = r / ROWS, persp = .25 + z * .9, yBase = H * .42 + z * z * H * .62;
      for (let c = 0; c < COLN; c++) {
        const u = c / (COLN - 1), x = W / 2 + (u - .5) * W * 1.5 * persp;
        let h = curveAt(u) * 120 * (1 - z * .55) + Math.sin(u * 9 + t * .8 + r * .5) * 10 * persp + Math.sin(u * 23 - t * 1.3) * 4;
        const dx = x - mx, dy = yBase - h - my, d2 = dx * dx + dy * dy;
        h += 70 * Math.exp(-d2 / 9000);
        const y = yBase - h * persp, tw = .5 + .5 * Math.sin(t * 3 + c * 1.7 + r * 2.3);
        g.globalAlpha = (.15 + z * .75) * (.45 + tw * .55);
        g.fillStyle = u > .82 && r % 3 === 0 ? '#ffd84d' : c % 7 === 0 ? '#3b6cff' : '#22f59a';
        g.beginPath(); g.arc(x, y, (.6 + z * 1.8) * (.7 + tw * .5), 0, 7); g.fill();
      }
    }
    g.globalAlpha = 1;
  });
})();

/* ---------- 21st Sliding Number: odometr výsledku ---------- */
(function odo() {
  const el = $('#odo'); if (!el || !T.length) return;
  const txt = '+' + nf(Math.round(ST.total)) + ' $';
  el.setAttribute('aria-label', txt);
  el.innerHTML = [...txt].map(c => /\d/.test(c) ? `<span class="d" aria-hidden="true"><i>${Array.from({length: 20}, (_, k) => `<b>${k % 10}</b>`).join('')}</i></span>` : `<span aria-hidden="true" class="${c.trim() ? '' : 'gap'}">${c.trim() ? c : ''}</span>`).join('');
  const go = () => [...txt].filter(c => /\d/.test(c)).forEach((c, i) => { const col = $$('.d i', el)[i]; col.style.transitionDelay = i * 120 + 'ms'; col.style.transform = `translateY(-${(10 + +c) }em)`; });
  RM ? go() : onVisible(el, () => setTimeout(go, 400), .2);
})();

/* ---------- úvod: dlaždice ---------- */
(function stats() {
  const el = $('#stats'); if (!el || !T.length) return;
  const S = [[ST.pf, 2, '', 'profit factor'], [ST.n, 0, '', 'obchodů za 365 dní'], [ST.wr, 0, ' %', 'výherních (TP 2R)'], [ST.dd, 0, ' $', 'největší propad']];
  el.innerHTML = S.map(([v, d, s, l]) => `<div class="stat reveal"><b data-count="${v}" data-dec="${d}" data-suf="${s}">0</b><span>${l}</span></div>`).join('');
  $$('.stat, [data-count]', el).forEach(n => io.observe(n));
})();

/* ================= Výsledky ================= */
function equityChart(box, {mark = []} = {}) {
  const tip = $('.tip', box), pts = T.map((t, i) => ({t, d: new Date(t.b.replace(' ', 'T')), v: ST.curve[i]}));
  const d0 = new Date(T[0].a.replace(' ', 'T')), d1 = pts[pts.length - 1].d;
  let sx, sy, W, H;
  const draw = fig(box, (w, h) => {
    W = w; H = h; const P = {l: 56, r: 16, t: 20, b: 34}, lo = Math.min(0, ...ST.curve) - 300, hi = Math.max(...ST.curve) + 400;
    sx = d => P.l + (d - d0) / (d1 - d0) * (W - P.l - P.r); sy = v => P.t + (hi - v) / (hi - lo) * (H - P.t - P.b);
    let path = `M${sx(d0)},${sy(0)}`, peak = 0, ddp = '';
    pts.forEach(p => { path += `H${sx(p.d)}V${sy(p.v)}`; });
    pts.forEach(p => { peak = Math.max(peak, p.v); if (peak > p.v) ddp += `<rect x="${sx(p.d) - 3}" y="${sy(peak)}" width="6" height="${sy(p.v) - sy(peak)}" fill="rgba(255,93,108,.35)" rx="2"/>`; });
    const ticks = [-1000, 0, 1000, 2000, 3000, 4000, 5000, 6000, 7000].filter(v => v > lo && v < hi);
    const months = []; for (let m = new Date(d0.getFullYear(), d0.getMonth() + 1, 1); m < d1; m.setMonth(m.getMonth() + 1)) months.push(new Date(m));
    const M = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
    box.querySelector('svg').innerHTML = `
      <defs><linearGradient id="eqg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stop-color="#22f59a" stop-opacity=".45"/><stop offset="1" stop-color="#22f59a" stop-opacity="0"/></linearGradient></defs>
      ${ticks.map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${sy(v)}" y2="${sy(v)}" stroke="${v === 0 ? 'rgba(255,255,255,.45)' : 'rgba(255,255,255,.08)'}"/><text x="${P.l - 8}" y="${sy(v) + 4}" fill="#a3aad6" font-size="12" text-anchor="end">${nf(v / 1000, v % 1000 ? 1 : 0)}k</text>`).join('')}
      ${months.map(m => `<text x="${sx(m)}" y="${H - 10}" fill="#a3aad6" font-size="12" text-anchor="middle">${M[m.getMonth()]}</text>`).join('')}
      <line x1="${P.l}" x2="${W - P.r}" y1="${sy(3000)}" y2="${sy(3000)}" stroke="#ffd84d" stroke-dasharray="6 6"/><text x="${W - P.r}" y="${sy(3000) - 8}" fill="#ffd84d" font-size="12" text-anchor="end">cíl Tradeify +3 000 $</text>
      ${ddp}
      <path d="${path}V${sy(lo)}H${sx(d0)}Z" fill="url(#eqg)"/>
      <path class="eqline" d="${path}" fill="none" stroke="#22f59a" stroke-width="3" stroke-linejoin="round"/>
      ${mark.map(([s, l]) => { const d = new Date(s); return `<g><circle cx="${sx(d)}" cy="${sy(ST.curve[T.findIndex(t => t.b.startsWith(s))])}" r="9" fill="#ffd84d" stroke="#0e1550" stroke-width="3"/><text x="${sx(d)}" y="${sy(ST.curve[T.findIndex(t => t.b.startsWith(s))]) - 16}" fill="#ffd84d" font-size="13" font-weight="700" text-anchor="middle">${l}</text></g>`; }).join('')}
      <circle class="dot" r="7" fill="#fff" stroke="#22f59a" stroke-width="3" opacity="0"/>`;
    const L = $('.eqline', box); if (L && !RM && !box.dataset.drawn) { const len = L.getTotalLength(); L.style.strokeDasharray = len; L.style.strokeDashoffset = len; L.getBoundingClientRect(); L.style.transition = 'stroke-dashoffset 2.4s ease'; onVisible(box, () => { L.style.strokeDashoffset = 0; box.dataset.drawn = 1; }); }
  });
  box.addEventListener('pointermove', e => {
    const r = box.getBoundingClientRect(), x = e.clientX - r.left;
    let best = pts[0]; for (const p of pts) if (Math.abs(sx(p.d) - x) < Math.abs(sx(best.d) - x)) best = p;
    const dot = $('.dot', box); dot.setAttribute('cx', sx(best.d)); dot.setAttribute('cy', sy(best.v)); dot.setAttribute('opacity', 1);
    const t = best.t;
    tip.innerHTML = `<b class="${t.p < 0 ? 'neg' : 'pos'}">${usd(t.p)}</b> · obchod č. ${t.n}<br>${czDate(t.b)} · ${t.s === 'L' ? 'Long' : 'Short'} ${t.m}<br>${t.x === 'TP' ? 'cíl 2R' : t.x === 'SL' ? 'stop-loss' : 'break-even'} · ${t.q} kontr. · ${nf(t.r, 2)} R<br>celkem <b>${usd(best.v)}</b>`;
    tip.style.opacity = 1; tip.style.left = clamp(sx(best.d) + 14, 0, W - 230) + 'px'; tip.style.top = clamp(sy(best.v) - 40, 0, H - 110) + 'px';
  });
  box.addEventListener('pointerleave', () => { tip.style.opacity = 0; $('.dot', box)?.setAttribute('opacity', 0); });
  return draw;
}
(function results() {
  const box = $('#equity'); if (!box || !T.length) return;
  equityChart(box, {mark: [['2026-09-10', '✓ splněno'], ['2026-10-20', '✓ podruhé']]});

  // měsíce
  const mb = $('#months');
  const M = {}; T.forEach(t => M[t.b.slice(0, 7)] = (M[t.b.slice(0, 7)] || 0) + t.p);
  const keys = []; for (let d = new Date(2025, 11, 1); d <= new Date(2026, 11, 1); d.setMonth(d.getMonth() + 1)) keys.push(d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'));
  const mx = Math.max(...keys.map(k => Math.abs(M[k] || 0)));
  const MN = ['led', 'úno', 'bře', 'dub', 'kvě', 'čvn', 'čvc', 'srp', 'zář', 'říj', 'lis', 'pro'];
  mb.innerHTML = keys.map(k => { const v = M[k] || 0, h = Math.abs(v) / mx * 100; return `<div class="mcol" title="${MN[+k.slice(5) - 1]} ${k.slice(0, 4)}: ${v ? usd(Math.round(v)) : 'žádný obchod'}"><div class="mtop">${v > 0 ? `<i style="--h:${h}%;background:#0a9a5c"></i>` : ''}</div><div class="mbot">${v < 0 ? `<i style="--h:${h}%;background:#d93445"></i>` : ''}</div><b>${v ? usd(Math.round(v)) : '–'}</b><span>${MN[+k.slice(5) - 1]}</span></div>`; }).join('');
  onVisible(mb, () => mb.classList.add('in'));

  // modely: meter výhry / BE / ztráty
  const mo = $('#models'), G = {};
  T.forEach(t => { const k = (t.s === 'L' ? 'Long ' : 'Short ') + t.m; (G[k] = G[k] || []).push(t); });
  mo.innerHTML = Object.entries(G).map(([k, a]) => {
    const w = a.filter(t => t.x === 'TP').length, b = a.filter(t => t.x === 'BE').length, l = a.length - w - b, s = a.reduce((x, t) => x + t.p, 0);
    return `<div class="reveal" style="margin-bottom:22px"><div style="display:flex;justify-content:space-between;font-weight:700"><span>${k}</span><span class="${s < 0 ? 'neg' : 'pos'} num">${usd(Math.round(s))}</span></div>
      <div class="meter" role="img" aria-label="${w} na cíl, ${b} na break-even, ${l} na stop-loss"><i style="width:${w / a.length * 100}%;background:#22f59a"></i><i style="width:${b / a.length * 100}%;background:#8b93c4"></i><i style="width:${l / a.length * 100}%;background:#ff5d6c"></i></div>
      <small style="color:#a3aad6">${a.length} obchodů · ${w}× cíl · ${b}× BE · ${l}× stop · ${w / a.length * 100 > 45 ? 'spíš vyhrává' : 'spíš drží BE a stopy'}</small></div>`;
  }).join('');
  $$('.reveal', mo).forEach(n => io.observe(n));

  // tabulka s filtry
  const tb = $('#tbody'), fS = $('#fSide'), fM = $('#fModel'), fX = $('#fExit'), cnt = $('#tcount');
  const render = () => {
    const rows = T.filter(t => (!fS.value || t.s === fS.value) && (!fM.value || t.m === fM.value) && (!fX.value || t.x === fX.value)).slice().reverse();
    tb.innerHTML = rows.map(t => `<tr><td>${t.n}</td><td>${czDate(t.a)} ${t.a.slice(11)}</td><td><span class="pill ${t.s === 'L' ? 'p-tp' : 'p-sl'}">${t.s === 'L' ? 'LONG' : 'SHORT'}</span></td><td>${t.m}${t.pr ? ' <span class="pill p-pr" title="Samoučení: zkušebně s 1/3 rizika">🧪 zkušebně</span>' : ''}</td><td><span class="pill ${t.x === 'TP' ? 'p-tp' : t.x === 'SL' ? 'p-sl' : 'p-be'}">${t.x === 'TP' ? 'CÍL 2R' : t.x === 'SL' ? 'STOP' : 'BE'}</span></td><td class="r">${t.q}</td><td class="r">${nf(t.sl, 1)}</td><td class="r">${nf(t.r, 2)}</td><td class="r num ${t.p < 0 ? 'neg' : 'pos'}" style="font-weight:700">${usd(t.p, 0)}</td></tr>`).join('');
    cnt.textContent = `${rows.length} z ${T.length} obchodů · součet ${usd(Math.round(rows.reduce((s, t) => s + t.p, 0)))}`;
  };
  [fS, fM, fX].forEach(s => s.addEventListener('change', render)); render();

  // R histogram
  const hb = $('#hist'), bins = [[-1.2, -.5, 'stop −1R'], [-.5, .5, 'BE ~0R'], [.5, 3, 'cíl +2R']];
  hb.innerHTML = bins.map(([a, b, l]) => { const n = T.filter(t => t.r >= a && t.r < b).length; return `<div class="hcol"><i style="--h:${n / T.length * 100 * 2}%;background:${a < -.5 ? '#ff5d6c' : a < .5 ? '#8b93c4' : '#22f59a'}"></i><b>${n}×</b><span>${l}</span></div>`; }).join('');
  onVisible(hb, () => hb.classList.add('in'));
})();

/* fin-agent radar: obchody naskakují jako živý feed (jen když je vidět) */
(function feed() {
  const el = $('#feed'); if (!el || !T.length) return;
  let i = 0, vis = false, id;
  const push = () => {
    const t = T[i++ % T.length], d = document.createElement('div'); d.className = 'it';
    d.innerHTML = `<span style="color:#8e8e92">${czShort(t.b)}</span><span style="color:${t.s === 'L' ? '#22f59a' : '#ff9aa4'}">${t.s === 'L' ? 'LONG' : 'SHORT'}</span><span>${t.m} · ${t.x === 'TP' ? 'cíl 2R' : t.x === 'SL' ? 'stop' : 'BE'}</span><b class="${t.p < 0 ? 'neg' : 'pos'}">${usd(t.p)}</b>`;
    el.prepend(d); while (el.children.length > 9) el.lastChild.remove();
  };
  for (let k = 0; k < 6; k++) push();
  new IntersectionObserver(([e]) => { vis = e.isIntersecting; clearInterval(id); if (vis && !RM) id = setInterval(push, 1800); }).observe(el);
})();

/* ================= Tradeify ================= */
(function tradeify() {
  const root = $('#sim'); if (!root || !T.length) return;
  const st = {acct: 'Select', maxDays: 0, mul: 1, startIdx: 0, pick: 0};
  const mulIn = $('#mul'), mulOut = $('#mulOut'), mdIn = $('#maxDays'), stIn = $('#startM');
  const months = [...new Set(T.map(t => t.a.slice(0, 7)))];
  stIn.innerHTML = months.map(m => `<option value="${T.findIndex(t => t.a.startsWith(m))}">${['leden', 'únor', 'březen', 'duben', 'květen', 'červen', 'červenec', 'srpen', 'září', 'říjen', 'listopad', 'prosinec'][+m.slice(5) - 1]} ${m.slice(0, 4)}</option>`).join('');
  $$('#acct button').forEach(b => b.addEventListener('click', () => { st.acct = b.dataset.v; $$('#acct button').forEach(x => x.setAttribute('aria-pressed', x === b)); run(); }));
  mulIn.addEventListener('input', () => { st.mul = +mulIn.value; run(); });
  mdIn.addEventListener('change', () => { st.maxDays = +mdIn.value; run(); });
  stIn.addEventListener('change', () => { st.startIdx = +stIn.value; run(); });
  const chart = $('#attChart'), tip = $('.tip', chart);
  let last = -1;
  function run() {
    mulOut.textContent = '× ' + nf(st.mul, 1) + ` (≈ ${nf(350 * st.mul)} $ riziko)`;
    const A = simTradeify(st), pass = A.filter(a => a.res === 'splněn'), fail = A.filter(a => a.res === 'spálen');
    const big = $('#passN');
    if (pass.length !== last) { countUp(big, pass.length, {dur: 700}); if (pass.length > last && last >= 0) confetti(big.getBoundingClientRect().left + 60, big.getBoundingClientRect().top + 40, 90); last = pass.length; }
    $('#passTxt').textContent = pass.length ? `× splněno, první za ${pass[0].days} dní (${czDate(pass[0].end)})` : '× splněno – žádný pokus nedošel do cíle';
    $('#failN').textContent = fail.length; $('#expN').textContent = A.filter(a => a.res === 'vypršel').length;
    const fp = pass[0] || A.reduce((a, b) => b.pnl > a.pnl ? b : a, A[0]);
    const share = fp.pnl > 0 ? fp.best / fp.pnl : 0;
    $('#cons').innerHTML = `<i style="width:${Math.min(100, share * 100)}%;background:${share <= .4 ? '#22f59a' : '#ff5d6c'}"></i><i style="width:${Math.max(0, 40 - share * 100)}%;background:rgba(34,245,154,.25)"></i>`;
    $('#consTxt').textContent = `Nejlepší den ${nf(Math.round(fp.best))} $ = ${nf(share * 100)} % zisku ${pass[0] ? 'splněného' : 'nejlepšího'} pokusu · Select povoluje max. 40 % ${share <= .4 ? '✓' : '✗'}`;
    $('#atts').innerHTML = A.map((a, i) => `<button type="button" class="att a-${a.res === 'splněn' ? 'ok' : a.res === 'spálen' ? 'bad' : a.res === 'vypršel' ? 'exp' : 'run'}" aria-pressed="${i === Math.min(st.pick, A.length - 1)}" data-i="${i}" title="Pokus ${i + 1}: ${a.res}, ${usd(Math.round(a.pnl))}" style="flex:${Math.max(4, a.days)}"><b>${i + 1}</b><span>${a.res === 'splněn' ? '✓' : a.res === 'spálen' ? '🔥' : a.res === 'vypršel' ? '⏳' : '…'} ${usd(Math.round(a.pnl))}</span></button>`).join('');
    $$('#atts button').forEach(b => b.addEventListener('click', () => { st.pick = +b.dataset.i; $$('#atts button').forEach(x => x.setAttribute('aria-pressed', x === b)); drawAtt(A[st.pick]); }));
    drawAtt(A[Math.min(st.pick, A.length - 1)]);
  }
  let cur;
  const redraw = fig(chart, () => cur && drawAtt(cur));
  function drawAtt(a) {
    cur = a; const W = chart.clientWidth, H = chart.clientHeight; if (!W) return;
    const P = {l: 56, r: 16, t: 20, b: 30}, c = [[a.start, 0, -2000], ...a.curve], n = c.length;
    const lo = Math.min(-2100, ...c.map(x => x[1])), hi = Math.max(3300, ...c.map(x => x[1]));
    const sx = i => P.l + i / Math.max(1, n - 1) * (W - P.l - P.r), sy = v => P.t + (hi - v) / (hi - lo) * (H - P.t - P.b);
    const eqP = c.map((x, i) => `${i ? 'L' : 'M'}${sx(i)},${sy(x[1])}`).join(''), flP = c.map((x, i) => `${i ? 'L' : 'M'}${sx(i)},${sy(x[2])}`).join('');
    $('svg', chart).innerHTML = `
      <rect x="${P.l}" y="${sy(-2000) }" width="${W - P.l - P.r}" height="${sy(lo) - sy(-2000)}" fill="rgba(255,93,108,.08)"/>
      ${[-2000, -1000, 0, 1000, 2000, 3000].map(v => `<line x1="${P.l}" x2="${W - P.r}" y1="${sy(v)}" y2="${sy(v)}" stroke="rgba(255,255,255,${v ? .08 : .4})"/><text x="${P.l - 8}" y="${sy(v) + 4}" fill="#a3aad6" font-size="12" text-anchor="end">${v > 0 ? '+' : ''}${nf(v)}</text>`).join('')}
      <line x1="${P.l}" x2="${W - P.r}" y1="${sy(3000)}" y2="${sy(3000)}" stroke="#ffd84d" stroke-dasharray="6 6"/><text x="${W - P.r}" y="${sy(3000) - 8}" fill="#ffd84d" font-size="12" text-anchor="end">cíl +3 000 $</text>
      <path d="${flP}" fill="none" stroke="#ff5d6c" stroke-width="2.5" stroke-dasharray="2 5" stroke-linecap="round"/>
      <path d="${eqP}" fill="none" stroke="#22f59a" stroke-width="3" stroke-linejoin="round"/>
      ${c.map((x, i) => i ? `<circle cx="${sx(i)}" cy="${sy(x[1])}" r="4" fill="#22f59a"/>` : '').join('')}
      <text x="${P.l + 6}" y="${H - 8}" fill="#a3aad6" font-size="12">${czDate(a.start)} → ${a.end ? czDate(a.end) : 'dnes'} · ${a.trades.length} obchodů · ${a.res}</text>`;
    chart.onpointermove = e => {
      const r = chart.getBoundingClientRect(), i = clamp(Math.round((e.clientX - r.left - P.l) / (W - P.l - P.r) * (n - 1)), 1, n - 1); if (!c[i]) return;
      tip.innerHTML = `<b>${usd(Math.round(c[i][1]))}</b><br>${czDate(c[i][0])}<br>hranice DD ${usd(Math.round(c[i][2]))}`;
      tip.style.opacity = 1; tip.style.left = clamp(sx(i) + 12, 0, W - 170) + 'px'; tip.style.top = clamp(sy(c[i][1]) - 30, 0, H - 80) + 'px';
    };
    chart.onpointerleave = () => tip.style.opacity = 0;
  }
  run();
  // 21st Glass Fold → vlnité světelné linie za simulací
  const gc = $('#fold'); if (gc) loop(gc, (g, W, H, t) => {
    g.clearRect(0, 0, W, H);
    for (let k = 0; k < 26; k++) {
      g.beginPath(); g.lineWidth = 1.4; g.strokeStyle = `hsla(${150 + k * 4},90%,${55 + k}%,${.08 + k / 26 * .3})`;
      for (let x = 0; x <= W; x += 12) { const y = H * .5 + Math.sin(x / W * 5 + t * .6 + k * .25) * H * .22 * Math.sin(k / 26 * 3.1 + t * .2) + (k - 13) * 7; x ? g.lineTo(x, y) : g.moveTo(x, y); }
      g.stroke();
    }
  });
})();

/* ================= Samoučení ================= */
const ROBOT_MAP = ['.......BB.......', '.......BB.......', '.......SS.......', '...HHHHHHHHHH...', '..HHHHHHHHHHHh..', '.KHVVVVVVVVVVhK.', '.KHVVVVVVVVVVhK.', '.KHVVVVVVVVVVhK.', '..HVVVVVVVVVVh..', '..HHHHHHHHHHHh..',
  '..HHHMmMmMmHHh..', '...HHHHHHHHhh...', '......NNNN......', '...TTTTTTTTTt...', '..TTTTTTTTTTTt..', '..TTCCCCTTGTTt..', '..TTCCCCTTrTTt..', '..TTTTTTTTTTTt..', '...TTTTTTTTTt...', '....LL....LL....', '...FFF....FFF...'];
const ROBOT_COL = {B: '#ff4d6d', S: '#9aa3ad', H: '#22c983', h: '#14915c', K: '#9aa3ad', V: '#17191d', M: '#08301d', m: '#14915c', N: '#9aa3ad', T: '#3b6cff', t: '#2448d8', C: '#57f0ff', G: '#ffd84d', r: '#ff4d6d', L: '#9aa3ad', F: '#5d636b', A: '#2448d8'};
function robotSVG() {
  const px = (x, y, c) => `<rect x="${x}" y="${y}" width="1.02" height="1.02" fill="${c}"/>`;
  let body = '', bulb = '';
  ROBOT_MAP.forEach((row, y) => [...row].forEach((ch, x) => { if (ch === '.') return; if (ch === 'B') bulb += px(x, y, ROBOT_COL.B); else body += px(x, y, ROBOT_COL[ch]); }));
  const arm = p => p.map(([x, y], i) => px(x, y, i === p.length - 1 ? '#5d636b' : ROBOT_COL.A)).join('');
  const eyesO = [[4, 6], [5, 6], [4, 7], [5, 7], [10, 6], [11, 6], [10, 7], [11, 7]].map(([x, y]) => px(x, y, '#57f0ff')).join('');
  const eyesC = [[4, 7], [5, 7], [10, 7], [11, 7]].map(([x, y]) => px(x, y, '#57f0ff')).join('');
  return `<svg class="robot" viewBox="-0.5 -0.5 17 22" shape-rendering="crispEdges" role="img" aria-label="Pixelový robot, kliknutím zamává"><g class="bob"><g class="bulb">${bulb}</g>${body}<g class="arm-l">${arm([[1, 14], [0, 15], [0, 16], [0, 17]])}</g><g class="arm-r">${arm([[14, 14], [15, 15], [15, 16], [15, 17]])}</g><g class="arm-w" style="display:none">${arm([[14, 14], [15, 13], [15, 12], [15, 11]])}</g><g class="eyes"><g class="eo">${eyesO}</g><g class="ec" style="display:none">${eyesC}</g></g></g></svg>`;
}
function wakeRobots() {
  const bots = $$('svg.robot');
  bots.forEach(svg => {
    const eo = $('.eo', svg), ec = $('.ec', svg), aw = $('.arm-w', svg), ar = $('.arm-r', svg);
    const blink = () => { eo.style.display = 'none'; ec.style.display = ''; setTimeout(() => { eo.style.display = ''; ec.style.display = 'none'; }, 140); setTimeout(blink, 2600 + Math.random() * 3200); };
    if (!RM) setTimeout(blink, 1500);
    svg.addEventListener('click', () => { if (svg.w) return; svg.w = 1; let n = 0; const f = () => { const up = n % 2 === 0; aw.style.display = up ? '' : 'none'; ar.style.display = up ? 'none' : ''; if (++n < 6) setTimeout(f, 220); else svg.w = 0; }; f(); });
  });
  addEventListener('pointermove', e => { for (const svg of bots) { const r = svg.getBoundingClientRect(); if (!r.width) continue; const dx = e.clientX - (r.left + r.width / 2), dy = e.clientY - (r.top + r.height / 3), d = Math.hypot(dx, dy) || 1; $('.eyes', svg).setAttribute('transform', `translate(${clamp(Math.round(dx / d * 1.4), -1, 1)} ${clamp(Math.round(dy / d * 1.2), -1, 1)})`); } }, {passive: true});
}
(function agent() {
  const el = $('#agent'); if (!el || !T.length) return;
  const L = learn(), last = T[T.length - 1];
  el.innerHTML = `<div class="welcome"><span class="lbl">ict-bot v48</span><div class="l"><b>Vítej zpět!</b>${robotSVG()}<small>Pine Script v5 · MNQ1! 1m<br>~/TradingView/ICT MNQ v48</small></div>
    <div class="r"><h4>Nedávná aktivita</h4><div>${T.slice(-3).reverse().map(t => `<div class="row"><span>${czShort(t.b)}</span><span>${t.s} ${t.m} ${usd(t.p)}</span></div>`).join('')}</div>
    <h4>Sleduju</h4><div>${Object.keys(L.C).length} situací · ${T.length} obchodů · poslední ${czShort(last.b)}</div></div></div>
    <div class="tline"><span class="p">&gt;</span> <span class="typed"></span><span class="cursor"></span></div><div class="steps"></div>`;
  wakeRobots();
  const steps = [
    {t: `Čtu <u>${T.length} uzavřených obchodů</u> z komentářů vstupu („| SL x | K:…“)`, sub: 'model, trend 1H / 4H / 1D, denní ATR, čas vstupu, den v týdnu'},
    {t: 'Počítám výsledek každé situace v R', bar: [`${Object.keys(L.C).length} situací`, '(R = zisk ÷ riziko na stop)']},
    {t: `Od 20. obchodu hledám špatné situace (aspoň 8 obchodů, průměr pod −0,1 R)`, sub: `našel jsem je u obchodů č. ${L.flags.map(f => f.t.n).join(', ')}`},
    {t: 'Ve špatné situaci obchoduji jen zkušebně s 1/3 rizika', sub: 'pořád se učím, jestli se situace nezlepšila'},
    {t: `Výsledek: bez učení ${nf(L.R0, 1)} R, s učením ${nf(L.R1, 1)} R`, sub: L.R1 < L.R0 ? 'zatím mě učení stálo – dvě ze tří zkušebních situací vyhrály' : 'učení zatím pomáhá'}];
  const typed = $('.typed', el), box = $('.steps', el), cur = $('.cursor', el), prompt = 'nauč se z backtestu a řekni mi, co ti nejde';
  let run = 0;
  const play = () => {
    const id = ++run; typed.textContent = ''; box.innerHTML = ''; cur.style.display = ''; let i = 0;
    const type = () => { if (id !== run) return; i = Math.min(prompt.length, i + (RM ? prompt.length : 2)); typed.textContent = prompt.slice(0, i); if (i < prompt.length) setTimeout(type, 28); else { cur.style.display = 'none'; setTimeout(() => next(0), 400); } };
    const next = k => {
      if (id !== run || k >= steps.length) return; const s = steps[k], d = document.createElement('div'); d.className = 'step';
      d.innerHTML = `<div>${s.t}${s.bar ? `<div class="pbar"><span class="tr"><i></i></span><em>${s.bar[0]}</em><span style="color:#8e8e92">${s.bar[1]}</span></div>` : ''}${s.sub ? `<span class="sub">└ ${s.sub}</span>` : ''}</div>`;
      box.appendChild(d); requestAnimationFrame(() => { d.classList.add('on'); const b = $('.tr i', d); if (b) setTimeout(() => b.style.width = '100%', 60); });
      setTimeout(() => { d.classList.add('done'); next(k + 1); }, RM ? 0 : s.bar ? 1300 : 800);
    };
    type();
  };
  onVisible(el, play, .35);
  $('#replay').addEventListener('click', play);
})();
(function learnToy() {
  const root = $('#toy'); if (!root || !T.length) return;
  const ins = {start: $('#lStart'), minN: $('#lMinN'), minR: $('#lMinR'), probe: $('#lProbe')};
  const out = {start: v => v + '. obchod', minN: v => v + ' obchodů', minR: v => nf(v, 2) + ' R', probe: v => v ? '× ' + nf(v, 2) + ' rizika' : 'vynechat úplně'};
  let lastD = null;
  function run() {
    const p = {}; for (const k in ins) { p[k] = +ins[k].value; $('#' + ins[k].id + 'Out').textContent = out[k](p[k]); }
    const L = learn(p), diff = L.R1 - L.R0;
    const big = $('#lDiff'); if (diff !== lastD) { countUp(big, diff, {dec: 1, suf: ' R', dur: 600, sign: true}); lastD = diff; }
    big.className = 'big num ' + (diff > .05 ? 'pos' : diff < -.05 ? 'neg' : '');
    $('#lTxt').textContent = `bez učení ${nf(L.R0, 1)} R → s učením ${nf(L.R1, 1)} R · ${L.flags.length} obchodů zkušebně (≈ ${usd(Math.round(diff * 350))} při riziku 350 $)`;
    $('#lFlags').innerHTML = L.flags.length ? L.flags.map(f => `<li><b>č. ${f.t.n}</b> · ${czDate(f.t.a)} · ${f.t.s} ${f.t.m} → <span class="${f.t.p < 0 ? 'neg' : 'pos'}">${nf(f.t.r, 2)} R</span><br><small>nedůvěra: „${f.why}“ měla průměr ${nf(f.avg, 2)} R z ${f.n} obchodů</small></li>`).join('') : '<li>S tímhle nastavením robot nic nevynechá ani nezmenší.</li>';
    // heatmapa konečného stavu
    const cells = Object.keys(L.C).filter(k => L.C[k] >= 3).map(k => ({k, n: L.C[k], a: L.S[k] / L.C[k]})).sort((a, b) => a.a - b.a);
    $('#heat').innerHTML = cells.map(c => { const g = clamp((c.a + 1) / 2, 0, 1), bad = c.n >= p.minN && c.a < p.minR; return `<div class="cell ${bad ? 'bad' : ''}" style="background:hsl(${g * 140},85%,${78 - g * 10}%);color:#0b1240" title="${c.k}: ${nf(c.a, 2)} R z ${c.n} obchodů"><b class="num">${c.a > 0 ? '+' : ''}${nf(c.a, 2)} R</b><small>${c.k.replace('m=', 'model ')}<br>${c.n} obchodů${bad ? ' · ⚠️ teď nedůvěřuje' : ''}</small></div>`; }).join('');
  }
  Object.values(ins).forEach(i => i.addEventListener('input', run));
  $('#lReset').addEventListener('click', () => { ins.start.value = 20; ins.minN.value = 8; ins.minR.value = -.1; ins.probe.value = .34; run(); });
  run();
})();

/* ================= Strategie: scrollytelling + časová osa ================= */
(function story() {
  const stage = $('#stage'); if (!stage) return;
  // stylizovaný graf: vybrání likvidity, CISD, návrat do FVG, vstup, cíl 2R (ilustrace, ne skutečný obchod)
  const C = [[60, 64, 52, 55], [55, 58, 47, 49], [49, 51, 40, 42], [42, 45, 30, 33], [33, 41, 31, 40], [40, 52, 39, 51], [51, 60, 49, 58], [58, 59, 50, 52], [52, 54, 47, 49], [49, 57, 48, 56], [56, 66, 55, 65], [65, 74, 63, 72], [72, 80, 70, 78], [78, 86, 76, 84]];
  const X = i => 40 + i * 29, Y = v => 420 - v * 4.6;
  const candles = C.map(([o, h, l, c], i) => `<line x1="${X(i)}" x2="${X(i)}" y1="${Y(h)}" y2="${Y(l)}" stroke="${c >= o ? '#22f59a' : '#ff5d6c'}" stroke-width="2"/><rect x="${X(i) - 8}" y="${Y(Math.max(o, c))}" width="16" height="${Math.max(2, Math.abs(Y(o) - Y(c)))}" rx="2" fill="${c >= o ? '#22f59a' : '#ff5d6c'}"/>`).join('');
  stage.querySelector('svg').innerHTML = `${candles}
    <g class="st" data-s="1"><line x1="20" x2="460" y1="${Y(32)}" y2="${Y(32)}" stroke="#ffd84d" stroke-dasharray="5 5"/><text x="24" y="${Y(32) + 20}" fill="#ffd84d" font-size="15" font-weight="700">likvidita vybrána ✓</text><path d="M30 470 Q120 500 160 455 T 300 440" fill="none" stroke="#3b6cff" stroke-width="3"/><text x="300" y="470" fill="#9fb5ff" font-size="14">RSI kříží SMA pod 45</text></g>
    <g class="st" data-s="2"><line x1="${X(3)}" x2="460" y1="${Y(41)}" y2="${Y(41)}" stroke="#fff" stroke-width="2"/><text x="${X(10)}" y="${Y(41) + 22}" fill="#fff" font-size="15" font-weight="700">CISD: zavření nad sérií</text><rect x="${X(4)}" y="${Y(49)}" width="${X(13) - X(4)}" height="${Y(41) - Y(49)}" fill="rgba(59,108,255,.3)" stroke="#3b6cff"/><text x="${X(4) + 4}" y="${Y(49) - 8}" fill="#9fb5ff" font-size="14">FVG / POC zóna</text></g>
    <g class="st" data-s="3"><rect x="300" y="40" width="150" height="56" rx="14" fill="#ffd84d"/><text x="375" y="74" fill="#0b1240" font-size="17" font-weight="800" text-anchor="middle">ES souhlasí ✓</text></g>
    <g class="st" data-s="4"><circle cx="${X(9)}" cy="${Y(49)}" r="14" fill="none" stroke="#22f59a" stroke-width="3"/><path d="M${X(9) + 60} ${Y(49) - 40} L${X(9) + 14} ${Y(49) - 8}" stroke="#22f59a" stroke-width="3"/><text x="${X(9) + 50}" y="${Y(49) - 48}" fill="#22f59a" font-size="15" font-weight="700">vstup: 30s iFVG</text></g>
    <g class="st" data-s="5"><line x1="${X(9)}" x2="460" y1="${Y(41)}" y2="${Y(41)}" stroke="#ff5d6c" stroke-width="2.5"/><text x="450" y="${Y(41) + 20}" fill="#ff5d6c" font-size="14" text-anchor="end">SL 30–50 b.</text><line x1="${X(9)}" x2="460" y1="${Y(57)}" y2="${Y(57)}" stroke="#c9cff5" stroke-dasharray="4 4"/><text x="450" y="${Y(57) - 6}" fill="#c9cff5" font-size="14" text-anchor="end">1R → SL na BE</text><line x1="${X(9)}" x2="460" y1="${Y(65)}" y2="${Y(65)}" stroke="#22f59a" stroke-width="2.5"/><text x="450" y="${Y(65) - 6}" fill="#22f59a" font-size="14" text-anchor="end">TP 2R (max 90 b.)</text></g>`;
  const cap = $('.cap', stage), steps = $$('.sstep');
  const show = n => { $$('.st', stage).forEach(g => g.classList.toggle('on', +g.dataset.s <= n)); steps.forEach(s => s.classList.toggle('on', +s.dataset.s === n)); cap.textContent = steps[n - 1]?.dataset.cap || ''; };
  const so = new IntersectionObserver(es => es.forEach(e => e.isIntersecting && show(+e.target.dataset.s)), {rootMargin: '-45% 0px -45% 0px'});
  steps.forEach(s => so.observe(s));
  show(1);
})();
(function timeline() {
  const tl = $('.timeline'), f = $('.timeline .fill'); if (!tl || !f) return;
  addEventListener('scroll', () => { const r = tl.getBoundingClientRect(); f.style.height = clamp((innerHeight * .6 - r.top) / r.height, 0, 1) * 100 + '%'; }, {passive: true});
})();

/* sdílení stránky (finální CTA) */
(function share() {
  const b = $('#share'); if (!b) return;
  b.addEventListener('click', async () => {
    const s = $('#shared');
    try { if (navigator.share) { await navigator.share({title: document.title, url: location.href}); s.textContent = '✓ Odesláno'; } else { await navigator.clipboard.writeText(location.href); s.textContent = '✓ Odkaz zkopírován'; } }
    catch (e) { s.textContent = 'Zkopíruj adresu z lišty prohlížeče'; }
  });
})();
