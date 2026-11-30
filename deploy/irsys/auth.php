<?php
/*
 * 共用：載入 WordPress、權限判斷、存取紀錄、安全標頭
 * 只能被 index.php / okr-data.php 引用，直接開啟會回 403。
 */
if (!defined('OKR_GATE')) {
    http_response_code(403);
    exit;
}

$OKR = require __DIR__ . '/config.php';

if (!is_file($OKR['wp_load'])) {
    http_response_code(500);
    exit('找不到 WordPress（請檢查 config.php 的 wp_load 設定）');
}
require_once $OKR['wp_load'];

/** 是否允許觀看：指定帳號或指定角色 */
function okr_user_allowed($user, $OKR)
{
    if (!$user || empty($user->ID)) {
        return false;
    }
    if (in_array($user->user_login, (array) $OKR['allowed_users'], true)) {
        return true;
    }
    return count(array_intersect((array) $user->roles, (array) $OKR['allowed_roles'])) > 0;
}

/** 是否可匯出 CSV */
function okr_can_export($user, $OKR)
{
    return $user && !empty($user->ID)
        && count(array_intersect((array) $user->roles, (array) $OKR['export_roles'])) > 0;
}

/** 存取紀錄：時間、帳號、IP、動作 */
function okr_log($OKR, $user, $action)
{
    if (empty($OKR['log_file'])) {
        return;
    }
    $login = ($user && !empty($user->ID)) ? $user->user_login : '-';
    $ip = isset($_SERVER['REMOTE_ADDR']) ? $_SERVER['REMOTE_ADDR'] : '-';
    $line = date('Y-m-d H:i:s') . "\t" . $login . "\t" . $ip . "\t" . $action . "\n";
    @file_put_contents($OKR['log_file'], $line, FILE_APPEND | LOCK_EX);
}

/** 安全標頭：不快取、不允許被其他網站嵌入 */
function okr_headers()
{
    header('X-Content-Type-Options: nosniff');
    header('X-Frame-Options: SAMEORIGIN');
    header('Referrer-Policy: same-origin');
    header('Cache-Control: no-store, private');
}
