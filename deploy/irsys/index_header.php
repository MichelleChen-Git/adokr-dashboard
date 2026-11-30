<?php
/*
 * 儀表板頁面（由 tools/export_site.py 自動組成 index.php，請勿直接編輯 index.php）
 * 未登入 → 導向 WordPress 登入頁；已登入但不在允許名單 → 顯示無權限。
 */
define('OKR_GATE', 1);
require __DIR__ . '/auth.php';

okr_headers();

if (!is_user_logged_in()) {
    auth_redirect(); // 導向 wp-login.php，登入後回到本頁
    exit;
}

$okr_user = wp_get_current_user();
if (!okr_user_allowed($okr_user, $OKR)) {
    okr_log($OKR, $okr_user, 'DENIED page');
    http_response_code(403);
    header('Content-Type: text/html; charset=utf-8');
    echo '<!doctype html><html lang="zh-Hant"><meta charset="utf-8"><title>無權限</title>'
       . '<body style="font-family:sans-serif;padding:40px;text-align:center">'
       . '<h1>無權限檢視此儀表板</h1><p>如需開通，請洽校務研究辦公室。</p></body></html>';
    exit;
}

okr_log($OKR, $okr_user, 'VIEW page');
$okr_viewer = [
    'name' => $okr_user->display_name ? $okr_user->display_name : $okr_user->user_login,
    'canExport' => okr_can_export($okr_user, $OKR),
];
$okr_ver = is_file($OKR['data_file']) ? filemtime($OKR['data_file']) : time();
header('Content-Type: text/html; charset=utf-8');
?>
