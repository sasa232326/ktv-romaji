'use strict';
// 聽音開始（實驗）與錄音的畫面。比對計算在 listen.js 的 Worker 裡。
const Mic = { stream: null, ctx: null, listening: false, run: 0, timer: 0, got: 0, level: 0, rec: null, file: null, notes: [] };
const earSay = m => { $('earState').textContent = m; };
const earBar = m => { $('ear').textContent = m; $('ear').hidden = !m; };

// ---------- 參考特徵存在 IndexedDB（每首約 110 KB，不存音檔） ----------
const refs = {
  run(mode, f) {
    return new Promise((ok, no) => {
      const o = indexedDB.open('ktv-refs', 1);
      o.onupgradeneeded = () => o.result.createObjectStore('refs');
      o.onerror = () => no(o.error);
      o.onsuccess = () => {
        const tx = o.result.transaction('refs', mode), r = f(tx.objectStore('refs'));
        tx.oncomplete = () => { o.result.close(); ok(r.result); };
        tx.onerror = tx.onabort = () => { o.result.close(); no(tx.error); };
      };
    });
  },
  get(id) { return this.run('readonly', s => s.get(id)).catch(() => null); },
  put(id, v) { return this.run('readwrite', s => s.put(v, id)); },
  del(id) { return this.run('readwrite', s => s.delete(id)).catch(() => {}); },
};

let worker, onRef, hasRef = false;
function brain() {
  if (!worker) {
    worker = new Worker('listen.js');
    worker.onmessage = ({ data: d }) => d.type === 'ref' ? onRef?.(d.ref) : onResult(d);
  }
  return worker;
}

// ---------- 匯入 mp3 ----------
async function importAudio(file) {
  const s = song;
  earSay('分析音檔中…'); $('earFile').disabled = true;
  try {
    const a = await new OfflineAudioContext(1, 1, 11025).decodeAudioData(await file.arrayBuffer());
    if (a.duration < 30 || a.duration > 900) { earSay('音檔長度要在 30 秒到 15 分鐘之間。'); return; }
    const mono = new Float32Array(a.length);
    for (let c = 0; c < a.numberOfChannels; c++) { const x = a.getChannelData(c); for (let i = 0; i < x.length; i++) mono[i] += x[i] / a.numberOfChannels; }
    const ref = await new Promise(ok => { onRef = ok; brain().postMessage({ type: 'analyze', samples: mono }, [mono.buffer]); });
    await refs.put(s.id, { ref, name: file.name, dur: a.duration });
    if (song === s) { if (Mic.listening) stopListening(); await showEar(); }
  } catch { earSay('這個檔案讀不出來。請換一個 mp3 或 m4a 再試。'); }
  finally { $('earFile').disabled = false; $('earFile').value = ''; }
}

async function showEar() {
  const r = await refs.get(song.id);
  const has = timed() && r;
  hasRef = !!has; ui();
  $('earPick').hidden = !timed();
  $('earPickText').textContent = r ? '換一個音檔' : '匯入這首歌的 mp3';
  $('earRec').textContent = Mic.rec ? '停止錄音' : '開始錄音';
  $('earSave').hidden = !Mic.file;
  const last = song.lines.findLast(l => l.w.length).t;
  earSay(!timed() ? '這份歌詞沒有時間軸，不能聽音開始，但可以錄音。'
    : !r ? '先匯入這首歌的原曲。音檔只在手機裡分析，不會上傳。'
    : `已匯入：${r.name}（${mmss(r.dur)}）。關閉這裡，在歌快開始時按「聽音開始」` + (r.dur < last - 2 ? `。注意：歌詞比音檔長 ${Math.round(last - r.dur)} 秒，可能是別的版本，後半段會對不上。` : ''));
}

// ---------- 麥克風 ----------
async function openMic() {
  if (Mic.stream) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.AudioWorkletNode) throw new Error('unsupported');
  const ctx = new AudioContext();                    // iPhone：一定要在按下按鈕的當下建立，中間不能先等別的事
  ctx.resume().catch(() => {});
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    Mic.ctx = ctx; Mic.stream = stream;
    if (ctx.state !== 'running') ctx.resume().catch(() => {});
    await ctx.audioWorklet.addModule('mic-worklet.js');
    const low = [0, 1].map(() => new BiquadFilterNode(ctx, { type: 'lowpass', frequency: 4500 }));
    const tap = new AudioWorkletNode(ctx, 'mic', { numberOfOutputs: 1, channelCount: 1, channelCountMode: 'explicit' });
    const mute = new GainNode(ctx, { gain: 0 });       // 接到輸出才會持續運作，但不發出聲音
    ctx.createMediaStreamSource(stream).connect(low[0]).connect(low[1]).connect(tap).connect(mute).connect(ctx.destination);
    const step = ctx.sampleRate / 11025; let at = 0, prev = 0;
    tap.port.onmessage = ({ data: x }) => {
      if (!Mic.listening) { at = 0; return; }
      let e = 0; for (const v of x) e += v * v;
      Mic.got++; Mic.level = Mic.level * 0.9 + e / x.length * 0.1;
      const out = [];
      for (; at < x.length; at += step) { const i = Math.floor(at), f = at - i, a = i ? x[i - 1] : prev; out.push(a + (x[i] - a) * f); }
      at -= x.length; prev = x[x.length - 1];
      const s = Float32Array.from(out); brain().postMessage({ type: 'audio', samples: s }, [s.buffer]);
    };
    stream.getAudioTracks()[0].onended = () => { stopListening(); stopRecording(); closeMic(); earBar('麥克風中斷了，請重新開始聽音'); };
  } catch (e) { Mic.stream ? closeMic() : ctx.close(); throw e; }
}
function closeMic(force) {
  if (!force && (Mic.listening || Mic.rec)) return;
  Mic.stream?.getTracks().forEach(t => { t.onended = null; t.stop(); });
  Mic.ctx?.close(); Mic.stream = Mic.ctx = null;
}
const micError = e => earSay(e.name === 'NotAllowedError' ? '沒有麥克風權限。請到瀏覽器設定允許這個網站使用麥克風。'
  : e.message === 'ref' ? '找不到匯入的音檔，請重新匯入。' : e.message === 'unsupported' ? '這個瀏覽器不能用麥克風。請用 HTTPS 網址，並更新瀏覽器。' : '麥克風打不開。請關掉其他正在用麥克風的 App 再試。');

// ---------- 聽音開始：認出歌曲位置就起跑，然後關掉麥克風，之後不再校正 ----------
const GIVE_UP = 90;
async function startListening() {
  const s = song, run = ++Mic.run;
  Mic.listening = true; Mic.got = Mic.level = 0;
  earBar('聽音：準備麥克風'); ui(); keepAwake();
  let r;
  try { const mic = openMic(); [r] = await Promise.all([refs.get(s.id), mic]); if (!r) throw new Error('ref'); } catch (e) { stopListening(); $('earDlg').open || $('earDlg').showModal(); await showEar(); return micError(e); }
  if (run !== Mic.run) return closeMic();
  const first = song.lines[firstLine()].t;
  brain().postMessage({ type: 'start', ref: r.ref, until: Math.max(75, first + 30) });
  earBar('聽音：等前奏…'); earNote('開始聽音');
  const began = Date.now();
  Mic.timer = setInterval(() => {
    if (!Mic.got && Date.now() - began > 4000) { earNote(`沒收到聲音 ${Mic.ctx?.state}`); stopListening(); return earBar('沒收到麥克風的聲音，請再按一次「聽音開始」'); }
    if (Date.now() - began > GIVE_UP * 1000) { earNote('90 秒沒認出來'); stopListening(); return earBar('沒認出來，請在第一句開唱時按藍色按鈕'); }
    brain().postMessage({ type: 'step', at: Date.now(), run });
  }, 1500);
}
function stopListening() {
  clearInterval(Mic.timer); Mic.listening = false; Mic.run++; earBar(''); closeMic(); ui();
}
function onResult(d) {
  if (d.run !== Mic.run || !Mic.listening) return;
  const db = Math.round(10 * Math.log10(Mic.level + 1e-12));
  earNote(`${d.state} 音量 ${db} dB` + (d.pos === undefined ? '' : ` 猜 ${d.pos.toFixed(1)} 秒 把握 ${d.sure.toFixed(2)} 長度 ${d.sec}`));
  if (d.state !== 'found' && d.state !== 'checking' && db < -60) return earBar('聽音：聲音很小，手機靠近喇叭一點');
  if (d.state !== 'found') return earBar({ wait: '聽音：收音中…', listening: '聽音：還在認…', checking: '聽音：好像認出來了，再確認一下' }[d.state]);
  stopListening();
  seek(Math.max(0, d.pos + (Date.now() - d.at) / 1000)); clock.on = true; holdScroll = 0; keepAwake(); tick(); ui();
  earNote(`聽音起跑 歌詞位置 ${pos().toFixed(2)}`);
  earBar('聽到了，自動開始'); setTimeout(() => { if (!Mic.listening) earBar(''); }, 4000);
}

// ---------- 錄音（附上點歌詞的時間，之後測準確度用） ----------
const recTime = () => Mic.rec ? ((Date.now() - Mic.rec.began) / 1000).toFixed(2) : '-';
function earNote(text) { if (Mic.rec) Mic.notes.push(`${recTime()} ${text}`); }
async function startRecording() {
  try {
    await openMic();
    const type = ['audio/webm;codecs=opus', 'audio/mp4'].find(t => MediaRecorder.isTypeSupported(t));
    const r = new MediaRecorder(Mic.stream, { ...(type && { mimeType: type }), audioBitsPerSecond: 128000 }), parts = [], title = song.title;
    r.ondataavailable = e => e.data.size && parts.push(e.data);
    r.onstop = () => {
      const t = r.mimeType.split(';')[0], ext = t.includes('mp4') ? 'm4a' : 'webm';
      const base = `KTV-${title}-${new Date().toISOString().slice(0, 16).replace(/[T:]/g, '-')}`.replace(/[\\/:*?"<>|]/g, '_');
      Mic.file = [new File(parts, `${base}.${ext}`, { type: t }), new File([Mic.notes.join('\n')], `${base}.txt`, { type: 'text/plain' })];
      Mic.rec = null; closeMic();
      if (!$('player').hidden) showEar();
      $('homeSave').hidden = false;
    };
    r.began = Date.now(); Mic.rec = r; Mic.file = null; $('homeSave').hidden = true;
    Mic.notes = [`歌曲 ${title} (${song.id})`]; earNote(`歌詞位置 ${pos().toFixed(2)} ${clock.on ? '進行中' : '停止'}，${hasRef ? '已' : '沒有'}匯入 mp3，${Mic.listening ? '正在聽音' : '沒有在聽音'}`);
    r.start(1000); $('recDot').hidden = false; $('earDlg').close();
  } catch (e) { Mic.rec = null; closeMic(); micError(e); }
}
function stopRecording() { $('recDot').hidden = true; if (Mic.rec?.state === 'recording') Mic.rec.stop(); }
async function saveRecording() {
  const files = Mic.file; if (!files) return;
  if (matchMedia('(pointer:coarse)').matches && navigator.canShare?.({ files })) {
    try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  for (const f of files) {
    const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  }
}

function earClose() { if (Mic.listening) stopListening(); stopRecording(); if ($('earDlg').open) $('earDlg').close(); }

$('earBtn').onclick = () => { $('earDlg').showModal(); showEar(); };
$('earFile').onchange = e => { if (e.target.files[0]) importAudio(e.target.files[0]); };
$('earGo').onclick = () => { if (Mic.listening) stopListening(); else startListening(); };
$('earRec').onclick = () => { if (Mic.rec) stopRecording(); else startRecording(); };
$('earSave').onclick = $('homeSave').onclick = saveRecording;
$('earClose').onclick = () => $('earDlg').close();
