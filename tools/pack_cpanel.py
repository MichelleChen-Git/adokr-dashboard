"""
把 GitHub 網站用的「加密版」（docs/ 資料夾）打包成 cPanel 上傳用的 zip
用法（在專案資料夾執行）：  python tools/pack_cpanel.py
  → 產生 匯出/cPanel上傳包_YYYYMMDD.zip

前提：先執行過 python tools/build_pages.py（docs/ 是用網站密碼加密好的版本）。
zip 內不含明文 data.js、Excel 或建置程式，只有網頁檔與加密資料。

cPanel 上傳步驟：
  1. cPanel →「檔案管理員」→ 進入 public_html → 新增資料夾 adokr-dashboard（第一次才需要）
  2. 進入 adokr-dashboard → 上傳 zip → 對 zip 按右鍵「解壓縮」到目前資料夾 → 刪掉 zip
  3. 打開 https://你的網域/adokr-dashboard/ ，輸入網站密碼
"""
import datetime, os, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DOCS = os.path.join(ROOT, "docs")
OUT_DIR = os.path.join(ROOT, "匯出")

# 禁止列出資料夾內容、請搜尋引擎不要收錄（主機不支援時刪掉 .htaccess 即可）
HTACCESS = """Options -Indexes
<IfModule mod_headers.c>
  Header set X-Robots-Tag "noindex, nofollow"
</IfModule>
"""


def main():
    need = ["index.html", "data/data.enc.js", "js/app.js", "css/styles.css"]
    for rel in need:
        if not os.path.exists(os.path.join(DOCS, rel)):
            raise SystemExit(f"找不到 docs/{rel}，請先執行 python tools/build_pages.py")
    with open(os.path.join(DOCS, "data", "data.enc.js"), encoding="utf-8") as f:
        if "window.DATA_ENC" not in f.read(200):
            raise SystemExit("docs/data/data.enc.js 不是加密檔，請重新執行 python tools/build_pages.py")

    os.makedirs(OUT_DIR, exist_ok=True)
    stamp = datetime.date.today().strftime("%Y%m%d")
    out = os.path.join(OUT_DIR, f"cPanel上傳包_{stamp}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
        for base, _, files in os.walk(DOCS):
            for n in files:
                if n == ".nojekyll":          # 只有 GitHub Pages 需要
                    continue
                full = os.path.join(base, n)
                zf.write(full, arcname=os.path.relpath(full, DOCS).replace(os.sep, "/"))
        zf.writestr(".htaccess", HTACCESS)
    print(f"完成：{out}（{round(os.path.getsize(out) / 1024)} KB）")
    print("上傳到 cPanel 的 public_html/adokr-dashboard/ 後解壓縮即可。")


if __name__ == "__main__":
    main()
