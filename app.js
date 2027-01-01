'use strict';
const $ = id => document.getElementById(id);
const LEAD = 0.3;              // 提早一點亮下一句，讓人來得及看
const KEY = 'ktv-songs';
const store = {
  all() { try { return JSON.parse(localStorage.getItem(KEY)) || []; } catch { return []; } },
  write(list) { try { localStorage.setItem(KEY, JSON.stringify(list)); } catch { /* 空間滿或無痕模式：這次照唱，只是不會記住 */ } },
  save(s) { this.write([s, ...this.all().filter(x => x.id !== s.id)].slice(0, 100)); },
  del(id) { this.write(this.all().filter(x => x.id !== id)); },
};

// ---------- 日文斷詞（字典約 17 MB，第一次才需要下載） ----------
let tkPromise;
function tokenizer() {
  return tkPromise ||= new Promise((ok, no) => kuromoji.builder({ dicPath: 'vendor/dict/' }).build((e, t) => e ? no(e) : ok(t)))
    .catch(e => { tkPromise = null; throw e; });
}

// ---------- 首頁 ----------
const status = m => { $('status').textContent = m; };
const mmss = s => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function row(title, sub, onOpen, onDel) {
  const li = document.createElement('li'), b = document.createElement('button');
  b.className = 'open';
  const t = document.createElement('b'), s = document.createElement('small');
  t.textContent = title; s.textContent = sub;
  b.append(t, s); b.onclick = onOpen; li.append(b);
  if (onDel) {
    const d = document.createElement('button');
    d.className = 'del'; d.textContent = '移除'; d.setAttribute('aria-label', `移除 ${title}`); d.onclick = onDel; li.append(d);
  }
  return li;
}

function renderRecent() {
  const list = store.all();
  $('recentBox').hidden = !list.length;
  $('recent').replaceChildren(...list.map(s => row(s.title, s.artist || '自己貼的歌詞', () => open(s), () => { store.del(s.id); refs.del(s.id); renderRecent(); })));
}

// 時間軸比歌還長：多半是從別的版本抄來的，後半段會對不上
const tooLong = r => { const m = (r.syncedLyrics || '').match(/\[(\d+):([\d.]+)\][^\n\[]*\S[^\n\[]*\s*$/); return !!m && +m[1] * 60 + +m[2] > r.duration + 1; };

// 同一首歌常有很多份：只留日文的，依歌曲分組後去掉重複與長度怪異的，行數最常見的排前面
function rank(list) {
  const groups = new Map();
  for (const r of list) {
    if (!/[ぁ-んァ-ヶ]/.test(r.syncedLyrics || r.plainLyrics || '')) continue;
    const k = (r.trackName + '|' + r.artistName).toLowerCase();
    groups.has(k) ? groups.get(k).push(r) : groups.set(k, [r]);
  }
  const out = [];
  for (const g of groups.values()) {
    const mid = g.map(r => r.duration).sort((a, b) => a - b)[g.length >> 1];
    const lines = r => (r.syncedLyrics || r.plainLyrics).split('\n').length;
    const freq = {}; g.forEach(r => { freq[lines(r)] = (freq[lines(r)] || 0) + 1; });
    const score = r => (r.syncedLyrics ? 1000 : 0) + (tooLong(r) ? 0 : 300) + (Math.abs(r.duration - mid) < 6 ? 100 : 0) + freq[lines(r)];
    const seen = new Set();
    g.sort((a, b) => score(b) - score(a)).forEach((r, i) => {
      const k = lines(r) + '|' + !!r.syncedLyrics + tooLong(r);
      if (seen.has(k) || seen.size >= 3) return;
      seen.add(k); out.push({ r, alt: i > 0, n: lines(r), votes: g.length });
    });
  }
  return out.sort((a, b) => a.alt - b.alt || !!b.r.syncedLyrics - !!a.r.syncedLyrics || b.votes - a.votes).slice(0, 20);
}

let searchNo = 0;
$('search').onsubmit = async e => {
  e.preventDefault(); $('q').blur();
  const no = ++searchNo;
  status('搜尋中…'); $('results').replaceChildren();
  tokenizer().catch(() => {});
  try {
    const res = await fetch('https://lrclib.net/api/search?q=' + encodeURIComponent($('q').value.trim()), { signal: AbortSignal.timeout?.(20000) });
    if (!res.ok) throw new Error(res.status);
    const found = rank(await res.json());
    if (no !== searchNo) return;
    status(found.length ? '' : '沒有找到日文歌詞。試試日文原名、加上歌手，或在下面自己貼歌詞。');
    $('results').replaceChildren(...found.map(({ r, alt, n }) => row(
      r.trackName, `${r.artistName} · ${mmss(r.duration)} · ${n} 行${r.syncedLyrics ? '' : ' · 沒有時間軸'}${Romaji.TIMING['lrc' + r.id] ? ' · 時間已修正' : tooLong(r) ? ' · ⚠ 時間軸可能是別的版本' : ''}${alt ? ' · 其他版本' : ''}`,
      () => load('lrc' + r.id, r.trackName, r.artistName, r.syncedLyrics || r.plainLyrics))));
  } catch {
    if (no === searchNo) status('連不上歌詞庫。請檢查網路後再試一次，或開啟唱過的歌。');
  }
};

$('paste').onsubmit = e => {
  e.preventDefault();
  load('my' + Date.now(), $('pTitle').value.trim(), '', $('pText').value);
};

async function load(id, title, artist, text) {
  const old = store.all().find(s => s.id === id);
  if (old) return open(old);
  status('轉換羅馬拼音中，第一次要下載字典，請稍等…');
  try {
    const tk = await tokenizer();
    const lines = Romaji.parseLyrics(text).map(l => ({ t: l.t, w: Romaji.toWords(tk.tokenize(l.text)) }));
    if (!lines.some(l => l.w.length)) { status('這份內容裡沒有歌詞，請檢查後再試。'); return; }
    status('');
    open({ id, title, artist, lines, fix: {}, rate: 1 });
  } catch { status('拼音字典下載失敗。請檢查網路後再試一次。'); }
}

// ---------- 播放 ----------
let song, els = [], idx = -1, timer, holdScroll = 0, editing = false, wake;
const clock = { on: false, at: 0, pos: 0 };     // Date.now() 在手機鎖屏後仍然準
const pos = () => clock.on ? clock.pos + (Date.now() - clock.at) / 1000 * song.rate : clock.pos;
const seek = p => { clock.pos = p; clock.at = Date.now(); };
const timed = () => song.lines[0].t !== null;
const singable = i => song.lines[i].w.length > 0;
const firstLine = () => song.lines.findIndex(l => l.w.length);

function open(s) {
  if (Romaji.TIMING[s.id] && !s.retimed) s = { ...s, lines: Romaji.fixTiming(s.id, s.lines), retimed: true };
  song = s; store.save(s);
  $('home').hidden = true; $('player').hidden = false;
  $('title').textContent = s.artist ? `${s.title} · ${s.artist}` : s.title;
  $('tune').querySelectorAll('[data-nudge], label').forEach(x => { x.hidden = !timed(); });
  $('rate').value = String(s.rate);
  hasRef = false; earBar('');
  setEdit(false); renderLines(); reset();
  refs.get(s.id).then(x => { if (song === s) { hasRef = !!x; ui(); } });
  if (history.state?.player !== 1) history.pushState({ player: 1 }, '');
  clearInterval(timer); timer = setInterval(tick, 100);
}

function close() {
  clearInterval(timer); earClose(); clock.on = false; releaseWake();
  $('player').hidden = true; $('home').hidden = false; renderRecent();
}
window.onpopstate = () => { if (!$('player').hidden) close(); };
$('back').onclick = () => history.back();

function renderLines() {
  els = song.lines.map((l, i) => {
    const d = document.createElement('div');
    d.className = 'ln'; d.hidden = !l.w.length;
    for (const w of l.w) {
      const x = document.createElement('div'), r = document.createElement('i'), o = document.createElement('span');
      const fixed = song.fix[w.s];
      x.className = 'w' + (w.unknown && !fixed ? ' unknown' : '');
      r.textContent = fixed || w.r || '\u00a0'; r.lang = 'ja-Latn';
      o.textContent = w.s; o.lang = 'ja';
      x.append(r, o); x.onclick = e => { if (editing) { e.stopPropagation(); if (w.r) editWord(w); } };
      d.append(x);
    }
    d.onclick = () => { if (!editing) tapLine(i); };
    return d;
  });
  $('lyrics').replaceChildren(...els);
  if (idx >= 0) paint(idx, false);
}

function paint(i, scroll = true) {
  idx = i;
  els.forEach((e, n) => { e.classList.toggle('on', n === i); e.classList.toggle('past', n < i); });
  if (scroll) center(i < 0 ? firstLine() : i);
}
function center(i) {
  if (Date.now() < holdScroll || editing) return;
  const box = $('lyrics'), e = els[i];
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  box.scrollTo({ top: e.offsetTop - box.clientHeight * 0.36, behavior: calm ? 'auto' : 'smooth' });
}
for (const ev of ['touchmove', 'wheel']) $('lyrics').addEventListener(ev, () => { holdScroll = Date.now() + 4000; }, { passive: true });

function tapLine(i) {
  holdScroll = 0;
  if (timed()) { seek(song.lines[i].t); clock.on = true; keepAwake(); if (Mic.listening) stopListening(); }
  earNote(`點歌詞 第 ${i + 1} 行，歌詞時間 ${song.lines[i].t ?? '-'}`);
  paint(i); ui();
}

function reset() {
  clock.on = false; seek(0); holdScroll = 0; paint(-1); if (Mic.listening) stopListening(); ui(); earNote('重來');
}

function nextSingable(from) { for (let i = from + 1; i < song.lines.length; i++) if (singable(i)) return i; return -1; }

function tick() {
  if (!timed() || !clock.on) return;
  const p = pos() + LEAD;
  let i = -1;
  for (let n = 0; n < song.lines.length && song.lines[n].t <= p; n++) if (singable(n)) i = n;
  if (i !== idx) paint(i);
  ui();
}

function ui() {
  let hint = '', play;
  if (!timed()) {
    play = idx < 0 ? '開始' : nextSingable(idx) < 0 ? '唱完了' : '下一句';
    hint = '這份歌詞沒有時間軸，唱完一句按一下';
  } else if (!clock.on) {
    play = pos() > 0 ? '繼續' : '第一句開唱時按這裡';
    hint = pos() > 0 ? '已暫停' : '從前奏開始等，唱第一句的瞬間按下';
  } else {
    play = '暫停';
    const n = nextSingable(idx), gap = n < 0 ? 0 : (song.lines[n].t - pos()) / song.rate;
    const long = n >= 0 && (idx < 0 || song.lines[n].t - song.lines[idx].t > 8);
    hint = n < 0 ? '最後一句' : long && gap > 0 ? `下一句還有 ${Math.ceil(gap)} 秒` : '對不上時，點正在唱的那一句';
  }
  $('earGo').hidden = !(hasRef && timed() && !clock.on && pos() <= 0);
  $('earGo').textContent = Mic.listening ? '停止聽' : '聽音開始';
  if (Mic.listening) hint = '歌開始播就會自動起跑，也可以自己按';
  if (editing) hint = '點要修改的字';
  if ($('play').textContent !== play) $('play').textContent = play;
  if ($('hint').textContent !== hint) $('hint').textContent = hint;
}

$('play').onclick = () => {
  holdScroll = 0;
  if (!timed()) { keepAwake(); const n = nextSingable(idx); if (n >= 0) paint(n); return ui(); }
  if (clock.on) { clock.pos = pos(); clock.on = false; releaseWake(); earNote('暫停'); return ui(); }
  if (pos() <= 0) return tapLine(firstLine());
  seek(clock.pos); clock.on = true; keepAwake(); if (Mic.listening) stopListening(); ui(); earNote('繼續');
};
$('restart').onclick = () => { releaseWake(); reset(); };
$('tune').onclick = e => { const n = e.target.dataset.nudge; if (n) { seek(Math.max(0, pos() + +n)); holdScroll = 0; earNote(`微調 ${n} 秒`); tick(); } };
for (let r = 80; r <= 120; r += 2) $('rate').add(new Option(r + '%', String(r / 100)));
$('rate').onchange = e => { seek(pos()); song.rate = +e.target.value; store.save(song); };

const SIZES = ['1.7rem', '2.1rem', '2.6rem', '1.35rem'];
function setSize(v) { document.documentElement.style.setProperty('--fs', v); }
let size = 0;
try { size = +localStorage.getItem('ktv-size') || 0; } catch { /* 無痕模式 */ }
setSize(SIZES[size]);
$('size').onclick = () => { size = (size + 1) % SIZES.length; setSize(SIZES[size]); try { localStorage.setItem('ktv-size', size); } catch { /* 無痕模式 */ } center(Math.max(idx, firstLine())); };

// ---------- 修改拼音 ----------
function setEdit(v) { editing = v; $('edit').setAttribute('aria-pressed', v); $('edit').textContent = v ? '完成' : '改拼音'; $('lyrics').classList.toggle('editing', v); }
$('edit').onclick = () => { setEdit(!editing); ui(); };
function editWord(w) {
  $('dWord').textContent = w.s; $('dInput').value = song.fix[w.s] || w.r;
  $('dlg').returnValue = '';
  $('dlg').onclose = () => {
    if ($('dlg').returnValue !== 'ok') return;
    const v = $('dInput').value.trim();
    if (v && v !== w.r) song.fix[w.s] = v; else delete song.fix[w.s];
    store.save(song); renderLines();
  };
  $('dlg').showModal(); $('dInput').select();
}
// Enter 要等於「儲存」，不是表單裡的第一顆按鈕（取消）
$('dInput').onkeydown = e => { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); $('dlg').close('ok'); } };

// ---------- 螢幕不休眠、離線 ----------
async function keepAwake() {
  if (wake || !navigator.wakeLock) return;
  try {
    wake = await navigator.wakeLock.request('screen');
    wake.addEventListener('release', () => { wake = null; });
  } catch { wake = null; }
}
function releaseWake() { wake?.release(); wake = null; }
document.addEventListener('visibilitychange', () => { if (!document.hidden && !$('player').hidden && (clock.on || !timed())) keepAwake(); });
const warm = () => tokenizer().catch(() => {});      // 先備好字典；等離線功能接手後再抓，才會存起來
if ('serviceWorker' in navigator) {
  if (navigator.serviceWorker.controller) warm(); else navigator.serviceWorker.addEventListener('controllerchange', warm, { once: true });
  navigator.serviceWorker.register('sw.js').catch(warm);
} else warm();

if (history.state?.player) history.replaceState(null, '');
renderRecent();
