const assert = require('assert');
const path = require('path');
const { kanaToRomaji, toWords, parseLyrics } = require('./public/romaji.js');
const kuromoji = require('./public/vendor/kuromoji.js');
for (const [k, r] of [['がっこう', 'gakkou'], ['マッチ', 'matchi'], ['しんよう', "shin'you"], ['ラーメン', 'raamen'], ['きょう', 'kyou'], ['ファイト', 'faito'], ['ヴァイオリン', 'vaiorin'], ['ジェット', 'jetto']])
  assert.equal(kanaToRomaji(k), r);
assert.deepEqual(parseLyrics('[ar:x]\n[00:02.50][00:10.00]あ\n[00:05.00]い').map(l => [l.t, l.text]), [[2.5, 'あ'], [5, 'い'], [10, 'あ']]);
assert.deepEqual(parseLyrics('あ\n\nい').map(l => l.t), [null, null]);
{
  const { fixTiming } = require('./public/romaji.js');
  const l = fixTiming('lrc42411512', Array.from({ length: 64 }, (_, i) => ({ t: 28 + i * 4, i })));
  assert.deepEqual([l.length, l[23].i, l[24].i, l[39].i, l[40].i, l.at(-1).i], [48, 23, 24, 39, 56, 63]);
  assert(Math.abs(l[24].t - (124 - 13.8)) < 1e-9 && Math.abs(l[40].t - (252 - 69.5)) < 1e-9 && l[0].t === 28);
  assert.equal(fixTiming('x', l), l);
}
// node 版的字典載入器不在瀏覽器套件裡，用 fetch/XHR 的替身讀本機檔
const fs = require('fs');
global.XMLHttpRequest = class {
  open(_, url) { this.url = url; }
  send() { const b = fs.readFileSync(this.url); this.status = 200; this.response = b.buffer.slice(b.byteOffset, b.byteOffset + b.length); this.onload(); }
};
kuromoji.builder({ dicPath: path.posix.join(__dirname.replace(/\\/g, '/'), 'public/vendor/dict/') }).build((e, tk) => {
  if (e) throw e;
  for (const [s, r] of [
    ['今日は学校へ行った', 'kyou wa gakkou e itta'],
    ['私は歌を歌っている', 'watashi wa uta o utatte iru'],
    ['こんにちは、東京！', 'konnichiwa toukyou'],
    ['逝く前に', 'iku mae ni'],
    ['1つ', 'hitotsu'],
    ['惨忍', 'zannin'],
    ['嫌い嫌い', 'kirai kirai'],
    ['パッハハ', 'pahaha'],
    ['食べなかった', 'tabenakatta'],
    ['Hello 世界', 'Hello sekai'],
  ]) assert.equal(toWords(tk.tokenize(s)).map(w => w.r).filter(Boolean).join(' '), r);
  console.log('all tests passed');
});

// 聽音對齊：用合成的和弦進行，確認認得出位置、升 key 也行、放錯歌不起跑
{
  const { SR, analyze, Ear, Starter } = require('./public/listen.js');
  const make = (seed, key, n = 70) => {
    const y = new Float32Array(n * SR);
    let r = seed; const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
    for (let b = 0; b < n * 2; b++) { const f = [0, 1, 2].map(() => 220 * 2 ** ((Math.floor(rnd() * 24) + key) / 12)); for (let i = 0; i < SR / 2; i++) for (const h of f) y[b * (SR >> 1) + i] += Math.sin(2 * Math.PI * h * i / SR) / 3; }
    return y;
  };
  const ref = analyze(make(7, 0));
  const run = (y, pre) => { const ear = new Ear(), t = new Starter(ref, 60); ear.push(Float32Array.from({ length: pre * SR }, () => Math.random() * 0.1)); for (let s = 0; s < 40; s += 2) { ear.push(y.subarray(s * SR, (s + 2) * SR)); const r = t.step(ear, pre + s + 2); if (r.state === 'found') return { err: r.pos - (s + 2), at: s + 2 }; } return null; };
  for (const [key, pre] of [[0, 0], [2, 5], [-4, 12]]) { const r = run(make(7, key), pre); assert(r && Math.abs(r.err) < 0.15 && r.at <= 16, `key ${key}: ${JSON.stringify(r)}`); }
  assert.equal(run(make(99, 0), 3), null, '放錯歌不能起跑');
}
