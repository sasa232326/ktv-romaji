const assert = require('assert');
const path = require('path');
const { kanaToRomaji, toWords, parseLyrics } = require('./public/romaji.js');
const kuromoji = require('./public/vendor/kuromoji.js');
for (const [k, r] of [['がっこう', 'gakkou'], ['マッチ', 'matchi'], ['しんよう', "shin'you"], ['ラーメン', 'raamen'], ['きょう', 'kyou'], ['ファイト', 'faito'], ['ヴァイオリン', 'vaiorin'], ['ジェット', 'jetto']])
  assert.equal(kanaToRomaji(k), r);
assert.deepEqual(parseLyrics('[ar:x]\n[00:02.50][00:10.00]あ\n[00:05.00]い').map(l => [l.t, l.text]), [[2.5, 'あ'], [5, 'い'], [10, 'あ']]);
assert.deepEqual(parseLyrics('あ\n\nい').map(l => l.t), [null, null]);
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
