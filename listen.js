// 聽音對齊的核心：聲音 → 每格 12 個音名的強度 → 跟匯入的 mp3 比對位置。
// 同一份檔案給網頁的 Worker 與 node 測試使用。
(function (root) {
  const SR = 11025, N = 4096, HOP = 1024, FPS = SR / HOP;

  const hann = Float32Array.from({ length: N }, (_, i) => 0.5 - 0.5 * Math.cos(2 * Math.PI * i / N));
  const COS = Float32Array.from({ length: N / 2 }, (_, i) => Math.cos(2 * Math.PI * i / N));
  const SIN = Float32Array.from({ length: N / 2 }, (_, i) => -Math.sin(2 * Math.PI * i / N));
  const REV = new Uint16Array(N);
  for (let i = 0; i < N; i++) REV[i] = (REV[i >> 1] >> 1) | (i & 1 ? N >> 1 : 0);
  const re = new Float32Array(N), im = new Float32Array(N);

  function fft() {
    for (let size = 2; size <= N; size *= 2) {
      const half = size / 2, step = N / size;
      for (let i = 0; i < N; i += size) for (let j = 0; j < half; j++) {
        const a = i + j, b = a + half, c = COS[j * step], s = SIN[j * step];
        const x = re[b] * c - im[b] * s, y = re[b] * s + im[b] * c;
        re[b] = re[a] - x; im[b] = im[a] - y; re[a] += x; im[a] += y;
      }
    }
  }

  // 每個頻率屬於哪個音名
  const LO = Math.ceil(100 * N / SR), HI = Math.floor(4000 * N / SR);
  const PC = new Float32Array(HI + 1);
  for (let b = LO; b <= HI; b++) PC[b] = ((12 * Math.log2(b * SR / N / 440) + 69) % 12 + 12) % 12;

  function chroma(buf, at) {
    for (let i = 0; i < N; i++) { re[REV[i]] = buf[at + i] * hann[i]; }
    im.fill(0); fft();
    const out = new Float32Array(12);
    for (let b = LO; b <= HI; b++) {
      const p = re[b] * re[b] + im[b] * im[b], k = Math.floor(PC[b]), f = PC[b] - k;
      if (f < 0.5) out[k] += p * (1 - 2 * f); else out[(k + 1) % 12] += p * (2 * f - 1);
    }
    return out;
  }

  // 壓縮大小聲、去掉平均、長度變 1，讓音量與均勻的噪音不影響比對
  function finalize(frames) {
    const all = Float32Array.from(frames.flatMap(f => [...f])).sort();
    const med = all[all.length >> 1] * 10 + 1e-9, out = new Float32Array(frames.length * 12);
    frames.forEach((f, i) => {
      let mean = 0, norm = 0;
      for (let c = 0; c < 12; c++) mean += out[i * 12 + c] = Math.log1p(20 * f[c] / med);
      mean /= 12;
      for (let c = 0; c < 12; c++) { out[i * 12 + c] -= mean; norm += out[i * 12 + c] ** 2; }
      norm = Math.sqrt(norm) + 1e-6;
      for (let c = 0; c < 12; c++) out[i * 12 + c] /= norm;
    });
    return out;
  }

  // 第 i 格的中心時間 = (i*HOP + N/2)/SR
  function analyze(samples) {
    const frames = [];
    for (let at = 0; at + N <= samples.length; at += HOP) frames.push(chroma(samples, at));
    return finalize(frames);
  }

  // 收麥克風的聲音，留最近 40 秒
  class Ear {
    constructor(seconds = 40) { this.max = Math.round(seconds * FPS); this.reset(); }
    reset() { this.frames = []; this.buf = new Float32Array(0); }
    push(x) {
      const b = new Float32Array(this.buf.length + x.length);
      b.set(this.buf); b.set(x, this.buf.length);
      let at = 0;
      for (; at + N <= b.length; at += HOP) this.frames.push(chroma(b, at));
      this.buf = b.slice(at);
      if (this.frames.length > this.max) this.frames.splice(0, this.frames.length - this.max);
    }
    get seconds() { return this.frames.length / FPS; }
    // 最後一格的中心，距離「現在」多久
    get lag() { return (this.buf.length + HOP - N / 2) / SR; }
  }

  const RATES = [0.96, 0.98, 1, 1.02, 1.04];
  const LENGTHS = [8, 12, 16, 22, 30, 40];          // 同時試幾種長度：短的反應快，長的比較準
  const need = sec => sec <= 12 ? 0.08 : 0.06;       // 第一名要贏其他位置多少才算有把握

  // 只負責找出「歌現在播到第幾秒」，找到一次就結束
  class Starter {
    constructor(ref, until) { this.ref = ref; this.n = ref.length / 12; this.until = until; this.last = null; this.heard = 0; }

    // heard：到目前為止總共聽了幾秒（用來確認前後兩次答案一致）
    step(ear, heard) {
      let top = null;
      for (const sec of LENGTHS) {
        if (sec > ear.seconds) break;
        const r = this.find(ear.frames.slice(-Math.round(sec * FPS)));
        const sure = r.margin / need(sec);
        if (!top || sure > top.sure) top = { ...r, sure, sec };
      }
      if (!top) return { state: 'wait' };
      const pos = (top.end * HOP + N / 2) / SR + ear.lag, zero = pos - heard;
      if (top.sure < 1) { this.last = null; return { state: 'listening', pos, ...top }; }
      const agree = this.last !== null && Math.abs(zero - this.last) < 0.4;
      this.last = zero;
      return { state: agree ? 'found' : 'checking', pos, ...top };
    }

    find(frames) {
      const win = finalize(frames), m = frames.length, { ref, n } = this, M = 2;
      const lo = Math.floor(m * 0.9), P = Math.max(1, Math.min(n - 1, Math.round(this.until * FPS)) - lo);
      const best = new Float64Array(P).fill(-1), dot = new Float64Array(12);
      for (const rate of RATES) for (let p = 0; p < P; p++) {
        dot.fill(0);
        let used = 0;
        for (let i = m - 1; i >= 0; i -= M) {
          const j = Math.round(lo + p - (m - 1 - i) * rate);
          if (j < 0) break;
          used++;
          for (let k = 0; k < 12; k++) {
            let s = 0;
            for (let c = 0; c < 12; c++) s += win[i * 12 + c] * ref[j * 12 + (c + k) % 12];
            dot[k] += s;
          }
        }
        for (let k = 0; k < 12; k++) if (dot[k] / used > best[p]) best[p] = dot[k] / used;
      }
      let b = 0; for (let p = 1; p < P; p++) if (best[p] > best[b]) b = p;
      let other = -1; for (let p = 0; p < P; p++) if (Math.abs(p - b) > FPS && best[p] > other) other = best[p];
      return { end: lo + b, score: best[b], margin: best[b] - other };
    }
  }

  const api = { SR, FPS, analyze, Ear, Starter };
  if (typeof module !== 'undefined') { module.exports = api; return; }
  if (typeof WorkerGlobalScope === 'undefined') return;

  // ---- Worker：主畫面傳聲音進來，這裡算，不卡住歌詞捲動 ----
  let starter = null, heard = 0; const ear = new Ear();
  root.onmessage = ({ data: d }) => {
    if (d.type === 'analyze') { const ref = analyze(d.samples); root.postMessage({ type: 'ref', ref }, [ref.buffer]); }
    else if (d.type === 'start') { starter = new Starter(d.ref, d.until); ear.reset(); heard = 0; }
    else if (d.type === 'audio') { ear.push(d.samples); heard += d.samples.length / SR; }
    else if (d.type === 'step' && starter) root.postMessage({ type: 'result', at: d.at, run: d.run, ...starter.step(ear, heard) });
  };
})(typeof self !== 'undefined' ? self : this);
