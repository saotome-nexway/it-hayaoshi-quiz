// questions.js の形式チェック。使い方: node scripts/validate.mjs
// 問題を追加・修正したら必ず実行する。エラーがあれば終了コード1で止まる。
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const src = readFileSync(new URL('../questions.js', import.meta.url), 'utf8');
const ctx = { window: {} };
vm.runInNewContext(src, ctx, { filename: 'questions.js' });
const { FIELDS, TEXT_Q, FIG_Q } = ctx.window;

const errors = [];
const err = (where, msg) => errors.push(`${where}: ${msg}`);
const str = v => typeof v === 'string' && v.trim() !== '';

// 分類
const genres = new Map();
if (!Array.isArray(FIELDS)) err('FIELDS', '配列ではありません');
for (const f of FIELDS || []) for (const d of f.d) for (const [id, name] of d.m) {
  if (genres.has(id)) err('FIELDS', `中分類ID「${id}」が重複しています`);
  genres.set(id, `${f.n} › ${d.n} › ${name}`);
}

// 文字パネルで入力する文字列（index.html の norm と同じ）。12文字を超えるか読点を含むと4択になる
const norm = s => String(s).replace(/（[^）]*）/g, "").replace(/\s/g, "");
const panelOk = s => { const a = [...norm(s)]; return a.length > 0 && a.length <= 12 && !/[、。]/.test(a.join("")); };
const choiceOnly = [];

// かんたんの印（1 か 0、省略可）。印つきは4択モードでも文字パネルで出すので、入力できる正解でなければならない
const easyCount = {};
const easyTotal = {};
function easyCheck(where, g, c, ez) {
  easyTotal[g] = (easyTotal[g] || 0) + (ez == null ? 0 : 1);
  if (ez == null || ez === 0) return;
  if (ez !== 1) return err(where, `かんたんの印は 1 か 0 にしてください: ${ez}`);
  easyCount[g] = (easyCount[g] || 0) + 1;
  if (Array.isArray(c) && str(c[0]) && !panelOk(c[0])) err(where, `正解「${c[0]}」は文字パネルで入力できないので、かんたんの印はつけられません`);
}

// 試験区分: その知識が出題範囲に入る一番下の試験
const LEVELS = { IP: 'ITパスポート', FE: '基本情報', AP: '応用情報' };
const lvCount = {};
function lvCheck(where, g, lv) {
  if (!(lv in LEVELS)) return err(where, `試験区分は ${Object.keys(LEVELS).join(' / ')} のどれかにしてください: ${lv}`);
  (lvCount[g] ??= { IP: 0, FE: 0, AP: 0 })[lv]++;
}

const FIG_TYPES = new Set(['ly', 'fl', 'tb', 'mx', 'v', 'venn', 'gr']);
const seen = new Map();

function common(where, g, q, c, e, u) {
  if (!genres.has(g)) err(where, `中分類ID「${g}」は FIELDS にありません`);
  if (!str(q)) err(where, '問題文が空です');
  if (!Array.isArray(c) || c.length !== 4) err(where, '選択肢はちょうど4つにしてください（先頭が正解）');
  else {
    if (!c.every(str)) err(where, '空の選択肢があります');
    if (new Set(c.map(s => String(s).trim())).size !== 4) err(where, '選択肢が重複しています');
  }
  if (!str(e)) err(where, '解説が空です');
  if (u != null && !(typeof u === 'number' && u > 0 && u <= 1)) err(where, `u（答えが決まる位置）は 0〜1 の数にしてください: ${u}`);
  const key = `${String(q).trim()}｜${Array.isArray(c) ? c[0] : ''}`;
  if (seen.has(key)) err(where, `同じ問題が ${seen.get(key)} にもあります`);
  else seen.set(key, where);
  if (Array.isArray(c) && str(c[0])) {
    if (!str(norm(c[0]))) err(where, `正解「${c[0]}」から（）の補足を除くと空になります`);
    else if (!panelOk(c[0])) choiceOnly.push(`${where} → ${c[0]}`);
  }
}

(TEXT_Q || []).forEach((row, i) => {
  const where = `TEXT_Q[${i}] ${Array.isArray(row) ? String(row[2]).slice(0, 24) : ''}`;
  if (!Array.isArray(row) || row.length < 5 || row.length > 7) return err(where, '[中分類, 試験区分, 問題文, [正解,誤答,誤答,誤答], 解説, u?, かんたん?] の形にしてください');
  const [g, lv, q, c, e, u, ez] = row;
  lvCheck(where, g, lv);
  if (row.length === 7 && u == null) err(where, 'かんたんの印をつけるときは、5番目の u も書いてください');
  common(where, g, q, c, e, u);
  easyCheck(where, g, c, ez);
});

(FIG_Q || []).forEach((x, i) => {
  const where = `FIG_Q[${i}] ${String(x?.q).slice(0, 24)}`;
  if (!x || typeof x !== 'object') return err(where, 'オブジェクトではありません');
  common(where, x.g, x.q, x.c, x.e, x.u);
  easyCheck(where, x.g, x.c, x.easy);
  lvCheck(where, x.g, x.lv);
  if (!x.fig || !FIG_TYPES.has(x.fig.t)) err(where, `fig.t は ${[...FIG_TYPES].join(' / ')} のどれかにしてください`);
  const blanks = (JSON.stringify(x.fig).match(/\{\?\}/g) || []).length;
  if (blanks > 1) err(where, `図の中の空欄 {?} は1つまでにしてください（今は${blanks}個）。図全体について問う場合は0個でよい`);
  if (x.fig?.t === 'gr') {
    const n = x.fig.n?.length || 0;
    for (const ed of x.fig.e || []) if (!(ed[0] < n && ed[1] < n)) err(where, `存在しないノードを指す辺があります: ${JSON.stringify(ed)}`);
  }
});

// 集計
const count = {};
for (const [g] of TEXT_Q || []) count[g] = (count[g] || 0) + 1;
for (const { g } of FIG_Q || []) count[g] = (count[g] || 0) + 1;
const sum = o => Object.values(o).reduce((a, b) => a + b, 0);
console.log(`文字の問題 ${TEXT_Q?.length ?? 0}問 / 図の問題 ${FIG_Q?.length ?? 0}問 / かんたんの印 ${sum(easyCount)}問（印の判定済み ${sum(easyTotal)}問）`);
console.log(`  問題数 かんたん 判定済み   IP   FE   AP`);
for (const [id, path] of genres) { const L = lvCount[id] || {}; console.log(`  ${String(count[id] || 0).padStart(5)} ${String(easyCount[id] || 0).padStart(7)} ${String(easyTotal[id] || 0).padStart(7)} ${['IP', 'FE', 'AP'].map(k => String(L[k] || 0).padStart(4)).join(' ')}  ${id.padEnd(6)} ${path}`); }

if (choiceOnly.length) {
  console.log(`\n文字パネルで入力できず4択になる問題 ${choiceOnly.length}問（正解を12文字以内に言い換えられるなら直す）`);
  for (const s of choiceOnly) console.log("  - " + s);
}

if (errors.length) {
  console.error(`\nエラー ${errors.length}件`);
  for (const e of errors) console.error('  - ' + e);
  process.exit(1);
}
console.log('\nOK');
