// 假名 → 羅馬拼音，以及把斷詞結果整理成「好唱的一個字一個字」。瀏覽器與 node 測試共用。
(function (root) {
  const T = {};
  const add = (kana, roma) => kana.split(' ').forEach((k, i) => { T[k] = roma.split(' ')[i]; });
  add('ア イ ウ エ オ カ キ ク ケ コ サ シ ス セ ソ タ チ ツ テ ト ナ ニ ヌ ネ ノ', 'a i u e o ka ki ku ke ko sa shi su se so ta chi tsu te to na ni nu ne no');
  add('ハ ヒ フ ヘ ホ マ ミ ム メ モ ヤ ユ ヨ ラ リ ル レ ロ ワ ヰ ヱ ヲ', 'ha hi fu he ho ma mi mu me mo ya yu yo ra ri ru re ro wa i e o');
  add('ガ ギ グ ゲ ゴ ザ ジ ズ ゼ ゾ ダ ヂ ヅ デ ド バ ビ ブ ベ ボ パ ピ プ ペ ポ ヴ', 'ga gi gu ge go za ji zu ze zo da ji zu de do ba bi bu be bo pa pi pu pe po vu');
  add('ァ ィ ゥ ェ ォ ャ ュ ョ ヮ', 'a i u e o ya yu yo wa');
  for (const [k, c] of Object.entries({ キ: 'ky', ギ: 'gy', シ: 'sh', ジ: 'j', チ: 'ch', ヂ: 'j', ニ: 'ny', ヒ: 'hy', ビ: 'by', ピ: 'py', ミ: 'my', リ: 'ry' }))
    for (const [s, v] of [['ャ', 'a'], ['ュ', 'u'], ['ョ', 'o'], ['ェ', 'e']]) T[k + s] = c + v;
  add('ファ フィ フェ フォ フュ ティ ディ トゥ ドゥ デュ テュ ウィ ウェ ウォ ヴァ ヴィ ヴェ ヴォ ツァ ツィ ツェ ツォ クァ クィ クェ クォ グァ イェ',
    'fa fi fe fo fyu ti di tu du dyu tyu wi we wo va vi ve vo tsa tsi tse tso kwa kwi kwe kwo gwa ye');

  const toKata = s => s.replace(/[ぁ-ゖ]/g, c => String.fromCharCode(c.charCodeAt(0) + 0x60));

  function kanaToRomaji(input) {
    const s = toKata(input);
    let out = '', double = false;
    for (let i = 0; i < s.length; i++) {
      const c = s[i];
      if (c === 'ッ') { double = true; continue; }
      if (c === 'ー') { const v = out.match(/[aiueo](?=[^aiueo]*$)/); if (v) out += v[0]; continue; }
      if (c === 'ン') { out += 'n'; double = false; if (/[アイウエオヤユヨ]/.test(s[i + 1] || '')) out += "'"; continue; }
      let r = T[s.substr(i, 2)];
      if (r) i++; else r = T[c] || c;
      if (double && /^[a-z]/.test(r) && !/^[aiueoh]/.test(r)) out += r.startsWith('ch') ? 't' : r[0];
      double = false;
      out += r;
    }
    return out;
  }

  const isKana = s => /^[ぁ-ゖァ-ヺー]+$/.test(s);

  function readingOf(t) {
    // 唱出來的讀法：助詞 は→wa、へ→e；こんにちは 之類字尾也一樣
    const p = t.pronunciation, r = t.reading;
    if (/^[逝行]/.test(t.surface_form) && t.pos === '動詞' && /^ユ/.test(r || '')) return 'イ' + r.slice(1);   // 字典給 ゆく，歌裡多半唱 いく
    if (t.pos === '助詞' && t.surface_form === 'は') return 'ワ';
    if (t.pos === '助詞' && t.surface_form === 'へ') return 'エ';
    if (r && p && r.endsWith('ハ') && p.endsWith('ワ')) return r.slice(0, -1) + 'ワ';
    if (r && r !== '*') return r;
    return isKana(t.surface_form) ? t.surface_form : null;
  }

  // 字典查不到、會被拆開唸錯的寫法：在這裡補
  const EXTRA = { 惨忍: 'ザンニン' };
  'ヒトツ フタツ ミッツ ヨッツ イツツ ムッツ ナナツ ヤッツ ココノツ'.split(' ').forEach((k, i) => { EXTRA[i + 1 + 'つ'] = EXTRA['１２３４５６７８９'[i] + 'つ'] = k; });

  // 先修正斷詞：補上 EXTRA 的詞；「嫌い嫌い」這種重複字第二次照第一次唸，避免連濁
  function fixTokens(tokens) {
    const out = [];
    for (let i = 0; i < tokens.length; i++) {
      const t = tokens[i], next = tokens[i + 1], s = t.surface_form;
      const pair = next && s + next.surface_form;
      if (pair && EXTRA[pair]) { out.push({ ...t, surface_form: pair, reading: EXTRA[pair], pronunciation: EXTRA[pair] }); i++; continue; }
      if (next && s === next.surface_form && s.length >= 2 && /[一-龯]/.test(s)) { out.push(t, t); i++; continue; }
      out.push(t);
    }
    return out;
  }

  function joins(prev, t) {
    if (!prev || prev === t) return false;
    if (/[っッ]$/.test(prev.surface_form) || prev.pos === '接頭詞') return true;
    const verbal = ['動詞', '形容詞', '助動詞'].includes(prev.pos);
    if (t.pos === '助動詞') return verbal;
    if (t.pos === '助詞') return verbal && /^(て|で|ば|ちゃ|じゃ|たり|だり)$/.test(t.surface_form);
    if (t.pos === '動詞') return t.pos_detail_1 === '接尾' || (t.pos_detail_1 === '非自立' && /^(て|で|ちゃ|じゃ|と|ど)/.test(t.surface_form));
    return t.pos === '名詞' && t.pos_detail_1 === '接尾';
  }

  // tokens → [{s: 原文, r: 羅馬拼音}]；r 為空代表標點，unknown 代表查不到讀音
  function toWords(tokens) {
    const words = [];
    let prev = null;
    for (const t of fixTokens(tokens)) {
      const s = t.surface_form;
      if (/^\s+$/.test(s)) { prev = null; continue; }
      const k = readingOf(t);
      if (!k || /[〇○●]/.test(s) || /^[\p{P}\p{S}]+$/u.test(s)) {
        if (/^[\p{P}\p{S}]+$/u.test(s) && !/[〇○●]/.test(s)) words.push({ s, r: '' });
        else if (/\p{Script=Latin}/u.test(s) && /^[\p{Script=Latin}\d'’.-]+$/u.test(s)) words.push({ s, r: s });
        else words.push({ s, r: s, unknown: true });
        prev = null;
        continue;
      }
      const last = words[words.length - 1];
      if (joins(prev, t)) { last.s += s; last.k += k; } else words.push({ s, k });
      prev = t;
    }
    return words.map(w => w.k ? { s: w.s, r: kanaToRomaji(w.k) } : w);
  }

  function parseLyrics(text) {
    const timed = [], plain = [];
    for (const raw of text.split(/\r?\n/)) {
      const tags = [...raw.matchAll(/\[(\d+):(\d+(?:[.:]\d+)?)\]/g)];
      const body = raw.replace(/\[[^\]]*\]/g, '').replace(/<\d+:[\d.]+>/g, '').trim();
      for (const m of tags) timed.push({ t: +m[1] * 60 + parseFloat(m[2].replace(':', '.')), text: body });
      if (!tags.length && body) plain.push({ t: null, text: body });
    }
    return timed.length ? timed.sort((a, b) => a.t - b.t) : plain;
  }

  // 歌詞庫時間軸有錯的歌：drop 是沒唱的句子（從 0 算起，含頭尾），shift 是 [從第幾句開始, 移動幾秒]
  const TIMING = {
    lrc42411512: { drop: [40, 55], shift: [[24, -13.8], [56, -69.5]] },   // Bad Apple!! / Ado：原本是較長版本的時間
  };
  function fixTiming(id, lines) {
    const f = TIMING[id];
    if (!f) return lines;
    return lines.map((l, i) => ({ ...l, t: l.t + (f.shift.findLast(([from]) => i >= from)?.[1] || 0) })).filter((_, i) => i < f.drop[0] || i > f.drop[1]);
  }

  const api = { kanaToRomaji, toWords, parseLyrics, fixTiming, TIMING };
  if (typeof module !== 'undefined') module.exports = api; else root.Romaji = api;
})(this);
