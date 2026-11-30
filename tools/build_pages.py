"""
產生 GitHub Pages 用的「加密版」儀表板（輸出到 docs/ 資料夾）
用法（在專案資料夾執行）：  python tools/build_pages.py
  → 會請你輸入密碼（輸入時不顯示），之後打開網站要輸入同一組密碼才看得到資料。

安全設計：
- 資料先壓縮，再用 AES-256-GCM 加密；金鑰由密碼經 PBKDF2-SHA256（200 萬次）產生。
- docs/ 裡只有加密後的資料（data/data.enc.js），沒有明文 data.js；密碼不會寫進任何檔案。
- 網站與 repo 是公開的，任何人都能下載加密檔離線猜密碼：密碼至少 6 字元，建議英文＋數字混合、不要用生日或常見字，並只告訴有權限的人。
- 換密碼：重新執行本程式、輸入新密碼，再推上 GitHub 即可。

需要套件：cryptography（pip install cryptography）
"""
import base64, getpass, gzip, json, os, re, shutil, secrets, datetime

from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.pbkdf2 import PBKDF2HMAC

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "docs")
ITER = 2_000_000   # 每次猜密碼都要算這麼多次，密碼較短時用來拖慢破解
MIN_LEN = 6


def read(rel):
    with open(os.path.join(ROOT, rel), encoding="utf-8") as f:
        return f.read()


def ask_password():
    while True:
        p1 = getpass.getpass(f"請設定網站密碼（至少 {MIN_LEN} 字元，建議英文＋數字，輸入時不會顯示）：")
        if len(p1) < MIN_LEN:
            print(f"密碼太短，請至少 {MIN_LEN} 個字元。"); continue
        if p1.isdigit() or p1.isalpha():
            print("提醒：只有數字或只有英文較容易被猜中，建議英文與數字混合。")
        p2 = getpass.getpass("請再輸入一次確認：")
        if p1 != p2:
            print("兩次輸入不同，請重新設定。"); continue
        return p1


def encrypt(plain: bytes, password: str) -> dict:
    salt, iv = secrets.token_bytes(16), secrets.token_bytes(12)
    key = PBKDF2HMAC(algorithm=hashes.SHA256(), length=32, salt=salt, iterations=ITER).derive(password.encode("utf-8"))
    ct = AESGCM(key).encrypt(iv, plain, None)
    b64 = lambda b: base64.b64encode(b).decode("ascii")
    return {"v": 1, "iter": ITER, "salt": b64(salt), "iv": b64(iv), "ct": b64(ct)}


GATE = r"""<div id="gate" style="position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:#0f2e3a;font-family:'Noto Sans TC','Microsoft JhengHei',sans-serif">
    <form id="gateForm" style="background:#fff;border-radius:14px;padding:28px 30px;width:min(360px,calc(100vw - 32px));box-shadow:0 10px 40px rgba(0,0,0,.35)">
      <h2 style="margin:0 0 6px;font-size:1.15rem;color:#0f2e3a">東海大學招好招滿 OKR 儀表板</h2>
      <p style="margin:0 0 16px;color:#5b6b73;font-size:.85rem">校內彙總資料，請輸入密碼檢視</p>
      <input id="gatePw" type="password" autocomplete="current-password" placeholder="密碼" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #c9d3d8;border-radius:8px;font-size:1rem" autofocus>
      <button id="gateBtn" type="submit" style="margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:#0f7c86;color:#fff;font-size:1rem;cursor:pointer">進入</button>
      <p id="gateMsg" style="min-height:1.2em;margin:10px 0 0;color:#c0392b;font-size:.85rem"></p>
    </form>
  </div>
  <script>
  (function () {
    var ENC = window.DATA_ENC, APP = "__APP__";
    var b = function (s) { return Uint8Array.from(atob(s), function (c) { return c.charCodeAt(0); }); };
    var msg = document.getElementById("gateMsg"), btn = document.getElementById("gateBtn"), pw = document.getElementById("gatePw");
    async function unlock(password) {
      var base = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveKey"]);
      var key = await crypto.subtle.deriveKey({ name: "PBKDF2", salt: b(ENC.salt), iterations: ENC.iter, hash: "SHA-256" }, base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]);
      var gz = await crypto.subtle.decrypt({ name: "AES-GCM", iv: b(ENC.iv) }, key, b(ENC.ct));
      var text = await new Response(new Blob([gz]).stream().pipeThrough(new DecompressionStream("gzip"))).text();
      window.DATA = JSON.parse(text);
      try { sessionStorage.setItem("okrPw", password); } catch (e) {}
      document.getElementById("gate").remove();
      var s = document.createElement("script"); s.src = APP; document.body.appendChild(s);
    }
    async function go(password, silent) {
      btn.disabled = true; btn.textContent = "解密中…"; msg.textContent = "";
      try { await unlock(password); }
      catch (e) { try { sessionStorage.removeItem("okrPw"); } catch (x) {} if (!silent) msg.textContent = "密碼錯誤，請再試一次"; btn.disabled = false; btn.textContent = "進入"; pw.select(); }
    }
    document.getElementById("gateForm").onsubmit = function (e) { e.preventDefault(); if (pw.value) go(pw.value); };
    var saved = null; try { saved = sessionStorage.getItem("okrPw"); } catch (e) {}
    if (saved) go(saved, true);
  })();
  </script>"""


def main():
    data_js = read("data/data.js")
    m = re.search(r"window\.DATA\s*=\s*(\{.*\})\s*;?\s*$", data_js, re.S)
    if not m:
        raise SystemExit("data/data.js 格式不符，請先執行 python tools/build_data.py")
    obj = json.loads(m.group(1))           # 確認是合法 JSON
    plain = gzip.compress(json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode("utf-8"), 9)

    password = ask_password()
    enc = encrypt(plain, password)
    del password

    stamp = datetime.datetime.now().strftime("%Y%m%d%H%M%S")
    html = read("index.html")
    app_m = re.search(r'<script src="(js/app\.js[^"]*)"></script>', html)
    if not app_m or not re.search(r'<script src="data/data\.js[^"]*"></script>', html):
        raise SystemExit("index.html 的 <script> 格式與預期不同")
    html = re.sub(r'<script src="data/data\.js[^"]*"></script>', f'<script src="data/data.enc.js?v={stamp}"></script>', html)
    html = html.replace(app_m.group(0), GATE.replace("__APP__", app_m.group(1)))
    html = html.replace('<meta name="viewport"', '<meta name="robots" content="noindex, nofollow">\n  <meta name="viewport"', 1)

    # 直接覆蓋檔案，不刪除資料夾（OneDrive 同步中刪資料夾常會「存取被拒」）
    for sub in ("data", "css", "js"):
        os.makedirs(os.path.join(OUT, sub), exist_ok=True)
    with open(os.path.join(OUT, "index.html"), "w", encoding="utf-8") as f:
        f.write(html)
    with open(os.path.join(OUT, "data", "data.enc.js"), "w", encoding="utf-8") as f:
        f.write("/* 加密資料：需輸入密碼才能解開（tools/build_pages.py 產生） */\nwindow.DATA_ENC = " + json.dumps(enc) + ";\n")
    shutil.copy(os.path.join(ROOT, "css", "styles.css"), os.path.join(OUT, "css", "styles.css"))
    shutil.copy(os.path.join(ROOT, "js", "app.js"), os.path.join(OUT, "js", "app.js"))
    with open(os.path.join(OUT, ".nojekyll"), "w") as f:
        f.write("")
    with open(os.path.join(OUT, "robots.txt"), "w") as f:
        f.write("User-agent: *\nDisallow: /\n")

    kb = round(os.path.getsize(os.path.join(OUT, "data", "data.enc.js")) / 1024)
    print(f"完成：docs/ 已更新（加密資料 {kb} KB）。")
    print("接著推上 GitHub：git add -A ; git commit -m \"更新網站\" ; git push")


if __name__ == "__main__":
    main()
