// 美國 ICD-10-CM FY2027 / ICD-10-PCS 校驗獨立測試（Node ESM，不依賴任何套件）
// 執行：node tests/test_us_icd10.mjs   （任一失敗即 exit code 1）
import vm from 'node:vm';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(dir, f), 'utf8');

// 以 window = globalThis 的沙箱載入碼表與規則（IIFE 的 root 即 window）
const sandbox = {};
sandbox.window = sandbox;
vm.createContext(sandbox);
vm.runInContext(read('icd10cm_us_fy2027.js'), sandbox, { filename: 'icd10cm_us_fy2027.js' });
const rawTable = sandbox.ICD10CM_US_RAW; // 載入後 icd_rules 會把它設為 null，先留一份供全表不變式使用
vm.runInContext(read('icd_rules.js'), sandbox, { filename: 'icd_rules.js' });
const R = sandbox.IcdRules;
assert.ok(R && R.load(), 'IcdRules 載入失敗');

let pass = 0, fail = 0;
function t(name, fn) {
  try { fn(); pass++; console.log('PASS', name); }
  catch (e) { fail++; console.log('FAIL', name, '\n     ', String(e.message).split('\n')[0]); }
}
const has = (s, sub) => assert.ok(String(s).includes(sub), `訊息應含「${sub}」，實際：${s}`);

// ---- ICD-10-CM classify ----
t('I10 → valid（3 碼無子分類）', () => assert.equal(R.classify('I10').kind, 'valid'));
for (const c of ['E11', 'S52', 'H25.1']) {
  t(`${c} → not_leaf 且訊息含「最底層」`, () => { const r = R.classify(c); assert.equal(r.kind, 'not_leaf'); has(r.message, '最底層'); });
}
t('I60 → not_leaf', () => assert.equal(R.classify('I60').kind, 'not_leaf'));
for (const c of ['E11.9', 'H25.13', 'S52.501A', 'S00.91XA', 'T42.3X1A', 'S0091XA']) {
  t(`${c} → valid`, () => assert.equal(R.classify(c).kind, 'valid'));
}
t('normalize：S0091XA 與 S00.91XA 皆為 S00.91XA；I10 維持 3 碼', () => {
  assert.equal(R.normalize('S0091XA'), 'S00.91XA');
  assert.equal(R.normalize('S00.91XA'), 'S00.91XA');
  assert.equal(R.normalize('I10'), 'I10');
});
t('S52.501 → missing_7th，訊息含「第 7 碼」', () => { const r = R.classify('S52.501'); assert.equal(r.kind, 'missing_7th'); has(r.message, '第 7 碼'); });
t('S00.91 → missing_7th，訊息含「第 7 碼」與「X」', () => { const r = R.classify('S00.91'); assert.equal(r.kind, 'missing_7th'); has(r.message, '第 7 碼'); has(r.message, 'X'); });
t('T42.3X1 → missing_7th（6 碼缺第 7 碼，不需 X）', () => { const r = R.classify('T42.3X1'); assert.equal(r.kind, 'missing_7th'); assert.ok(!r.message.includes('佔位符')); });
t('S00.91A → missing_placeholder，suggestion = S00.91XA', () => {
  const r = R.classify('S00.91A'); assert.equal(r.kind, 'missing_placeholder'); assert.equal(r.suggestion, 'S00.91XA'); has(r.message, '漏補佔位符 X');
});
t('M48.40A → missing_placeholder，suggestion = M48.40XA', () => { const r = R.classify('M48.40A'); assert.equal(r.kind, 'missing_placeholder'); assert.equal(r.suggestion, 'M48.40XA'); });
t('T14.8A → missing_placeholder（補 2 個 X），suggestion = T14.8XXA', () => { const r = R.classify('T14.8A'); assert.equal(r.kind, 'missing_placeholder'); assert.equal(r.suggestion, 'T14.8XXA'); });
t('T42.31A → missing_placeholder，suggestion = T42.3X1A（X 不緊鄰第 7 碼）', () => {
  const r = R.classify('T42.31A'); assert.equal(r.kind, 'missing_placeholder'); assert.equal(r.suggestion, 'T42.3X1A');
  has(r.message, '漏補佔位符 X，第 7 碼必須落在第 7 位（應為 T42.3X1A）'); has(r.message, '依碼表推導，請確認');
});
t('優先序：S00.91A 的 suggestion 為 X 緊鄰第 7 碼者；alternatives 若有則為陣列且不含 suggestion', () => {
  const r = R.classify('S00.91A'); assert.equal(r.suggestion, 'S00.91XA');
  if (r.alternatives) { assert.ok(Array.isArray(r.alternatives)); assert.ok(!r.alternatives.includes(r.suggestion)); }
});
t('T07A → missing_placeholder（補 3 個 X），suggestion = T07.XXXA', () => { const r = R.classify('T07A'); assert.equal(r.kind, 'missing_placeholder'); assert.equal(r.suggestion, 'T07.XXXA'); });
t('E11.99A → unknown（各位置插 X 皆不存在）', () => { const r = R.classify('E11.99A'); assert.equal(r.kind, 'unknown'); assert.equal(r.suggestion, undefined); });
t('check T42.31A → block，options 第一位為 T42.3X1A', () => { const r = R.check({ code: 'T42.31A', title: '', evidence: '' }, ''); assert.equal(r.status, 'block'); assert.equal(r.issue, 'missing_placeholder'); assert.equal(r.options[0].code, 'T42.3X1A'); });
t('FY2027 新增 QA0.0101 → valid；QA0 → not_leaf', () => { assert.equal(R.classify('QA0.0101').kind, 'valid'); assert.equal(R.classify('QA0').kind, 'not_leaf'); });
t('Z99.999 → unknown，訊息含「CMS FY2027」', () => { const r = R.classify('Z99.999'); assert.equal(r.kind, 'unknown'); has(r.message, 'CMS FY2027'); });
for (const [c, why] of [['', '空白'], ['E11-9', '非英數'], ['E1', '長度 2'], ['E11.99999', '長度 8'], ['1234', '首字元非字母']]) {
  t(`格式：${JSON.stringify(c)}（${why}）→ format`, () => assert.equal(R.classify(c).kind, 'format'));
}

// ---- ICD-10-PCS ----
for (const c of ['4A02X4Z', '059Y3ZZ']) t(`PCS ${c} → valid`, () => assert.equal(R.classifyPcs(c).kind, 'valid'));
t('PCS 4A02X4（6 碼）→ format，訊息含「7 碼」', () => { const r = R.classifyPcs('4A02X4'); assert.equal(r.kind, 'format'); has(r.message, '7 碼'); has(r.message, '目前 6 碼'); });
t('PCS 4A02X4O（含 O）→ format，訊息含「O」', () => { const r = R.classifyPcs('4A02X4O'); assert.equal(r.kind, 'format'); has(r.message, 'O'); });
t('PCS 4A02X4I（含 I）→ format，訊息含「I」', () => { const r = R.classifyPcs('4A02X4I'); assert.equal(r.kind, 'format'); has(r.message, 'I'); });
t('PCS 4A02X4ZZ（8 碼）→ format，訊息含「目前 8 碼」', () => { const r = R.classifyPcs('4A02X4ZZ'); assert.equal(r.kind, 'format'); has(r.message, '目前 8 碼'); });
t('PCS 小寫 4a02x4z → 正規化為 4A02X4Z 且 valid', () => { const r = R.classifyPcs('4a02x4z'); assert.equal(r.kind, 'valid'); assert.equal(r.code, '4A02X4Z'); });
for (const c of ['4A02-X4Z', '4A02 X4Z', '4A02.X4Z', '４A02X4Z', '4A02X4Z;']) {
  t(`PCS ${JSON.stringify(c)} → format，訊息指出「含不合法字元」且不誤報長度`, () => {
    const r = R.classifyPcs(c); assert.equal(r.kind, 'format'); has(r.message, '含不合法字元'); assert.ok(!r.message.includes('長度'), r.message);
  });
}
t('PCS 前後空白與小寫 " 4a02x4z " → trim 後 valid', () => { const r = R.classifyPcs(' 4a02x4z '); assert.equal(r.kind, 'valid'); assert.equal(r.code, '4A02X4Z'); });
t('checkPcs block 項目：primary=false、selected=false、保留原 notes（附加）', () => {
  const r = R.checkPcs({ code: '4A02-X4Z', selected: true, primary: true, notes: ['原有備註'] });
  assert.equal(r.status, 'block'); assert.equal(r.selected, false); assert.equal(r.primary, false);
  assert.equal(r.notes[0], '原有備註'); has(r.notes.join(), '含不合法字元');
});
t('checkPcs 重複檢查不重複附加提示', () => { const a = R.checkPcs({ code: '4A02X4Z' }); assert.equal(R.checkPcs(a).notes.length, 1); });
// ---- 輸入格式嚴格性（CM）：不得靜默更正 ----
for (const c of ['E11-9', 'E11 9', 'E11.9;', 'I10.', 'E11..9', 'E1.19', 'Ｅ11.9', 'E11.9,']) {
  t(`CM check ${JSON.stringify(c)} → block / issue=format，notes 為 classify 訊息，且不被更正為有效碼`, () => {
    const r = R.check({ code: c, title: 'Type 2 diabetes mellitus without complications', evidence: '' }, 'type 2 diabetes mellitus');
    assert.equal(r.status, 'block'); assert.equal(r.issue, 'format'); assert.equal(r.selected, false);
    assert.equal(r.notes[0], R.classify(c).message); assert.notEqual(r.code, 'E11.9'); assert.equal(R.classify(c).kind, 'format');
    assert.equal(R.lookup(c), null);
  });
}
t('CM 容許：前後空白、大小寫、省略小數點（E119、 e11.9 ）', () => {
  for (const c of ['E119', ' e11.9 ', 'E11.9']) { assert.equal(R.classify(c).kind, 'valid', c); assert.equal(R.lookup(c).code, 'E11.9'); }
  const r = R.check({ code: 'E119', title: 'Type 2 diabetes mellitus without complications', evidence: 'type 2 diabetes mellitus' }, 'Type 2 diabetes mellitus.');
  assert.ok(['ok', 'warn'].includes(r.status)); assert.equal(r.code, 'E11.9');
});
t('check(null/undefined/非物件) 不拋例外且為 block', () => {
  for (const v of [null, undefined, 'E11.9', 5]) { const r = R.check(v, ''); assert.equal(r.status, 'block'); assert.equal(r.issue, 'format'); }
});
t('checkAll：非陣列回傳 []；null 項目略過', () => {
  for (const v of [null, undefined, 'x', {}, 5]) { const r = R.checkAll(v, ''); assert.ok(Array.isArray(r) && r.length === 0); }
  const r = R.checkAll([null, undefined, { code: 'I10', title: 'Essential (primary) hypertension', evidence: '' }], 'hypertension');
  assert.equal(r.length, 1); assert.equal(r[0].code, 'I10');
});
t('checkPcs / checkAllPcs 對 null、undefined、非陣列不拋例外', () => {
  for (const v of [null, undefined, 5]) assert.equal(R.checkPcs(v).status, 'block');
  for (const v of [null, undefined, 'x', {}]) { const r = R.checkAllPcs(v); assert.ok(Array.isArray(r) && r.length === 0); }
  assert.equal(R.checkAllPcs([null, { code: '4A02X4Z' }, undefined]).length, 1);
});
t('checkPcs valid → ok，notes 含「未對照 PCS 官方碼表」', () => { const r = R.checkPcs({ code: '4a02x4z', selected: true, title: 'x' }); assert.equal(r.status, 'ok'); assert.equal(r.selected, true); has(r.notes.join(), '未對照 PCS 官方碼表'); });
t('checkPcs 非法 → block 且 selected=false', () => { const r = R.checkPcs({ code: '4A02X4', selected: true }); assert.equal(r.status, 'block'); assert.equal(r.selected, false); has(r.notes[0], '7 碼'); });
t('checkAllPcs 去除重複碼', () => assert.equal(R.checkAllPcs([{ code: '4A02X4Z' }, { code: '4a02x4z' }, { code: '059Y3ZZ' }]).length, 2));
t('PCS_RULE 為字串', () => assert.equal(typeof R.PCS_RULE, 'string'));
t('VERSION 為美國 FY2027 且不含舊字樣', () => { has(R.VERSION, 'FY2027'); assert.ok(!/2023|健保|台灣/.test(R.VERSION)); });

// ---- check()：block / ok ----
t('check S52.501 → block，issue=missing_7th，notes 含「第 7 碼」，候選為 S52.501A…', () => {
  const r = R.check({ code: 'S52.501', title: '', evidence: '' }, '');
  assert.equal(r.status, 'block'); assert.equal(r.selected, false); assert.equal(r.issue, 'missing_7th');
  has(r.notes.join(), '第 7 碼');
  assert.ok(r.options.length > 0 && r.options.every(o => o.billable && o.code.startsWith('S52.501') && o.code.length === 8), '候選應為 S52.501 的可申報後代');
});
t('check S00.91A → block，options 第一位為 S00.91XA', () => {
  const r = R.check({ code: 'S00.91A', title: '', evidence: '' }, '');
  assert.equal(r.status, 'block'); assert.equal(r.issue, 'missing_placeholder'); assert.equal(r.options[0].code, 'S00.91XA');
});
t('check E11 → block，notes 含「最底層」', () => { const r = R.check({ code: 'E11', title: '', evidence: '' }, ''); assert.equal(r.status, 'block'); assert.equal(r.issue, 'not_leaf'); has(r.notes.join(), '最底層'); assert.ok(r.options.length > 0); });
t('check Z99.999 → block，issue=unknown', () => { const r = R.check({ code: 'Z99.999', title: '', evidence: '' }, ''); assert.equal(r.status, 'block'); assert.equal(r.issue, 'unknown'); });
t('check E11.9 在糖尿病敘述下不為 block', () => {
  const r = R.check({ code: 'E11.9', title: 'Type 2 diabetes mellitus without complications', evidence: 'type 2 diabetes mellitus' }, 'The patient has type 2 diabetes mellitus without complications.');
  assert.ok(['ok', 'warn'].includes(r.status), `status=${r.status}`);
});
t('check 後 notes 不殘留「2023」「健保」「台灣」', () => {
  for (const c of ['E11', 'S52.501', 'S00.91A', 'Z99.999', '']) assert.ok(!/2023|健保|台灣|Taiwan/.test(R.check({ code: c, title: '', evidence: '' }, '').notes.join()));
});

// ---- 全表不變式 ----
const rows = rawTable.split('\n').filter(Boolean).map(l => { const p = l.split('|'); return { code: p[0], billable: p[1] === '1' }; });
t(`碼表筆數 98,403、可申報 74,879（實際 ${rows.length}／${rows.filter(r => r.billable).length}）`, () => {
  assert.equal(rows.length, 98403); assert.equal(rows.filter(r => r.billable).length, 74879);
});
t('不變式：每個 billable 碼 classify 皆 valid', () => {
  const bad = rows.filter(r => r.billable && R.classify(r.code).kind !== 'valid').map(r => r.code);
  assert.equal(bad.length, 0, `共 ${bad.length} 筆，例：${bad.slice(0, 5)}`);
});
t('不變式：每個 billable=0 的碼 classify 皆為 not_leaf 或 missing_7th', () => {
  const bad = rows.filter(r => !r.billable && !['not_leaf', 'missing_7th'].includes(R.classify(r.code).kind)).map(r => r.code);
  assert.equal(bad.length, 0, `共 ${bad.length} 筆，例：${bad.slice(0, 5)}`);
});
t('不變式：missing_7th 僅出現在 6 碼，或不足 6 碼且後代皆以 X 補位者', () => {
  const lens = new Set();
  for (const r of rows) if (!r.billable && R.classify(r.code).kind === 'missing_7th') lens.add(r.code.replace('.', '').length);
  assert.ok([...lens].every(n => n >= 3 && n <= 6), `長度 ${[...lens]}`);
});
t('不變式：每個 billable 碼去除最後一碼（長度≥5）後不得為 valid', () => {
  const bad = rows.filter(r => r.billable && r.code.replace('.', '').length >= 5)
    .filter(r => R.classify(r.code.slice(0, -1)).kind === 'valid').map(r => r.code);
  assert.equal(bad.length, 0, `共 ${bad.length} 筆，例：${bad.slice(0, 5)}`);
});
t('不變式：任一 billable 碼的非 X 第 7 碼若漏掉 X（6→5 碼且倒數第 2 碼為 X）不得為 valid', () => {
  const bad = rows.filter(r => r.billable && /X[A-Z0-9]$/.test(r.code) && r.code.replace('.', '').length === 7)
    .filter(r => R.classify(r.code.replace('X', '')).kind === 'valid').map(r => r.code);
  assert.equal(bad.length, 0, `例：${bad.slice(0, 5)}`);
});
t('不變式：billable 7 碼內含 X 佔位符，移除 X（長度≤6）後 classify 為 missing_placeholder（建議含原碼）或已存在碼', () => {
  const exceptions = []; let total = 0, viaPlaceholder = 0, existing = 0;
  for (const r of rows) {
    if (!r.billable) continue;
    const bare = r.code.replace('.', '');
    if (bare.length !== 7) continue;
    const stripped = bare.slice(0, 3) + bare.slice(3, 6).replace(/X/g, '') + bare.slice(6); // 只移除第 4–6 位的佔位符 X
    if (stripped === bare) continue;
    total++;
    const c = R.classify(stripped);
    if (c.kind === 'missing_placeholder' && [c.suggestion, ...(c.alternatives || [])].includes(r.code)) viaPlaceholder++;
    else if (['valid', 'not_leaf', 'missing_7th'].includes(c.kind)) existing++;
    else exceptions.push(`${r.code}→${stripped}:${c.kind}${c.suggestion ? '(建議 ' + c.suggestion + ')' : ''}`);
  }
  console.log(`     含 X 佔位符的 billable 7 碼 ${total} 筆：missing_placeholder 命中 ${viaPlaceholder}、為已存在碼 ${existing}、例外 ${exceptions.length}`);
  if (exceptions.length) console.log('     例外範例：' + exceptions.slice(0, 10).join('、'));
  assert.equal(exceptions.length, 0, `例外 ${exceptions.length} 筆，例：${exceptions.slice(0, 5)}`);
});
t('count() = 74,879；search/lookup 只回傳 billable', () => {
  assert.equal(R.count(), 74879);
  assert.ok(R.search('E11').every(e => e.billable));
  assert.ok(R.search('hypertension').every(e => e.billable));
});

// ---- 預設資料與 REFERENCE_ICD_CATALOG（直接由 index.html 抽取）----
const html = read('index.html').split('\n').filter(l => l.length < 3000).join('\n'); // 略過 base64 長行
const codesIn = s => [...s.matchAll(/code:\s*'([A-Za-z0-9.]+)'/g)].map(m => m[1]);
const between = (a, b) => { const i = html.indexOf(a); assert.ok(i >= 0, `找不到 ${a}`); const j = html.indexOf(b, i + a.length); assert.ok(j > i, `找不到 ${b}`); return html.slice(i + a.length, j); };
const catalogCm = codesIn(between('const REFERENCE_ICD_CATALOG = {', 'PSM: ['));
const catalogPsm = codesIn(between('PSM: [', '// 3. APPLICATION STATE'));
const presetCm = codesIn(between('presetIcdCm: [', 'presetIcdPsm:'));
const presetPsm = codesIn(between('presetIcdPsm: [', ']'));
const dynCm = [...html.matchAll(/\bcm:\s*\{\s*code:\s*'([A-Za-z0-9.]+)'/g)].map(m => m[1]);
const dynPsm = [...html.matchAll(/\bpsm:\s*\{\s*code:\s*'([A-Za-z0-9.]+)'/g)].map(m => m[1]);
t('抽取到預設資料（非空）', () => { for (const a of [catalogCm, catalogPsm, presetCm, presetPsm, dynCm, dynPsm]) assert.ok(a.length > 0); });
t(`REFERENCE_ICD_CATALOG CM ${catalogCm.length} 碼皆 valid`, () => assert.deepEqual(catalogCm.filter(c => R.classify(c).kind !== 'valid'), []));
t(`REFERENCE_ICD_CATALOG PSM ${catalogPsm.length} 碼皆 valid`, () => assert.deepEqual(catalogPsm.filter(c => R.classifyPcs(c).kind !== 'valid'), []));
t(`預設病例 CM ${presetCm.length} 碼皆 valid`, () => assert.deepEqual(presetCm.filter(c => R.classify(c).kind !== 'valid'), []));
t(`預設病例 PCS ${presetPsm.length} 碼皆 valid`, () => assert.deepEqual(presetPsm.filter(c => R.classifyPcs(c).kind !== 'valid'), []));
t(`內建抽取引擎規則 CM ${dynCm.length} 碼、PCS ${dynPsm.length} 碼皆 valid`, () => {
  assert.deepEqual(dynCm.filter(c => R.classify(c).kind !== 'valid'), []);
  assert.deepEqual(dynPsm.filter(c => R.classifyPcs(c).kind !== 'valid'), []);
});

console.log(`\n結果：${pass} 通過，${fail} 失敗`);
if (fail) process.exit(1);
