# 招好招滿 OKR 儀表板：irsys.thu.edu.tw 部署說明

給資訊單位／網站管理者。部署後，**只有登入 irsys（WordPress）且在允許名單內的人**才能看到儀表板與資料。

## 一、這個部署包裡有什麼

```
okr/
├─ index.php        儀表板頁面：未登入→導向登入頁；不在名單→顯示「無權限」
├─ okr-data.php     資料出口：登入且有權限才回傳資料，其他人一律 403
├─ auth.php         共用：載入 WordPress、權限判斷、存取紀錄、安全標頭
├─ config.php       ★ 設定檔（允許名單、資料位置、紀錄檔位置）
├─ .htaccess        不列目錄；擋掉直接讀取 config.php／auth.php／*.log
├─ css/styles.css
├─ js/app.js
└─ data/
   ├─ .htaccess     禁止直接下載本資料夾內任何檔案
   └─ okr_data.js   儀表板資料（僅彙總人數，不含學號或逐筆學生資料）
```

需求：WordPress（irsys 現有）、PHP 7.0 以上。不需要資料庫連線，也不需要另外安裝套件。

## 二、第一次安裝

1. 把 `okr` 資料夾上傳到 WordPress 根目錄（與 `wp-load.php` 同一層），網址即為 `https://irsys.thu.edu.tw/okr/`。
   放在其他位置時，修改 `config.php` 的 `wp_load` 路徑。
2. **（強烈建議）把資料檔移出網站根目錄**，例如：
   ```
   /var/okr-private/okr_data.js
   /var/okr-private/access.log     （需可由 PHP 寫入）
   ```
   並修改 `config.php` 的 `data_file`、`log_file`。這樣即使網站伺服器設定有誤，資料也無法被直接下載。
3. 設定允許名單（`config.php`）：
   - `allowed_roles`：可觀看的 WordPress 角色。建議新增專用角色 `okr_viewer`（可用 User Role Editor 等外掛，或請管理者建立），指派給校長與一級主管。
   - `allowed_users`：額外允許的個別帳號（WordPress 使用者名稱）。
   - `export_roles`：已停用（儀表板已移除匯出 CSV 與列印按鈕），不需設定。
4. **若伺服器是 nginx**（`.htaccess` 無效），請加上：
   ```nginx
   location ^~ /okr/data/ { deny all; }
   location ~ ^/okr/(config|auth|index_header)\.php$ { deny all; }
   location ~ ^/okr/.*\.(log|md)$ { deny all; }
   ```
5. 在「招好招滿OKR」頁面加一個按鈕連到 `/okr/`（與現有指標按鈕相同的作法即可）。

## 三、上線前請測試（這些項目在開發電腦上無法測試）

| # | 測試 | 預期結果 |
|---|---|---|
| 1 | 未登入，開 `/okr/` | 導向 WordPress 登入頁，登入後回到儀表板 |
| 2 | 用「不在名單」的帳號登入後開 `/okr/` | 顯示「無權限檢視此儀表板」（HTTP 403） |
| 3 | 用允許的帳號開 `/okr/` | 正常顯示儀表板，畫面有「姓名・時間」浮水印 |
| 4 | 未登入，直接開 `/okr/okr-data.php` | 403，內容只有 `/* 403 Forbidden */` |
| 5 | 直接開 `/okr/data/okr_data.js` | 403 或 404（**若能下載到資料，表示 .htaccess／nginx 規則沒生效**） |
| 6 | 直接開 `/okr/config.php`、`/okr/data/access.log` | 403 或空白，不可看到內容 |
| 7 | 任一允許的帳號 | 工具列沒有「匯出本頁表格 CSV」「列印本頁」按鈕 |
| 8 | 查看 `access.log` | 每次觀看都有一行：時間、帳號、IP、動作 |

## 四、之後更新資料

校務研究端執行：
```
python tools/build_data.py --sql
python tools/export_site.py
```
會產生 `匯出/okr_data_YYYYMMDD.js`。**只要把它改名為 `okr_data.js`，覆蓋伺服器上的資料檔**（`config.php` 的 `data_file` 位置）即可，不需要動其他檔案。頁面會依資料檔修改時間自動更新版本，使用者不必清快取。

若儀表板程式本身有改版（`js/app.js`、`css/styles.css`、`index.php` 有變動），再用新的部署包覆蓋 `okr` 資料夾，**但保留伺服器上的 `config.php`**（不要被覆蓋掉）。

## 五、安全設計重點

- 網站上**只有彙總人數**；學號、逐筆資料、資料庫帳密都不在部署包內。
- 資料不是靜態檔案公開：必須經過 `okr-data.php` 的登入與名單檢查。
- 回應標頭：`Cache-Control: no-store`（瀏覽器與代理不快取）、`X-Frame-Options: SAMEORIGIN`（不可被外站嵌入）。
- 浮水印顯示登入者姓名與時間，降低截圖外流風險，外流時也可追查。
- 頁面會從 Google Fonts、unpkg、cdnjs 載入字型與圖表套件，從國土測繪中心載入地圖底圖。**不會傳送任何儀表板資料**到這些網站；若需完全內網化，可將這些套件改放在 irsys 伺服器上。
