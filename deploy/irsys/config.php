<?php
/*
 * 招好招滿 OKR 儀表板：伺服器設定（請資訊單位依環境修改）
 * 更新資料時「不要」覆蓋這個檔案。
 */
return [
    // WordPress 的 wp-load.php 位置。
    // 本資料夾（okr）放在 WordPress 根目錄底下時，維持預設即可。
    'wp_load' => __DIR__ . '/../wp-load.php',

    // 儀表板資料檔位置。
    // 強烈建議改到「網站根目錄以外」的路徑，例如 '/var/okr-private/okr_data.js'
    // 預設放在 okr/data/，由 okr/data/.htaccess 擋掉直接下載（僅適用 Apache）。
    'data_file' => __DIR__ . '/data/okr_data.js',

    // 存取紀錄檔（誰、何時、從哪個 IP 看了儀表板）。設為 '' 則不記錄。
    // 同樣建議放在網站根目錄以外。
    'log_file' => __DIR__ . '/data/access.log',

    // 允許觀看的 WordPress 角色（符合任一即可）。
    // 建議新增一個專用角色（例如 okr_viewer）指派給校長與一級主管。
    'allowed_roles' => ['administrator', 'okr_viewer'],

    // 額外允許的個別帳號（WordPress 使用者名稱 user_login），例如 ['president', 'vp_academic']
    'allowed_users' => [],

    // （已停用）儀表板已移除「匯出本頁表格 CSV」按鈕，此設定目前不影響畫面，保留以免舊設定檔出錯。
    'export_roles' => ['administrator'],
];
