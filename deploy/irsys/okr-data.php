<?php
/*
 * 儀表板資料：只有已登入且在允許名單內的使用者才拿得到。
 * 其他人（含知道網址者）一律回 403。
 */
define('OKR_GATE', 1);
require __DIR__ . '/auth.php';

okr_headers();
header('Content-Type: application/javascript; charset=utf-8');

$user = wp_get_current_user();
if (!is_user_logged_in() || !okr_user_allowed($user, $OKR)) {
    okr_log($OKR, $user, 'DENIED data');
    http_response_code(403);
    echo '/* 403 Forbidden */';
    exit;
}
if (!is_readable($OKR['data_file'])) {
    http_response_code(500);
    echo '/* 資料檔不存在，請檢查 config.php 的 data_file */';
    exit;
}

okr_log($OKR, $user, 'DATA');
readfile($OKR['data_file']);
