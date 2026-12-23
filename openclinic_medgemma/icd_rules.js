/* ICD-10-CM / ICD-10-PCS claim checks against the US CDC/CMS (HIPAA) standard, ICD-10-CM FY2027 table
 * (CMS icd10cm_order_2027.txt, effective 2026-10-01). No DOM access, so it can be tested alone.
 * ICD-10-CM must be coded to the final billable leaf (3-7 characters, mandatory 7th character with X placeholder);
 * ICD-10-PCS must be exactly 7 characters from 0-9 and A-H, J-N, P-Z (no I, no O).
 * status: ok | warn (claimable but unspecified) | hold (needs physician confirmation) | block (not claimable) */
(function (root) {
  const VERSION = '美國 ICD-10-CM FY2027（CDC/CMS，2026-10-01 起適用）';
  const GENERIC = new Set(['unspecified', 'other', 'specified', 'disease', 'diseases', 'disorder', 'disorders', 'syndrome',
    'with', 'without', 'type', 'acute', 'chronic', 'primary', 'secondary', 'essential', 'pure', 'mixed', 'encounter', 'initial',
    'subsequent', 'sequela', 'right', 'left', 'bilateral', 'unilateral', 'elsewhere', 'classified', 'and', 'the', 'for', 'due',
    'not', 'pain', 'long', 'term', 'current', 'forms', 'part', 'site']);
  const UNCERTAIN_BEFORE = /\b(suspected|suspicion of|suspicious for|possible|possibly|probable|probably|likely|questionable|presumed|rule out|to exclude|consider(?:ed|ing)?)\b/i;
  const UNCERTAIN_AFTER = /\b((?:cannot|could not|not|to) be (?:ruled out|excluded)|not (?:yet )?(?:ruled out|excluded)|is (?:suspected|possible|likely)|was suspected)\b/i;
  const NEGATED = /\b(denied|denies|no evidence of|negative for|no history of|ruled out)\b/i;
  const LAB_VALUE = /\d\s*(?:mg\/dL|g\/dL|mmol\/L|mEq\/L|U\/L|IU\/L|ng\/mL|pg\/mL|µg\/dL|mcg\/dL|%)/i;

  const INTEGRAL = [
    [/^J4[45]\./, /^R06\.(0|2)/], [/^(N30\.|N39\.0)/, /^(R30\.|R35\.0|R39\.15)/], [/^J0[23]\./, /^(R07\.0|J02\.9)/],
    [/^K21\./, /^R12$/], [/^J(1[2-8]|20)\./, /^R05/]
  ];

  let map = null, list = null;
  function load() {
    if (map) return true;
    if (!root.ICD10CM_US_RAW) return false;
    map = new Map();
    list = root.ICD10CM_US_RAW.split('\n').filter(Boolean).map((line, i) => {
      const p = line.split('|');
      const e = { code: p[0], bare: p[0].replace('.', ''), billable: p[1] === '1', title: p[2], zhTitle: p[3] || '', pos: i };
      map.set(e.code, e);
      return e;
    });
    root.ICD10CM_US_RAW = null;
    return true;
  }
  function normalize(code) {
    const c = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    return c.length > 3 ? c.slice(0, 3) + '.' + c.slice(3) : c;
  }
  // Strict format gate shared by classify, lookup and check: only surrounding spaces, letter case and a missing decimal point are
  // tolerated. Stray characters, full-width characters, spaces inside, extra or misplaced decimal points are rejected, never repaired.
  function formatIssue(code) {
    const raw = String(code == null ? '' : code).trim();
    if (!raw) return '格式不符：代碼為空白';
    if (!/^[A-Za-z0-9.]+$/.test(raw)) return '格式不符：含不合法字元（只允許半形英數字與一個小數點，不可含空白、連字號、分號或全形字元）';
    if (raw.includes('.') && !/^[A-Za-z0-9]{3}\.[A-Za-z0-9]+$/.test(raw)) return '格式不符：小數點只能有一個，且須在第 3 碼之後';
    return null;
  }
  const lookup = code => (!formatIssue(code) && load() && map.get(normalize(code))) || null;
  const words = s => (String(s || '').toLowerCase().match(/[a-z]{3,}/g) || []);
  const keyWords = s => words(s).filter(w => w.length > 3 && !GENERIC.has(w));
  const isUnspecified = title => /\bunspecified\b|\bNOS\b/i.test(String(title || '').replace(/\bor unspecified\b/gi, ''));
  // Same term despite spelling or word form: hypertension/hypertensive, hypertriglyceridemia/hyperglyceridemia.
  function alike(a, b) {
    if (a === b) return true;
    let p = 0, s = 0;
    while (p < a.length && p < b.length && a[p] === b[p]) p++;
    while (s < a.length && s < b.length && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
    return p >= 7 || s >= 9;
  }
  const anyAlike = (xs, ys) => xs.some(x => ys.some(y => alike(x, y)));
  const byTitle = t => { const k = String(t || '').trim().toLowerCase(); return k ? list.find(e => e.billable && e.title.toLowerCase() === k) : null; };
  // The same code for the side written in the evidence, when the code says the opposite side.
  function sideFix(entry, evidence) {
    const m = entry.title.match(/\b(right|left)\b/i), ev = String(evidence || '');
    if (!m) return null;
    const side = m[1].toLowerCase(), other = side === 'right' ? 'left' : 'right';
    if (new RegExp(`\\b${side}\\b|\\bbilateral|\\bboth\\b`, 'i').test(ev) || !new RegExp(`\\b${other}\\b`, 'i').test(ev)) return null;
    const want = entry.title.toLowerCase().split(side).join(other), pre = entry.code.slice(0, 3);
    return { other, entry: list.find(e => e.billable && e.code.startsWith(pre) && e.title.toLowerCase() === want) || null };
  }

  function rank(entries, context, limit) {
    const ctx = new Set(words(context));
    return entries.map((e, i) => {
      const w = [...new Set(words(e.title))];
      const hit = w.filter(x => ctx.has(x)).length;
      return { e, i, s: hit / Math.sqrt(w.length || 1) - (isUnspecified(e.title) ? 0.3 : 0) };
    }).sort((a, b) => b.s - a.s || a.i - b.i).slice(0, limit).map(x => x.e);
  }
  // Billable leaves below a non-leaf entry. The table is in tabular order, so descendants follow their parent contiguously.
  function descendants(entry) {
    const out = [];
    for (let i = entry.pos + 1; i < list.length && list[i].bare.startsWith(entry.bare); i++) if (list[i].billable) out.push(list[i]);
    return out;
  }
  // A code missing from the table may only lack placeholder X: insert (7 - length) X's (1-3, for lengths 6 down to 4) at one position, from the 4th character up to just
  // before the last one. Only existing billable results count. Order: X right before the 7th character first, then positions from back to front.
  function placeholderFixes(bare) {
    const need = 7 - bare.length, out = [];
    if (need < 1 || need > 3 || bare.length < 4) return out;
    for (let at = bare.length - 1; at >= 3; at--) {
      const code = normalize(bare.slice(0, at) + 'X'.repeat(need) + bare.slice(at)), hit = map.get(code);
      if (hit && hit.billable) out.push(code);
    }
    return out;
  }
  // Why a code can or cannot be claimed under the US standard.
  function classify(code) {
    const raw = String(code == null ? '' : code).trim(), n = normalize(raw), bare = n.replace('.', '');
    const bad = formatIssue(raw);
    if (bad) return { kind: 'format', code: raw.toUpperCase(), message: bad };
    if (bare.length < 3 || bare.length > 7) return { kind: 'format', code: n, message: `格式不符：ICD-10-CM 為 3–7 碼（目前 ${bare.length} 碼）` };
    if (!/^[A-Z][A-Z0-9][A-Z0-9]+$/.test(bare) || !/^[A-Z](\d|[A-Z]\d)/.test(bare)) return { kind: 'format', code: n, message: '格式不符：首碼須為字母，其後為數字（FY2027 新增 Q 類碼第二碼為字母，如 QA0）' };
    if (!load()) return { kind: 'unknown', code: n, message: '官方碼表未載入，無法校驗' };
    const entry = map.get(n);
    if (entry && entry.billable) return { kind: 'valid', code: n, message: '可申報的最底層完整碼' };
    if (entry) {
      const kids = descendants(entry);
      if (kids.length && bare.length <= 6 && kids.every(k => k.bare.length === 7 && k.bare.slice(bare.length, 6).split('').every(ch => ch === 'X'))) {
        const pad = bare.length < 6;
        return { kind: 'missing_7th', code: n, message: `缺少第 7 碼（${n} 不可申報，例：${kids[0].code}）` + (pad ? '；不足 6 碼，需先以佔位符 X 補位，使第 7 碼落在第 7 位' : '') };
      }
      return { kind: 'not_leaf', code: n, message: '未編至最底層完整位數（Category／Subcategory 不可申報），請改選其下更細的碼' };
    }
    const fits = placeholderFixes(bare);
    if (fits.length) {
      const r = { kind: 'missing_placeholder', code: n, suggestion: fits[0], message: `漏補佔位符 X，第 7 碼必須落在第 7 位（應為 ${fits[0]}）（依碼表推導，請確認）` };
      if (fits.length > 1) r.alternatives = fits.slice(1);
      return r;
    }
    return { kind: 'unknown', code: n, message: '不在美國 CMS FY2027 官方碼表，疑為偽造或不存在的代碼' };
  }
  // Claimable codes that could replace a code which is incomplete, unknown or unspecified.
  function candidates(code, title, context, limit = 12) {
    if (!load()) return [];
    const n = normalize(code), entry = map.get(n);
    let prefix = n, pool = [];
    if (entry && !entry.billable) pool = descendants(entry); // not_leaf / missing_7th: the claimable codes right under it
    else {
      if (entry) prefix = n.slice(0, 3);
      else while (prefix.length >= 3 && !map.has(prefix)) prefix = prefix.slice(0, -1).replace(/\.$/, '');
      const top = map.get(prefix);
      pool = prefix.length >= 3 ? (top && !top.billable && prefix.length > 3 ? descendants(top) : list.filter(e => e.billable && e.code !== n && e.code.startsWith(prefix))) : [];
    }
    if (!pool.length) {
      const k = keyWords(title);
      pool = k.length ? list.filter(e => e.billable && k.some(w => e.title.toLowerCase().includes(w))) : [];
    }
    return rank(pool, `${title} ${context}`, limit);
  }
  function search(query, limit = 50) {
    if (!load()) return [];
    const q = String(query || '').trim().toLowerCase();
    if (!q) return [];
    const bare = q.replace(/\./g, '');
    if (/^[a-z](\d|[a-z]\d)[a-z0-9.]*$/.test(q)) return list.filter(e => e.billable && e.code.replace('.', '').toLowerCase().startsWith(bare)).slice(0, limit);
    const parts = q.split(/\s+/);
    return list.filter(e => e.billable && parts.every(p => e.title.toLowerCase().includes(p) || e.zhTitle.includes(p)))
      .sort((a, b) => a.title.length - b.title.length).slice(0, limit);
  }
  function clauseIssue(evidence, narrative, title) {
    const keys = keyWords(title);
    let text = String(evidence || '').trim();
    const at = text ? narrative.toLowerCase().indexOf(text.toLowerCase()) : -1;
    if (at >= 0) { // widen the quote to its own clause so a cue just outside the quote still counts
      const before = narrative.slice(0, at), after = narrative.slice(at + text.length);
      text = before.slice(Math.max(before.lastIndexOf('. '), before.lastIndexOf(';'), before.lastIndexOf('\n')) + 1)
        + text + (after.match(/^[^.;\n]*/) || [''])[0];
    }
    for (const clause of text.split(/[;\n]|\.\s/)) {
      const low = clause.toLowerCase();
      const pos = keys.map(k => low.indexOf(k)).filter(i => i >= 0);
      if (keys.length && !pos.length && keys.some(k => text.toLowerCase().includes(k))) continue;
      const p = pos.length ? Math.min(...pos) : low.length;
      const head = clause.slice(0, p).split(/,?\s+(?:and|but|with|for)\s+(?=[^,]*$)/i).pop();
      if (UNCERTAIN_BEFORE.test(head) || UNCERTAIN_AFTER.test(clause.slice(pos.length ? p : 0))) return 'uncertain';
      if (NEGATED.test(clause.slice(0, p)) || /\b(?:was|were|been) (?:ruled out|excluded)\b/i.test(clause.slice(pos.length ? p : 0))) return 'negated';
    }
    return null;
  }
  const canBePrimary = item => !/^([V-Y]|Z79|Z68|Z16|B9[5-7]|R40\.2|R29\.7)/.test(item.code) && !/in diseases classified elsewhere/i.test(item.title);

  function check(item, narrative, opts = {}) {
    if (!item || typeof item !== 'object') item = {};
    const shape = classify(item.code);
    if (shape.kind === 'format') { // never repair a malformed code into a valid one
      return { ...item, code: String(item.code == null ? '' : item.code).trim().toUpperCase(), notes: [shape.message], options: [], status: 'block',
        issue: 'format', selected: false, primary: false };
    }
    const out = { ...item, code: normalize(item.code), notes: [], options: [], status: 'ok' };
    const text = String(narrative || '');
    if (!load()) {
      out.status = 'block'; out.notes.push('官方碼表未載入，無法校驗'); out.selected = false; return out;
    }
    let entry = map.get(out.code);
    const fixes = [];
    if (!opts.manual && item.title) {
      const g = keyWords(item.title), named = byTitle(item.title);
      if (named && named.code !== out.code && !(entry && entry.billable && anyAlike(g, keyWords(entry.title)))) {
        fixes.push(`已依診斷名稱由 ${out.code} 更正`); entry = named; out.code = named.code;
      }
    }
    if (!opts.manual && entry && entry.billable) {
      const side = sideFix(entry, item.evidence);
      if (side && side.entry) { fixes.push(`側性已依病歷由 ${out.code} 更正`); entry = side.entry; out.code = entry.code; }
      else if (side) out.notes.push('左右側與病歷不符');
    }
    if (!entry || !entry.billable) {
      const why = classify(out.code);
      out.status = 'block'; out.issue = why.kind;
      out.notes.push(why.message);
      if (entry) { out.title = entry.title; out.zhTitle = entry.zhTitle; }
      out.options = candidates(out.code, item.title, `${item.evidence || ''} ${text}`);
      if (why.suggestion) {
        const fixes = [why.suggestion, ...(why.alternatives || [])].map(c => map.get(c));
        out.options = [...fixes, ...out.options.filter(e => !fixes.includes(e))];
      }
      out.selected = false; out.primary = false;
      return out;
    }
    const given = keyWords(item.title), official = keyWords(entry.title);
    const mismatch = !opts.manual && given.length > 0 && official.length > 0 && !anyAlike(given, official);
    out.title = entry.title; out.zhTitle = entry.zhTitle;
    if (!opts.manual) {
      const symptomOrZ = /^[RZ]/.test(out.code);
      const issue = clauseIssue(item.evidence, text, entry.title);
      const documented = anyAlike(official, words(text));
      if (issue === 'negated') out.notes.push('病歷記載為否認或已排除');
      else if (issue === 'uncertain' && !symptomOrZ) out.notes.push('疑似／未排除診斷，門診應改編症狀');
      if (!symptomOrZ && !documented && LAB_VALUE.test(item.evidence || '')) out.notes.push('只有檢驗數值，需醫師在病歷寫明診斷');
      if (mismatch) out.notes.push(`模型名稱「${item.title}」與官方名稱不符`);
      if (out.notes.length) { out.status = 'hold'; out.selected = false; out.primary = false; }
    }
    out.notes.push(...fixes);
    if (isUnspecified(entry.title)) {
      out.options = candidates(out.code, entry.title, `${item.evidence || ''} ${text}`).filter(e => !isUnspecified(e.title));
      if (out.options.length) {
        if (out.status === 'ok') out.status = 'warn';
        out.notes.push('未明示碼：病歷若有更多細節，請改選');
      }
    }
    return out;
  }
  function fixPrimary(items) {
    const ok = x => x.selected && x.status !== 'block' && canBePrimary(x);
    const pick = items.find(x => x.primary && ok(x)) || items.find(x => ok(x) && !/^[RZ]/.test(x.code)) || items.find(ok);
    items.forEach(x => { x.primary = x === pick; });
    return items;
  }
  // Rules that depend on which codes appear together.
  function combine(items) {
    const live = x => x.status !== 'hold' && x.status !== 'block';
    const find = re => items.find(x => live(x) && re.test(x.code));
    const swap = (x, code, note) => {
      const e = map.get(code);
      if (e && e.billable) Object.assign(x, { code, title: e.title, zhTitle: e.zhTitle, status: 'ok', options: [], notes: [note] });
    };
    const hold = (x, note) => { x.status = 'hold'; x.selected = false; x.primary = false; x.notes.push(note); };
    const dm = find(/^E(08|09|10|11|13)\./);
    items.filter(x => live(x) && /^R73/.test(x.code)).forEach(x => {
      if (dm && /hyperglyc/i.test(x.evidence || '')) swap(x, `${dm.code.slice(0, 3)}.65`, '已有糖尿病，改用糖尿病併高血糖');
      else if (dm) hold(x, '已有糖尿病碼，不另編血糖異常');
    });
    const htn = find(/^I10$/), ckd = find(/^N18\./), hf = find(/^I50\./);
    if (htn && (ckd || hf)) {
      const late = ckd && /^N18\.[56]/.test(ckd.code);
      swap(htn, ckd && hf ? (late ? 'I13.2' : 'I13.0') : ckd ? (late ? 'I12.0' : 'I12.9') : 'I11.0', '高血壓合併心衰竭／慢性腎病，改用合併碼');
      [ckd, hf].forEach(x => { if (x && x.primary) { x.primary = false; htn.primary = true; } }); // the combination code goes first
    }
    // Symptoms that are a routine part of a confirmed diagnosis are not coded separately.
    INTEGRAL.forEach(([dx, sx]) => {
      const d = find(dx);
      if (d) items.filter(x => live(x) && sx.test(x.code)).forEach(x => hold(x, `屬 ${d.code} 的常規症狀，不需另編`));
    });
    items.filter(x => live(x) && /^B9[5-7]/.test(x.code)).forEach(x => {
      const org = keyWords(x.title).filter(w => !['group', 'cause', 'agent'].includes(w));
      if (items.some(y => y !== x && live(y) && anyAlike(org, keyWords(y.title)))) hold(x, '主碼已含病原體，不需另編');
    });
    return items;
  }
  function checkAll(items, narrative) {
    if (!Array.isArray(items)) return [];
    const seen = new Set();
    const checked = items.filter(x => x && typeof x === 'object').map(x => check(x, narrative));
    return fixPrimary((load() ? combine(checked) : checked).filter(x => x.code && !seen.has(x.code) && seen.add(x.code)));
  }
  // ICD-10-PCS: structure only (7 characters from 0-9 A-H J-N P-Z); not compared with the official PCS table.
  const PCS_RULE = 'ICD-10-PCS 固定 7 碼（字元 0-9、A-H、J-N、P-Z，不含 I、O；僅驗結構，未對照官方 PCS 碼表）';
  function classifyPcs(code) {
    const t = String(code == null ? '' : code).trim(), c = t.toUpperCase(), problems = [];
    if (/[^0-9A-Za-z]/.test(t)) problems.push('含不合法字元（只允許半形 0-9 與 A-Z，不可含空白、連字號、小數點或全形字元）');
    else {
      if (c.length !== 7) problems.push(`長度不是 7 碼（目前 ${c.length} 碼）`);
      if (/[IO]/.test(c)) problems.push('含不合法字母 I 或 O（ICD-10-PCS 不使用字母 I、O）');
    }
    return problems.length ? { kind: 'format', code: c, message: `ICD-10-PCS 格式不符：${problems.join('；')}` }
      : { kind: 'valid', code: c, message: 'ICD-10-PCS 7 碼結構與字元合法' };
  }
  function checkPcs(item) {
    if (!item || typeof item !== 'object') item = {};
    const r = classifyPcs(item.code), note = r.kind === 'valid' ? '僅驗證 7 碼結構與字元，未對照 PCS 官方碼表' : r.message;
    const old = Array.isArray(item.notes) ? item.notes : [];
    const out = { ...item, code: r.code, notes: old.includes(note) ? [...old] : [...old, note], status: r.kind === 'valid' ? 'ok' : 'block' };
    if (r.kind !== 'valid') { out.selected = false; out.primary = false; }
    return out;
  }
  function checkAllPcs(items) {
    const seen = new Set();
    if (!Array.isArray(items)) return [];
    return items.filter(x => x && typeof x === 'object').map(checkPcs).filter(x => !seen.has(x.code) && seen.add(x.code));
  }
  root.IcdRules = { VERSION, PCS_RULE, load, normalize, lookup, candidates, search, check, checkAll, fixPrimary, canBePrimary, isUnspecified,
    classify, classifyPcs, checkPcs, checkAllPcs,
    count: () => (load() ? list.filter(e => e.billable).length : 0) };
})(typeof window !== 'undefined' ? window : globalThis);
