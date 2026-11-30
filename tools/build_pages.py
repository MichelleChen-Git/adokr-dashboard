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


# 密碼頁背景：東海校園意象（晨光、大度山坡、相思樹林、路思義教堂的金黃琉璃瓦），自繪 SVG，不使用外部圖片
GATE = r"""<div id="gate" style="position:fixed;inset:0;z-index:9999;display:flex;align-items:center;justify-content:center;background:linear-gradient(180deg,#fff6e6 0%,#fdf0dc 38%,#eef6ec 100%);font-family:'Noto Sans TC','Microsoft JhengHei',sans-serif;overflow:hidden">
    <svg id="gateBg" aria-hidden="true" viewBox="0 0 1440 900" preserveAspectRatio="xMidYMax slice" style="position:absolute;inset:0;width:100%;height:100%">
      <defs>
        <radialGradient id="gSun" cx="50%" cy="50%" r="50%"><stop offset="0" stop-color="#ffe6a8" stop-opacity=".95"/><stop offset="1" stop-color="#ffe6a8" stop-opacity="0"/></radialGradient>
        <linearGradient id="gTileL" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#f3cf6b"/><stop offset="1" stop-color="#d9a441"/></linearGradient>
        <linearGradient id="gTileR" x1="1" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#e2b34f"/><stop offset="1" stop-color="#b98532"/></linearGradient>
        <pattern id="pTile" width="22" height="22" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="22" height="22" fill="none" stroke="#fff3cf" stroke-opacity=".45" stroke-width="1.4"/></pattern>
      </defs>
      <circle cx="1130" cy="250" r="230" fill="url(#gSun)"/>
      <!-- 大度山坡 -->
      <path d="M0 640 C 220 590 420 600 640 630 C 860 660 1080 600 1440 560 L1440 900 L0 900 Z" fill="#d7ead4"/>
      <!-- 路思義教堂（雙曲面，兩片牆中間一道光縫） -->
      <g transform="translate(1085 0)">
        <path d="M-205 790 C -130 770 -45 640 -7 380 L -7 790 Z" fill="url(#gTileL)"/>
        <path d="M-205 790 C -130 770 -45 640 -7 380 L -7 790 Z" fill="url(#pTile)"/>
        <path d="M205 790 C 130 770 45 640 7 380 L 7 790 Z" fill="url(#gTileR)"/>
        <path d="M205 790 C 130 770 45 640 7 380 L 7 790 Z" fill="url(#pTile)"/>
        <path d="M-7 380 L -7 790 M7 380 L7 790" stroke="#fff8e2" stroke-width="1.5" opacity=".8"/>
        <rect x="-225" y="786" width="450" height="10" rx="3" fill="#c9b38c"/>
      </g>
      <!-- 相思樹林 -->
      <g fill="#86b98d">
        <ellipse cx="860" cy="700" rx="70" ry="44"/><ellipse cx="910" cy="676" rx="54" ry="38"/>
        <ellipse cx="1300" cy="690" rx="80" ry="48"/><ellipse cx="1360" cy="664" rx="56" ry="40"/>
        <ellipse cx="150" cy="680" rx="90" ry="52"/><ellipse cx="80" cy="650" rx="60" ry="42"/><ellipse cx="230" cy="660" rx="58" ry="40"/>
        <ellipse cx="470" cy="700" rx="64" ry="40"/>
      </g>
      <g fill="#6aa476">
        <ellipse cx="885" cy="712" rx="44" ry="26"/><ellipse cx="1325" cy="706" rx="52" ry="28"/><ellipse cx="160" cy="700" rx="62" ry="30"/><ellipse cx="485" cy="716" rx="40" ry="24"/>
      </g>
      <g stroke="#7a6248" stroke-width="7" stroke-linecap="round">
        <path d="M885 730 L885 790"/><path d="M1325 726 L1325 795"/><path d="M160 716 L160 790"/><path d="M485 732 L485 790"/>
      </g>
      <!-- 文理大道草坪 -->
      <path d="M0 780 C 300 760 600 770 900 790 C 1100 802 1280 796 1440 780 L1440 900 L0 900 Z" fill="#bcdcbc"/>
      <path d="M0 840 C 360 820 760 830 1100 850 C 1240 858 1360 854 1440 846 L1440 900 L0 900 Z" fill="#a8d1aa"/>
    </svg>
    <form id="gateForm" style="position:relative;background:rgba(255,255,255,.92);backdrop-filter:blur(6px);border:1px solid rgba(255,255,255,.8);border-radius:16px;padding:28px 30px;width:min(360px,calc(100vw - 32px));box-shadow:0 12px 40px rgba(120,90,40,.18)">
      <h2 style="margin:0 0 6px;font-size:1.15rem;color:#0f2e3a">東海大學招好招滿 OKR 儀表板</h2>
      <p style="margin:0 0 16px;color:#5b6b73;font-size:.85rem">校內彙總資料，請輸入密碼檢視</p>
      <input id="gatePw" type="password" autocomplete="current-password" placeholder="密碼" style="width:100%;box-sizing:border-box;padding:10px 12px;border:1px solid #c9d3d8;border-radius:8px;font-size:1rem" autofocus>
      <button id="gateBtn" type="submit" style="margin-top:12px;width:100%;padding:10px;border:0;border-radius:8px;background:#0f7c86;color:#fff;font-size:1rem;cursor:pointer">進入</button>
      <p id="gateMsg" style="min-height:1.2em;margin:10px 0 0;color:#c0392b;font-size:.85rem"></p>
      <p style="margin:14px 0 0;padding-top:12px;border-top:1px solid #e3e9ec;color:#5b6b73;font-size:.8rem;text-align:center">如有任何問題，請聯繫 永續處校務研究組</p>
    </form>
  </div>
  <script>
  (function () {
    var ENC = window.DATA_ENC, APP = "__APP__";
    // 手機等直式畫面：背景改以路思義教堂為中心，避免教堂被裁掉
    var bg = document.getElementById("gateBg");
    function fitBg() { var w = innerWidth, h = innerHeight; if (w >= h) { bg.setAttribute("viewBox", "0 0 1440 900"); bg.setAttribute("preserveAspectRatio", "xMidYMax slice"); return; }
      var vw = Math.max(480, Math.round(900 * w / h)); bg.setAttribute("viewBox", Math.min(1440 - vw, Math.max(0, 1085 - vw / 2)) + " 0 " + vw + " 900"); bg.setAttribute("preserveAspectRatio", "xMidYMax slice"); }
    fitBg(); addEventListener("resize", fitBg);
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
