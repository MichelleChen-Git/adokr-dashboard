"""
產生「主機版」上傳包（學校主機的校務研究系統入口，由入口負責登入與權限）
用法（在專案資料夾執行）：  python tools/pack_host.py
  → 產生 匯出/主機版/adokr-YYYYMMDD-HHMM.zip

與 GitHub 版不同：
- 沒有密碼頁、沒有解密程式，開啟後直接顯示儀表板。
- 資料是未加密的 data/data.js（只有彙總人數）。→ 這個 zip 絕對不可 commit 或放上 GitHub。

zip 在主機家目錄 /home/thuirai/ 解壓縮，內容固定為：
  portal-data/sites/adokr/index.html
  portal-data/sites/adokr/css/styles.css
  portal-data/sites/adokr/js/app.js
  portal-data/sites/adokr/data/data.js
打包後自動檢查結構，不符合就刪掉 zip 並停止。

前提：data/data.js 是最新的（先跑 python tools/build_data.py --sql）。
"""
import datetime, json, os, re, sys, zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT_DIR = os.path.join(ROOT, "匯出", "主機版")
PREFIX = "portal-data/sites/adokr/"

# 打包的檔案：(專案內路徑, zip 內相對於 PREFIX 的路徑)
FILES = [
    ("index.html", "index.html"),
    ("css/styles.css", "css/styles.css"),
    ("js/app.js", "js/app.js"),
    ("data/data.js", "data/data.js"),
]
DIRS = ["", "css/", "js/", "data/"]          # 只建 adokr 底下的資料夾，不動 portal-data、sites 本身的權限
FILE_MODE, DIR_MODE = 0o644, 0o755

# 資料欄位名稱黑名單（個資明細）
BAD_COLS = re.compile(r"學號|姓名|身分證|生日|電話|地址|email|備註|^sid$|^stuno$|^idno$", re.I)
# 主機版不應出現的加密／密碼頁程式
BAD_HTML = ["DATA_ENC", "okrPw", "data.enc.js", "crypto.subtle", "unlockForm"]


def fail(msg, out=None):
    if out and os.path.exists(out):
        os.remove(out)
    sys.exit(f"[停止] {msg}" + ("（已刪除不合格的 zip）" if out else ""))


def read_text(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def load_data():
    txt = read_text("data/data.js")
    m = re.search(r"window\.DATA\s*=\s*", txt)
    if not m:
        fail("data/data.js 格式不對（找不到 window.DATA =），請重新執行 build_data.py")
    body = txt[m.end():].rstrip().rstrip(";")
    try:
        return json.loads(body)
    except ValueError:
        fail("data/data.js 無法解析，請重新執行 build_data.py")


def check_sources():
    for src, _ in FILES:
        if not os.path.isfile(os.path.join(ROOT, src)):
            fail(f"找不到 {src}")
    html = read_text("index.html")
    for bad in BAD_HTML:
        if bad in html:
            fail(f"index.html 含有密碼頁／解密程式（{bad}），應使用專案根目錄的一般版")
    # 本地資源必須是相對路徑（不可 / 開頭）；https:// 外部套件不受影響
    for ref in re.findall(r'(?:src|href)\s*=\s*"([^"]*)"', html):
        if ref.startswith("/") and not ref.startswith("//"):
            fail(f"index.html 有以 / 開頭的路徑：{ref}")
        if not re.match(r"https?://", ref) and ref.split("?")[0] not in {d for _, d in FILES}:
            fail(f"index.html 引用了未打包的檔案：{ref}")
    data = load_data()
    for key, t in data.items():
        if isinstance(t, dict) and "cols" in t:
            bad = [c for c in t["cols"] if BAD_COLS.search(str(c))]
            if bad:
                fail(f"資料表 {key} 含有個資欄位 {bad}，不可打包")


def info(name, mode, is_dir=False):
    zi = zipfile.ZipInfo(name, date_time=datetime.datetime.now().timetuple()[:6])
    zi.create_system = 3                    # Unix，讓權限在主機上生效
    zi.external_attr = ((0o040000 if is_dir else 0o100000) | mode) << 16
    if is_dir:
        zi.external_attr |= 0x10            # MS-DOS 目錄旗標
    else:
        zi.compress_type = zipfile.ZIP_DEFLATED
    return zi


def build(out):
    with zipfile.ZipFile(out, "w") as zf:
        for d in DIRS:
            zf.writestr(info(PREFIX + d, DIR_MODE, is_dir=True), b"")
        for src, dst in FILES:
            with open(os.path.join(ROOT, src), "rb") as f:
                zf.writestr(info(PREFIX + dst, FILE_MODE), f.read())


def verify(out):
    """第 4、5 點：完整路徑、第一層只有 portal-data、不含禁止檔案、權限正確。"""
    with zipfile.ZipFile(out) as zf:
        infos = zf.infolist()
        names = [i.filename for i in infos]
        if zf.testzip() is not None:
            fail("zip 損毀", out)
    expected = {PREFIX + d for d in DIRS} | {PREFIX + d for _, d in FILES}
    if set(names) != expected or len(names) != len(expected):
        fail(f"zip 內容與預期不符：多了 {sorted(set(names) - expected)}，少了 {sorted(expected - set(names))}", out)
    if {n.split("/")[0] for n in names} != {"portal-data"}:
        fail("zip 第一層不是只有 portal-data", out)
    for i in infos:
        n = i.filename
        if "\\" in n or n.startswith("/") or ".." in n.split("/"):
            fail(f"路徑格式不對：{n}", out)
        if not n.startswith(PREFIX):
            fail(f"含有 {PREFIX} 以外的檔案：{n}", out)
        low = n.lower()
        if "public_html" in low or low.endswith((".htaccess", "robots.txt", ".xlsx", ".xls", ".csv")):
            fail(f"含有禁止的檔案：{n}", out)
        mode = (i.external_attr >> 16) & 0o777
        want = DIR_MODE if n.endswith("/") else FILE_MODE
        if mode != want:
            fail(f"權限不對：{n} 是 {oct(mode)}，應為 {oct(want)}", out)
    return infos


def main():
    check_sources()
    os.makedirs(OUT_DIR, exist_ok=True)
    stamp = datetime.datetime.now().strftime("%Y%m%d-%H%M")
    out = os.path.join(OUT_DIR, f"adokr-{stamp}.zip")
    build(out)
    infos = verify(out)
    print(f"完成並通過檢查：{out}（{round(os.path.getsize(out) / 1024)} KB）")
    for i in infos:
        mode = oct((i.external_attr >> 16) & 0o777)[2:]
        print(f"  {mode}  {i.filename}")
    print("在 cPanel 檔案管理員的家目錄 /home/thuirai/ 上傳並解壓縮即可。此檔含未加密資料，請勿上傳 GitHub。")


if __name__ == "__main__":
    main()
