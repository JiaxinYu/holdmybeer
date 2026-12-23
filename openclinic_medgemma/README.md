# ITRI 工研院 · 智慧語音門診病歷 (MedGemma-2 實機串接版) v2

## 啟動方式（無須安裝額外套件）

1. 解壓縮後，在終端機進入本資料夾執行 `python3 server.py`
   - MedGemma-2 的 token 改由環境變數讀取：`MEDGEMMA_TOKEN=<your-token> python3 server.py`（未設定時伺服器會印出警告，`/api/medgemma` 回 HTTP 500）
2. 用 **Google Chrome** 開啟 `http://localhost:8080`，並允許麥克風
3. 在 `localhost` 會自動使用本機代理 `/api/medgemma` 呼叫 MedGemma-2

四個檔案（`server.py`、`index.html`、`icd_rules.js`、`icd10cm_us_fy2027.js`）須放在同一資料夾。

## v2 更新

- 「開始語音錄音」與「醫師審核，一鍵送出」放大兩倍。
- ICD 校驗改為**美國保險申報標準（CMS/CDC，HIPAA）**，碼表為 **ICD-10-CM FY2027**（2026-10-01 生效；總筆數 98,403、可申報葉節點 74,879）。
  - ICD-10-CM 必須編到最底層完整位數（3–7 碼的可申報葉節點），不可停在 Category（3 碼父類）或 Subcategory（4–6 碼非葉節點）；3 碼僅在無子分類時有效（如 I10）。
  - 凡類別規定第 7 碼（外傷／骨折、中毒、產科、肌肉骨骼、外因等），缺第 7 碼即無效；原碼不足 6 碼時須以佔位符 X 補位，使第 7 碼固定落在第 7 位（如 S00.91XA、T42.3X1A）。
  - ICD-10-PCS 固定 7 碼，字元限 0-9 與 A-H、J-N、P-Z（不含 I、O）。
- 中文名稱沿用健保署 2023 版（僅沿用於仍存在的代碼；FY2027 新增代碼無中文，僅顯示英文名稱）。

| 標示 | 意義 | 處理 |
|---|---|---|
| 可申報 | 最底層完整碼，病歷有依據 | 預設勾選 |
| 可申報・未明示 | 未明示碼 | 可送出，並列出更明確的代碼供改選 |
| 需醫師確認 | 疑似／未排除、否認、只有檢驗數值、名稱不符 | 預設不勾選 |
| 不可申報 | 見下表原因 | 不能勾選或送出 |

「不可申報」的原因類別（`IcdRules.classify`）：

| kind | 意義 | 例 |
|---|---|---|
| `not_leaf` | 未編至最底層完整位數（Category／Subcategory 不可申報） | E11、S52、H25.1、I60 |
| `missing_7th` | 缺少第 7 碼；不足 6 碼時須先以 X 補位 | S52.501、S00.91 |
| `missing_placeholder` | 漏補佔位符 X，第 7 碼必須落在第 7 位；依碼表在第 4 位起各位置插入 1–3 個 X 推導建議碼（X 緊鄰第 7 碼者優先，其餘列為 alternatives），請確認 | S00.91A → S00.91XA、T42.31A → T42.3X1A、T14.8A → T14.8XXA |
| `unknown` | 不在 CMS FY2027 官方碼表，疑為偽造或不存在 | Z99.999 |
| `format` | 空白、含不合法字元（連字號、空白、分號、全形字元）、多餘或錯位的小數點、長度不在 3–7、首字元非字母。一律不可申報，**不會被自動更正**；僅容許前後空白、大小寫、省略小數點（E119 視為 E11.9） | E11-9、E11 9、E11.9;、I10.、Ｅ11.9 |

ICD-10-PCS 另有 `classifyPcs`／`checkPcs`：僅 trim 與轉大寫，含任何非 0-9A-Z 字元（空白、連字號、小數點、全形）、長度不是 7 碼、或含字母 I／O 即為不可申報，不能勾選或送出。通過者徽章顯示「結構通過（未對照碼表）」（非「可申報」），因為未對照官方 PCS 碼表。

自動更正：左右側、代碼與診斷名稱不符、糖尿病併高血糖、高血壓併慢性腎病／心衰竭的合併碼、重複碼。
送出前必須有至少一項診斷碼，且恰有一項主診斷。

## 測試

`node tests/test_us_icd10.mjs`（Node 20 以上，無須任何套件；任一失敗即 exit code 1）。

## 限制

- 未檢查 Excludes1/2、年齡性別限制；ICD-10-PCS 只驗結構與字元（7 碼、不含 I／O），未對照官方 PCS 碼表。
- 編碼為輔助建議，須由醫師或疾病分類人員確認。

## 依據

- CMS ICD-10 代碼：https://www.cms.gov/medicare/coding-billing/icd-10-codes
- 官方編碼指引（CDC）：https://stacks.cdc.gov/view/cdc/250974
- 碼表（FY2027 tabular order）：https://www.cms.gov/files/zip/2027-code-descriptions-tabular-order.zip
- 中文名稱沿用健保署 2023 年版 ICD-10-CM 中譯（僅限仍存在的代碼，新增代碼無中文）。
