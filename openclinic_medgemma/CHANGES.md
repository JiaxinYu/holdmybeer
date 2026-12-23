# CHANGES：ICD 校驗改為美國保險申報標準（CMS/CDC HIPAA，FY2027）

## 修改檔案
| 檔案 | 動作 | 重點 |
|---|---|---|
| `icd_rules.js` | 就地修改 | 改讀 `ICD10CM_US_RAW`；VERSION 改為「美國 ICD-10-CM FY2027（CDC/CMS，2026-10-01 起適用）」；新增 `classify`、`classifyPcs`、`checkPcs`、`checkAllPcs`、`PCS_RULE`；`check()` block 分支改用 classify 的 kind 與具體繁中原因（`out.issue`）；`candidates()` 對非葉節點直接回傳其可申報後代（S52.501 → S52.501A…），missing_placeholder 時建議碼置於 options 第一位。既有匯出與症狀／疑似／否定／左右側／合併碼邏輯未動。 |
| `index.html` | 就地修改 | 改引用 `icd10cm_us_fy2027.js`；CONCEPT_CODING_SYSTEM_PROMPT 改為美國 CMS/CDC HIPAA 規則（第 1 條改寫、新增 PCS 7 碼規則，JSON schema 未動）；面板標題下新增規則說明；PCS 於初始化、MedGemma 回傳、內建引擎 fallback、手動新增皆套用校驗；PCS 卡片顯示狀態徽章與 notes，block 者不可勾選；一鍵送出攔截含 block 的 PCS；手動新增 CM／PCS 失敗時 toast 顯示 classify／classifyPcs 的 message；payload codingVersion 加入 `ICD-10-PCS`；候選下拉對無中文名稱者不再顯示空白；refineCmCodes 等註解更新。 |
| `README.md` | 更新 | 美國標準、FY2027 碼表（98,403／74,879）、原因類別表、限制、依據連結、檔名。舊版備份為 `README_v2_taiwan_backup.md`。 |
| `tests/test_us_icd10.mjs` | 新增 | Node ESM 獨立測試（見下）。 |
| `CHANGES.md` | 新增 | 本檔。 |
| `README_v2_taiwan_backup.md` | 新增 | 更新前的 README 備份。 |
| `icd10cm_us_fy2027.js` | 未動 | 使用者提供之新碼表。 |

## 測試結果
- `node --check`：`icd_rules.js`、`tests/test_us_icd10.mjs`、`icd10cm_us_fy2027.js`、index.html 內嵌 2 個 `<script>`（排除 base64、抽出後檢查）皆通過。
- `node tests/test_us_icd10.mjs`：82 通過、0 失敗（含全表不變式：74,879 個 billable 皆 valid；23,524 個非 billable 皆為 not_leaf／missing_7th；billable 去除最後一碼不為 valid）。第二版新增不變式：含 X 佔位符的 billable 7 碼共 14,411 筆，移除 X 後 classify 皆為 missing_placeholder 且建議含原碼（14,411 命中、例外 0；放寬為 1–3 個 X 之前有 192 筆例外）。
- 尚未在瀏覽器實際開啟 index.html 操作（只做語法檢查與邏輯測試）。

## 與需求不一致、需你知道的事
1. **T42.31A → T42.3X1A（已解決，第二版）**：T42.3 的合法碼是 T42.3X1A（X 在第 5 位，不緊鄰第 7 碼），第一版「只在最後一碼前補 X」抓不到。現改為通用規則：對碼表不存在的碼（去小數點後長度 4–6），在第 4 位起至最後一碼之前的各位置插入 (7−長度) 個 X，結果存在且 billable 即為 `missing_placeholder`。多個結果時優先「X 緊鄰第 7 碼」，其次由後往前，第一個為 `suggestion`，其餘放 `alternatives`；訊息附「（依碼表推導，請確認）」，`check()` 的 options 以 suggestion、alternatives 開頭。**偏離需求處**：需求寫「1–2 個 X」但長度範圍含 4；碼表有 192 筆需補 3 個 X 的碼（T07.XXXA、T66.XXXA、T68.XXXA、V99.XXXA 等及其 D／S），故放寬為 1–3 個 X，否則 T07A 之類會判 unknown。仍為 unknown 的例：Z99.999、E11.99A。
2. **FY2027 新增 Q 類碼第二碼為字母**（如 QA0.0101，共 28 筆）。格式檢查因此允許「字母＋字母＋數字」開頭，否則這些合法碼會被誤判；`search()` 的代碼查詢判斷同步放寬。
3. payload 的 `meta.profile` 仍是 TW Core（twcore.mohw.gov.tw）FHIR 設定檔連結，與 ICD 校驗無關，未更動，如要改為美國 FHIR profile 請另行決定。

## 第三版修正（獨立審查中、低項目）
1. **格式嚴格化**：新增共用 `formatIssue`。`classify`、`lookup`、`check()`（含手動新增）一致：含雜訊字元、內部空白、全形字元、多餘或錯位小數點者一律 `status=block`、`issue='format'`、notes 為 classify 的訊息，不再靜默更正（原本 E11-9 會被 normalize 成 E11.9 而通過）。僅容許前後空白、大小寫、省略小數點。模型輸出帶或不帶小數點皆可通過。
2. **PCS 格式**：`classifyPcs` 不再先刪非英數字，只 trim 與轉大寫；含非 0-9A-Z 字元即回報「含不合法字元」（不誤報長度）；全形、`ß` 等以原字串先檢查，避免大寫轉換後混入合法字元。原測試「4A02-X4Z → valid」改為 format，並新增空白、小數點、全形案例。
3. **PCS 徽章**：ok 改顯示琥珀色「結構通過（未對照碼表）」，block 仍為紅色「不可申報」；CM 徽章不動；一鍵送出對 PCS 仍只攔 block。
4. **容錯**：`check`、`checkAll`、`checkPcs`、`checkAllPcs` 對 null／undefined／非物件／非陣列不拋例外（非陣列回傳 []，null 項目略過；`check(null)` 回傳 block＋format）。
5. **checkPcs** block 時 `primary=false`，並附加（不覆蓋）原有 notes，重複檢查不會重複附加。
行為變更：空白代碼在 `checkAll` 仍會因既有的「無代碼即略過」規則被丟掉（未改）；單獨 `check` 則回傳 format block。未讀取審查報告檔（位於工作目錄外），依你訊息中的 5 項修正。

## 預設資料
**無更動。** 內建預設病例、內建抽取引擎規則與 REFERENCE_ICD_CATALOG 的所有 CM 碼皆為 valid、所有 PCS 碼皆通過 7 碼結構檢查（由測試直接從 index.html 抽取驗證）。

## 已知限制
- 未檢查 Excludes1/2、年齡性別限制。
- ICD-10-PCS 只驗 7 碼結構與字元（不含 I、O），未對照官方 PCS 碼表（預設 PCS 碼是否真實存在「未確認」）。
- 中文名稱沿用健保署 2023 版，FY2027 新增代碼無中文。
- 症狀／合併碼等既有規則仍是原本的啟發式，未針對美國指引重新審視。
