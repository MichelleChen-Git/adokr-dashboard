"""
匯出儀表板給其他電腦觀看（只包含網頁檔，不含 Excel、帳密或建置程式）
用法（在專案資料夾執行）：  python tools/export_site.py

產生於「匯出」資料夾：
  1. 招好招滿OKR儀表板_YYYYMMDD.html  單一檔案版：雙擊即可開啟，最方便傳給別人
  2. 招好招滿OKR儀表板_YYYYMMDD.zip   資料夾版：index.html + css + js + data，適合交給資訊單位放上伺服器
兩者都需要連網（載入字型、圖表與地圖套件）。
"""
import os, re, datetime, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "匯出")
FILES = ["index.html", "css/styles.css", "js/app.js", "data/data.js"]

def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()

def main():
    for rel in FILES:
        if not os.path.exists(os.path.join(ROOT, rel)):
            raise SystemExit(f"找不到 {rel}，請先執行 python tools/build_data.py")
    os.makedirs(OUT_DIR, exist_ok=True)
    stamp = datetime.date.today().strftime("%Y%m%d")
    base = f"招好招滿OKR儀表板_{stamp}"

    # 1) 單一檔案版：把 css、資料、程式直接嵌入 HTML
    html = read("index.html")
    css = read("css/styles.css")
    safe_js = lambda s: s.replace("</script", "<\\/script")  # 避免內容提前結束 <script>
    html = re.sub(r'<link rel="stylesheet" href="css/styles\.css[^"]*">', lambda m: f"<style>\n{css}\n</style>", html)
    html = re.sub(r'<script src="data/data\.js[^"]*"></script>', lambda m: f"<script>\n{safe_js(read('data/data.js'))}\n</script>", html)
    html = re.sub(r'<script src="js/app\.js[^"]*"></script>', lambda m: f"<script>\n{safe_js(read('js/app.js'))}\n</script>", html)
    if 'src="data/' in html or 'href="css/' in html or 'src="js/' in html:
        raise SystemExit("嵌入失敗：index.html 的檔案連結格式與預期不同")
    single = os.path.join(OUT_DIR, base + ".html")
    with open(single, "w", encoding="utf-8") as f:
        f.write(html)

    # 2) 資料夾版 zip
    z = os.path.join(OUT_DIR, base + ".zip")
    with zipfile.ZipFile(z, "w", zipfile.ZIP_DEFLATED) as zf:
        for rel in FILES:
            zf.write(os.path.join(ROOT, rel), arcname=f"{base}/{rel}")

    kb = lambda p: round(os.path.getsize(p) / 1024)
    print("匯出完成：")
    print(f"  單一檔案版：{single}（{kb(single)} KB）")
    print(f"  資料夾版：  {z}（{kb(z)} KB）")

    # 3) irsys 部署包（WordPress 登入保護）
    pkg, upd = build_irsys(base, stamp)
    print(f"  irsys 部署包（第一次安裝）：{pkg}（{kb(pkg)} KB）")
    print(f"  irsys 資料更新檔（之後每次更新只換這個）：{upd}（{kb(upd)} KB）")
    print("提醒：內容為校內彙總資料，請只分享給有權限的人，勿上傳公開網站。")


def build_irsys(base, stamp):
    dep = os.path.join(ROOT, "deploy", "irsys")
    dread = lambda n: open(os.path.join(dep, n), encoding="utf-8").read()

    # index.php ＝ 登入檢查（index_header.php）＋ 儀表板 HTML（資料改由 okr-data.php 提供）
    html = read("index.html")
    if "<?" in html:
        raise SystemExit("index.html 內含 <? 字元，無法安全轉成 PHP")
    viewer = '<script>window.OKR_VIEWER = <?php echo wp_json_encode($okr_viewer); ?>;</script>\n  '
    html, n = re.subn(r'<script src="data/data\.js[^"]*"></script>',
                      lambda m: viewer + '<script src="okr-data.php?v=<?php echo (int) $okr_ver; ?>"></script>', html)
    if n != 1:
        raise SystemExit("index.html 找不到 data/data.js 的 <script>，無法產生 index.php")
    index_php = dread("index_header.php") + html

    root = "okr"
    pkg = os.path.join(OUT_DIR, f"irsys部署包_{stamp}.zip")
    with zipfile.ZipFile(pkg, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr(f"{root}/index.php", index_php)
        for n in ("auth.php", "okr-data.php", "config.php"):
            zf.writestr(f"{root}/{n}", dread(n))
        zf.writestr(f"{root}/.htaccess", dread("htaccess_root.txt"))
        zf.writestr(f"{root}/data/.htaccess", dread("htaccess_data.txt"))
        zf.write(os.path.join(ROOT, "data", "data.js"), arcname=f"{root}/data/okr_data.js")
        zf.write(os.path.join(ROOT, "css", "styles.css"), arcname=f"{root}/css/styles.css")
        zf.write(os.path.join(ROOT, "js", "app.js"), arcname=f"{root}/js/app.js")
        guide = os.path.join(ROOT, "deploy", "irsys部署說明.md")
        if os.path.exists(guide):
            zf.write(guide, arcname="irsys部署說明.md")

    # 之後只需更新資料：一個檔案，覆蓋伺服器上的 okr_data.js
    upd = os.path.join(OUT_DIR, f"okr_data_{stamp}.js")
    with open(upd, "w", encoding="utf-8") as f:
        f.write(read("data/data.js"))
    return pkg, upd


if __name__ == "__main__":
    main()
