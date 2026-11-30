"""
把資料夾裡的 Excel（以及資料庫）轉成儀表板用的 data/data.js
用法（在專案資料夾執行）：
  python tools/build_data.py          全部讀 Excel
  python tools/build_data.py --sql    直接查資料庫（執行時輸入一次帳密，不會存檔）

--sql 時的資料來源：
  資料庫：生源、註冊率（系）、就學穩定度（系院與休退學明細）、學業預警、原住民、獎學金、社團、新聞
  手動維護的 Excel（必要）：
    註冊率.xlsx      →「註冊率(院)」「註冊率(校)」工作表
    就學穩定度.xlsx  →「就學穩定度(校)」工作表（教育部大專校院公開資料，每年手動輸入）
  選用的 Excel（有就讀）：院系對照表.xlsx、學餐滿意度調查_*.xlsx、*校園環境滿意度調查*.xlsx
資料更新後重跑一次即可，網頁不用改。
所有輸出都是彙總後的人數，不含學號。
"""
import json, os, re, sys, datetime
import pandas as pd
import openpyxl

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
os.chdir(ROOT)
OUT = os.path.join(ROOT, "data", "data.js")
log = lambda *a: print(*a, flush=True)

# ---------- 名稱正規化 ----------
COLLEGE_ALIAS = {"社會科學院": "社會科學學院", "農學院": "農業暨健康學院"}
def college(x):
    x = "" if x is None or pd.isna(x) else str(x).strip()
    x = x if x not in ("", "nan", "None", "<NA>") else "未分類"
    return COLLEGE_ALIAS.get(x, x)

DEPT_RE = re.compile(r"^(.+?(?:學士學位學程|學位學程|英語學士班|學系|系))")
def dept(x):
    x = "" if x is None or pd.isna(x) else str(x).strip()
    if x in ("", "nan", "None", "<NA>"): return "未分類"
    m = DEPT_RE.match(x)
    return m.group(1) if m else x

def num(v):
    try:
        f = float(v)
        return None if f != f else round(f, 2)
    except (TypeError, ValueError):
        return None

import decimal
def _jsonable(v):
    if v is None: return None
    if isinstance(v, decimal.Decimal): v = float(v)          # SQL Server 的 DECIMAL
    if isinstance(v, float) and v != v: return None
    if v is pd.NA: return None
    return v.item() if hasattr(v, "item") else v
def records(df, cols):
    return [[_jsonable(v) for v in r] for r in df[cols].itertuples(index=False)]

def read_sheet_fast(path, sheet):
    wb = openpyxl.load_workbook(_readable(path) or path, read_only=True, data_only=True)
    it = wb[sheet].iter_rows(values_only=True)
    head = next(it)
    df = pd.DataFrame(it, columns=head)
    wb.close()
    return df

D = {"meta": {"built": datetime.date.today().isoformat()}}

# ---------- 事前檢查：需要的 Excel 都能讀（避免輸入帳密後才失敗） ----------
import shutil, tempfile
_TMP = tempfile.mkdtemp(prefix="okr_build_")
_real_read_excel = pd.read_excel
def _readable(path):
    try:
        with open(path, "rb"):
            return path
    except PermissionError:
        # 檔案在 Excel 中開啟時被鎖住 → 嘗試讀一份暫存複本
        try:
            dst = os.path.join(_TMP, os.path.basename(path))
            shutil.copyfile(path, dst)
            return dst
        except OSError:
            return None
def read_excel_safe(path, *a, **kw):
    p = _readable(path) if isinstance(path, str) else path
    return _real_read_excel(p or path, *a, **kw)
pd.read_excel = read_excel_safe  # 本程式內所有 read_excel 都改用安全版本

# --sql：只需要手動維護的兩個檔（註冊率院校、就學穩定度校）；院系對照表、學餐滿意度有就讀，沒有也可執行
NEEDED = ["註冊率.xlsx", "就學穩定度.xlsx"]
if "--sql" not in sys.argv:
    NEEDED += ["生源資料.xlsx", "學生成績與休學分析.xlsx", "原住民休退學率.xlsx", "獎學金資料.xlsx", "社團參與率.xlsx", "新聞曝光度.xlsx"]
missing = [f for f in NEEDED if not os.path.exists(f)]
locked = [f for f in NEEDED if os.path.exists(f) and _readable(f) is None]
if missing or locked:
    if missing: log("找不到檔案：", "、".join(missing))
    if missing and "--sql" not in sys.argv: log("（這些 Excel 已改由資料庫取得並移到「封存」資料夾，請改用：python tools/build_data.py --sql）")
    if locked: log("下列檔案正在 Excel 中開啟、無法讀取，請先關閉後再執行：", "、".join(locked))
    sys.exit(1)

# ---------- 1. 生源資料 ----------
# 兩種來源，產生相同的三張「彙總表」，後續處理共用：
#   --sql   ：直接查資料庫（執行時輸入帳密，只取回彙總人數）
#   預設    ：讀 生源資料.xlsx
USE_SQL = "--sql" in sys.argv
id2college = {}
_conn = None
def sql_fetch(name):
    """以同一條連線查詢（整次執行只輸入一次帳密）"""
    global _conn
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import sql_source
    if _conn is None:
        _conn = sql_source.connect()
    return sql_source.fetch(_conn, name)

def clean_text(s):
    return s.astype("string").str.strip().replace({"": pd.NA, "NULL": pd.NA, "nan": pd.NA, "None": pd.NA})

def intake_aggs_from_excel():
    global id2college
    st = pd.read_excel("生源資料.xlsx", sheet_name="學生資料", dtype={"高中職畢業代碼": str})
    st = st.rename(columns={"入學年": "y", "學院": "college", "學系全名": "dept", "入學管道": "channel",
                            "通訊縣市_code": "county", "高中職畢業代碼": "code", "高中職畢業全銜": "name"})
    st["n"] = 1
    id2college = dict(zip(st["學號"], st["college"].map(college)))
    a1 = st.groupby(["y", "college", "dept", "channel", "county"], dropna=False)["n"].sum().reset_index()
    a2 = st.groupby(["y", "college", "channel", "code", "name"], dropna=False)["n"].sum().reset_index()
    a3 = st.groupby(["code", "name", "county"], dropna=False)["n"].sum().reset_index()
    unis = pd.read_excel("生源資料.xlsx", sheet_name="學校資料")[["school_name", "kind_type"]]
    return a1, a2, a3, unis

def intake_aggs_from_sql():
    return [sql_fetch(q) for q in ("intake", "schools", "schoolCounty", "universities")]

def normalize(df):
    df = df.copy()
    if "y" in df:
        df["y"] = pd.to_numeric(df["y"], errors="coerce")
        df = df.dropna(subset=["y"]); df["y"] = df["y"].astype(int)
    for c in ("college", "dept", "channel", "county", "code", "name"):
        if c in df: df[c] = clean_text(df[c])
    if "code" in df: df["code"] = df["code"].str.lstrip("0")  # 061318 與 61318 視為同一校
    if "college" in df: df["college"] = df["college"].map(college)
    if "dept" in df: df["dept"] = df["dept"].map(dept)
    if "county" in df: df["county"] = df["county"].fillna("未填").astype(str).str.split("_").str[-1]
    df["n"] = df["n"].astype(int)
    return df

log("生源資料 …（來源：" + ("資料庫" if USE_SQL else "生源資料.xlsx") + "）")
a1, a2, a3, unis = intake_aggs_from_sql() if USE_SQL else intake_aggs_from_excel()
a1, a2, a3 = normalize(a1), normalize(a2), normalize(a3)

# 112 學年起多數學生只有高中代碼沒有校名 → 用同代碼出現最多次的校名補上
named = a2[["code", "name", "n"]].dropna(subset=["code", "name"])
named = named.groupby(["code", "name"])["n"].sum().reset_index().sort_values(["code", "n", "name"], ascending=[True, False, True])
code2name = named.drop_duplicates("code").set_index("code")["name"].to_dict()
def fill_school(df):
    df["school"] = df["name"].fillna(df["code"].map(code2name)).fillna("（未填畢業學校）")
    return df
a2, a3 = fill_school(a2), fill_school(a3)
log("   畢業學校未能對應：", int(a2.loc[a2["school"] == "（未填畢業學校）", "n"].sum()), "/", int(a2["n"].sum()))

g = a1.groupby(["y", "college", "dept", "channel", "county"])["n"].sum().reset_index()
D["intake"] = {"cols": ["y", "college", "dept", "channel", "county", "n"], "rows": records(g, ["y", "college", "dept", "channel", "county", "n"])}
s = a2.groupby(["school", "y", "college", "channel"])["n"].sum().reset_index()
D["schools"] = {"cols": ["school", "y", "college", "channel", "n"], "rows": records(s, ["school", "y", "college", "channel", "n"])}
sc = a3.groupby(["school", "county"])["n"].sum().reset_index().sort_values(["school", "n", "county"], ascending=[True, False, True])
D["schoolCounty"] = sc.drop_duplicates("school").set_index("school")["county"].to_dict()

# ---------- 2. 註冊率 ----------
log("註冊率 …")
# 院、校為手動維護的工作表；--sql 時只讀這兩張
reg = pd.read_excel("註冊率.xlsx", sheet_name=(["註冊率(院)", "註冊率(校)"] if USE_SQL else None))
# 系：SQL（sus_registration_rate）；院、校的「註冊率」仍讀 Excel 工作表（無法由系反推，見說明）
if USE_SQL:
    r = sql_fetch("reg_dept")
else:
    r = reg["註冊率(系)"].rename(columns={"學年度": "y", "系所名稱": "dept", "學院": "college", "註冊率": "rate", "缺額": "vacancy"})
r = r.copy()
r["y"] = pd.to_numeric(r["y"], errors="coerce"); r = r.dropna(subset=["y"]); r["y"] = r["y"].astype(int)
r["rate"] = pd.to_numeric(r["rate"], errors="coerce"); r["vacancy"] = pd.to_numeric(r["vacancy"], errors="coerce").fillna(0).astype(int)
r["dept"] = clean_text(r["dept"]).astype(str)
# 學院以 院系對照表.xlsx 為準（找不到才用原資料的學院欄）
if os.path.exists("院系對照表.xlsx"):
    mp = pd.read_excel("院系對照表.xlsx")
    r["college"] = r["dept"].map(dict(zip(mp["系所名稱"].astype(str).str.strip(), mp["學院"]))).fillna(r["college"])
r["college"] = r["college"].map(college)
D["regDept"] = {"cols": ["y", "college", "dept", "rate", "vacancy"], "rows": records(r, ["y", "college", "dept", "rate", "vacancy"])}
regVac = r.groupby(["y", "college"])["vacancy"].sum()  # 院缺額＝系缺額加總（可精確推得）
r = reg["註冊率(院)"].copy(); r["college"] = r["學院"].map(college)
D["regCollege"] = {"cols": ["y", "college", "rate", "vacancy"], "rows": records(r, ["學年度", "college", "註冊率", "缺額"])}
D["regSchool"] = {"cols": ["y", "rate", "vacancy"], "rows": records(reg["註冊率(校)"], ["學年度", "註冊率", "缺額"])}

# ---------- 3. 就學穩定度 ----------
# 校：教育部大專校院公開資料平台，每年手動輸入於 就學穩定度.xlsx 的「就學穩定度(校)」工作表
# 系：校內 SQL 計算（第 1 學期註冊名單／休學名單／退學名單的不重複學生數）
# 院：由系加總
# 穩定度 =（在學 − 休學 − 退學）÷ 在學 × 100
log("就學穩定度 …（系院：" + ("資料庫" if USE_SQL else "Excel 輔助工作表") + "；校：手動輸入）")
# --sql 時只讀手動輸入的「就學穩定度(校)」工作表（其餘輔助工作表不需要）
stab = pd.read_excel("就學穩定度.xlsx", sheet_name=(["就學穩定度(校)"] if USE_SQL else None))

if USE_SQL:
    e, l, q = sql_fetch("stab_enrolled"), sql_fetch("stab_leave"), sql_fetch("stab_drop")
    lvd, drd = sql_fetch("leave_detail"), sql_fetch("drop_detail")
else:
    reg_, lv_, dr_ = stab["輔助-sql在學人數"], stab["輔助-sql休學資料"], stab["輔助-sql退學資料"]
    def dcount(df, ycol):
        return (df.groupby([ycol, "MAJR_FULL_NAME"]).agg(college=("COLLEGE", "max"), n=("STUD_NO", "nunique"))
                  .reset_index().rename(columns={ycol: "y", "MAJR_FULL_NAME": "dept"}))
    e, l, q = dcount(reg_, "SETYEAR"), dcount(lv_, "ASTK_YEAR"), dcount(dr_, "ASTK_YEAR")
    ren = {"ASTK_YEAR": "y", "COLLEGE": "college", "MAJR_FULL_NAME": "dept", "GRADE": "grade", "REASON_NAME": "reason"}
    lvd = lv_.groupby(["ASTK_YEAR", "COLLEGE", "MAJR_FULL_NAME", "GRADE", "REASON_NAME", "BACK_TYPE"], dropna=False).size().reset_index(name="n").rename(columns={**ren, "BACK_TYPE": "back"})
    drd = dr_.groupby(["ASTK_YEAR", "COLLEGE", "MAJR_FULL_NAME", "GRADE", "REASON_NAME", "TRANS_SCHOOL"], dropna=False).size().reset_index(name="n").rename(columns={**ren, "TRANS_SCHOOL": "dest"})

def prep_counts(df, name):
    df = df.copy()
    df["y"] = pd.to_numeric(df["y"], errors="coerce"); df = df.dropna(subset=["y"]); df["y"] = df["y"].astype(int)
    df["dept"] = clean_text(df["dept"]).fillna("未分類").astype(str)  # 保留完整系組名稱（與 Excel 一致）
    df["college"] = df["college"].map(college)
    return df.rename(columns={"n": name})

e, l, q = prep_counts(e, "enrolled"), prep_counts(l, "leave"), prep_counts(q, "drop")
sd = (e.merge(l[["y", "dept", "leave"]], on=["y", "dept"], how="left")
       .merge(q[["y", "dept", "drop"]], on=["y", "dept"], how="left").fillna({"leave": 0, "drop": 0}))
sd[["enrolled", "leave", "drop"]] = sd[["enrolled", "leave", "drop"]].astype(int)
rate = lambda df: ((df["enrolled"] - df["leave"] - df["drop"]) / df["enrolled"] * 100).round(2)
sd["rate"] = rate(sd)
D["stabDept"] = {"cols": ["y", "college", "dept", "enrolled", "leave", "drop", "rate"], "rows": records(sd.sort_values(["y", "college", "dept"]), ["y", "college", "dept", "enrolled", "leave", "drop", "rate"])}
sc_ = sd.groupby(["y", "college"])[["enrolled", "leave", "drop"]].sum().reset_index(); sc_["rate"] = rate(sc_)
D["stabCollege"] = {"cols": ["y", "college", "enrolled", "leave", "drop", "rate"], "rows": records(sc_, ["y", "college", "enrolled", "leave", "drop", "rate"])}
ss_ = sd.groupby("y")[["enrolled", "leave", "drop"]].sum().reset_index(); ss_["rate"] = rate(ss_)
D["stabSchoolCalc"] = {"cols": ["y", "enrolled", "leave", "drop", "rate"], "rows": records(ss_, ["y", "enrolled", "leave", "drop", "rate"])}
c = ["在學學生數", "於學年底處於休學狀態之人數-總計", "學期間退學人數-小計", "就學穩定度"]
man = stab["就學穩定度(校)"].dropna(subset=["學年度", "在學學生數"])
D["stabSchool"] = {"cols": ["y", "enrolled", "leave", "drop", "rate"], "rows": records(man, ["學年度"] + c)}
log(f"   系 {len(sd)} 列（{sd['y'].min()}–{sd['y'].max()} 學年）；校（手動）{len(man)} 列")

kind = dict(zip(unis["school_name"], unis["kind_type"]))
def prep_detail(df):
    df = df.copy()
    df["y"] = pd.to_numeric(df["y"], errors="coerce"); df = df.dropna(subset=["y"]); df["y"] = df["y"].astype(int)
    df["college"] = df["college"].map(college); df["dept"] = df["dept"].map(dept)
    df["grade"] = pd.to_numeric(df["grade"], errors="coerce").fillna(0).astype(int)
    df["reason"] = clean_text(df["reason"]).fillna("未填").astype(str).str.replace(r"\(\d+停用\)", "", regex=True)
    df["n"] = df["n"].astype(int)
    return df

drd = prep_detail(drd)
drd["dest"] = clean_text(drd["dest"]).fillna("").astype(str).replace({"東海大學": ""})  # 本校不算轉出
drd["destKind"] = drd["dest"].map(lambda v: kind.get(v, "其他／未知") if v else "無")
g = drd.groupby(["y", "college", "dept", "grade", "reason", "destKind"])["n"].sum().reset_index()
D["drops"] = {"cols": ["y", "college", "dept", "grade", "reason", "destKind", "n"], "rows": records(g, ["y", "college", "dept", "grade", "reason", "destKind", "n"])}
g = drd[drd["dest"] != ""].groupby(["dest", "college"])["n"].sum().reset_index()
D["dropDest"] = {"cols": ["school", "college", "n"], "rows": records(g, ["dest", "college", "n"])}

lvd = prep_detail(lvd)
lvd["back"] = clean_text(lvd["back"]).fillna("?").astype(str)
g = lvd.groupby(["y", "college", "dept", "grade", "reason", "back"])["n"].sum().reset_index()
D["leaves"] = {"cols": ["y", "college", "dept", "grade", "reason", "back", "n"], "rows": records(g, ["y", "college", "dept", "grade", "reason", "back", "n"])}

# ---------- 3b. 因經濟困難休學（只在 --sql 時產生；分母沿用上面的第 1 學期在學人數） ----------
if USE_SQL:
    log("因經濟困難休學 …（來源：資料庫）")
    def _int(s, fill=0): return pd.to_numeric(s, errors="coerce").fillna(fill).astype(int)
    def _txt(s, fill=""): return clean_text(s).fillna(fill).astype(str)
    el = sql_fetch("econ_leave")
    el["y"], el["term"], el["grade"] = _int(el["y"]), _int(el["term"]), _int(el["grade"])
    el["college"], el["dept"] = el["college"].map(college), _txt(el["dept"], "未分類")
    el["lim"], el["backY"], el["backT"], el["n"] = _int(el["lim"]), _int(el["backY"]), _int(el["backT"]), _int(el["n"])
    el["back"] = _txt(el["back"], "?")
    ecols = ["y", "term", "college", "dept", "grade", "lim", "back", "backY", "backT"]
    el = el.groupby(ecols)["n"].sum().reset_index()
    D["econLeave"] = {"cols": ecols + ["n"], "rows": records(el.sort_values(ecols), ecols + ["n"])}

    ey = sql_fetch("econ_year")
    ey["y"], ey["n"], gc, gd = _int(ey["y"]), _int(ey["n"]), _int(ey["gc"]), _int(ey["gd"])
    ey["college"] = [("" if a else college(c)) for a, c in zip(gc, ey["college"])]  # 校層級＝空字串
    ey["dept"] = ["" if a else d for a, d in zip(gd, _txt(ey["dept"], "未分類"))]  # 院／校層級＝空字串
    ey = ey.groupby(["y", "college", "dept"])["n"].sum().reset_index()  # 學院名稱統一後合併
    D["econYear"] = {"cols": ["y", "college", "dept", "n"], "rows": records(ey.sort_values(["y", "college", "dept"]), ["y", "college", "dept", "n"])}

    lr = sql_fetch("leave_reasons")
    lr["y"], lr["n"], gc, gr = _int(lr["y"]), _int(lr["n"]), _int(lr["gc"]), _int(lr["gr"])
    lr["college"] = [("" if a else college(c)) for a, c in zip(gc, lr["college"])]
    lr["reason"] = ["" if a else r for a, r in zip(gr, _txt(lr["reason"], "未填").str.replace(r"\(\d+停用\)", "", regex=True))]
    lr = lr.groupby(["y", "college", "reason"])["n"].sum().reset_index()
    D["leaveReasons"] = {"cols": ["y", "college", "reason", "n"], "rows": records(lr.sort_values(["y", "college", "reason"]), ["y", "college", "reason", "n"])}
    # 分母：type＝"*" 表示全部學制合計；college／dept 空字串＝校／院層級
    ed = sql_fetch("econ_den")
    ed["y"], ed["n"], gt, gc, gd = _int(ed["y"]), _int(ed["n"]), _int(ed["gt"]), _int(ed["gc"]), _int(ed["gd"])
    ed["type"] = ["*" if a else t for a, t in zip(gt, _txt(ed["type"], "未分類"))]
    ed["college"] = [("" if a else college(c)) for a, c in zip(gc, ed["college"])]
    ed["dept"] = ["" if a else d for a, d in zip(gd, _txt(ed["dept"], "未分類"))]
    ed = ed.groupby(["y", "type", "college", "dept"])["n"].sum().reset_index()
    D["econDen"] = {"cols": ["y", "type", "college", "dept", "n"], "rows": records(ed.sort_values(["y", "type", "college", "dept"]), ["y", "type", "college", "dept", "n"])}
    _d = ed[(ed["college"] == "") & (ed["dept"] == "")]
    for t, g in _d.groupby("type"):
        log(f"   在學人數（A_REG≠退學，{'全部學制' if t == '*' else t}）：" + "、".join(f"{y}={n}" for y, n in zip(g["y"], g["n"])))
    # ---------- 3c. 復學比例分析（105 學年起，每筆休學紀錄 1 人次） ----------
    # 休學原因歸類（與 Tableau「休學原因分類」相同）；沒對到的原因歸「其他／特殊因素」並在執行時列出
    # 「生涯規劃(1112停用)」這類停用標記會先去掉，再對照
    RETURN_GROUP = {
        "補修學分": "學業因素", "學業成績": "學業因素", "重考": "學業因素", "撰寫論文": "學業因素", "適應不良": "學業因素", "志趣不合": "學業因素",
        "因病因素": "健康因素", "健康因素": "健康因素",
        "家庭因素": "家庭／照護因素", "家人傷病": "家庭／照護因素",
        "懷孕因素": "生育／育兒因素", "生產因素": "生育／育兒因素", "育嬰因素": "生育／育兒因素",
        "工作需求因素": "工作／經濟因素", "經濟困難因素": "工作／經濟因素",
        "服兵役": "服兵役",
        "出國因素": "出國／生涯規劃", "出國就學": "出國／生涯規劃", "生涯規劃": "出國／生涯規劃",
        "逾期未復學": "學籍／行政因素", "逾期未註冊": "學籍／行政因素", "逾期未選課": "學籍／行政因素",
        "其他原因": "其他／特殊因素", "考試訓練": "其他／特殊因素", "教育部認定重大災害": "其他／特殊因素", "因性平事件": "其他／特殊因素",
    }
    rl = sql_fetch("return_leave")
    for c_ in ["y", "term", "grade", "lim", "backY", "backT", "n"]: rl[c_] = _int(rl[c_])
    rl["college"], rl["dept"] = rl["college"].map(college), _txt(rl["dept"], "未分類")
    rl["reason"] = _txt(rl["reason"], "未填").str.replace(r"\(\d+停用\)", "", regex=True)
    rl["group"] = rl["reason"].map(lambda r: RETURN_GROUP.get(r, "其他／特殊因素"))
    rl["back"], rl["quit"] = _txt(rl["back"], "?"), _txt(rl["quit"], "N")
    rcols = ["y", "term", "college", "dept", "grade", "reason", "group", "lim", "back", "backY", "backT", "quit"]
    rl = rl.groupby(rcols)["n"].sum().reset_index()
    D["returnLeave"] = {"cols": rcols + ["n"], "rows": records(rl.sort_values(rcols), rcols + ["n"])}
    _un = sorted(set(rl["reason"]) - set(RETURN_GROUP))
    log(f"   復學分析：{int(rl['n'].sum())} 人次（{rl['y'].min()}–{rl['y'].max()} 休學學年）；已復學 {int(rl.loc[rl['back'] == 'Y', 'n'].sum())} 人次"
        + (f"；未歸類原因（暫列其他）：{'、'.join(_un)}" if _un else ""))
    _s = ey[(ey["college"] == "") & (ey["dept"] == "")]
    log("   經濟困難休學（學年不重複人數）：" + "、".join(f"{y}={n}" for y, n in zip(_s["y"], _s["n"])))

# ---------- 4. 學業預警（二分之一不及格名單）與成績 ----------
log("學業預警（二分之一不及格名單）…（來源：" + ("資料庫" if USE_SQL else "學生成績與休學分析.xlsx") + "）")
WK = ["y", "term", "college", "dept", "grade", "status", "dropped"]
if USE_SQL:
    w, wt = sql_fetch("warn"), sql_fetch("warnTimes")
else:
    so = read_sheet_fast("學生成績與休學分析.xlsx", "semster_order")
    cols = list(so.columns)
    so = so.rename(columns={cols[0]: "y", cols[1]: "term", cols[4]: "college", cols[5]: "dept", cols[6]: "grade",
                            cols[8]: "status", cols[11]: "dropped", cols[12]: "times"})
    w = so.groupby(WK, dropna=False).size().reset_index(name="n")
    wt = so.groupby(["times", "dropped"], dropna=False).size().reset_index(name="n")
nullish = lambda s: s.replace({"NULL": None, "": None})
w = w.copy()
for k in ("y", "term", "grade"):
    w[k] = pd.to_numeric(w[k], errors="coerce")
w = w.dropna(subset=["y", "term"]); w[["y", "term"]] = w[["y", "term"]].astype(int)
w["grade"] = w["grade"].fillna(0).astype(int)
w["college"] = w["college"].map(college); w["dept"] = w["dept"].map(dept)
w["status"] = nullish(w["status"]).fillna("在學"); w["dropped"] = nullish(w["dropped"]).fillna("無紀錄")
g = w.groupby(WK)["n"].sum().reset_index()
D["warn"] = {"cols": WK + ["n"], "rows": records(g, WK + ["n"])}
wt = wt.copy()
wt["times"] = pd.to_numeric(nullish(wt["times"]), errors="coerce").fillna(0).astype(int)
wt["dropped"] = nullish(wt["dropped"]).fillna("無紀錄")
g = wt.groupby(["times", "dropped"])["n"].sum().reset_index()
D["warnTimes"] = {"cols": ["times", "dropped", "n"], "rows": records(g, ["times", "dropped", "n"])}

# course_Score 工作表已達 Excel 列數上限（1,048,576 列）被截斷，只剩 101–105 學年，
# 目前儀表板不使用。若需要，執行時加上參數：python tools/build_data.py --grades
INCLUDE_GRADES = "--grades" in sys.argv
if INCLUDE_GRADES:
  log("學生成績與休學分析：course_Score（約百萬列，需要幾分鐘）…")
  wb = openpyxl.load_workbook(_readable("學生成績與休學分析.xlsx") or "學生成績與休學分析.xlsx", read_only=True, data_only=True)
  it = wb["course_Score"].iter_rows(values_only=True)
  next(it)
  agg = {}
  for i, row in enumerate(it):
      sid, y, term, grade, score = row[0], row[1], row[2], row[3], row[10]
      s = num(score)
      y, term, grade = num(y), num(term), num(grade)
      if s is None or y is None or term is None: continue  # 「通過」或 NULL 不計
      key = (int(y), int(term), id2college.get(sid, "未分類"), int(grade) if grade else 0)
      a = agg.setdefault(key, [0, 0, 0.0])
      a[0] += 1; a[1] += s < 60; a[2] += s
      if i % 200000 == 0: log("   ", i)
  wb.close()
  D["grades"] = {"cols": ["y", "term", "college", "grade", "courses", "fails", "avg"],
                 "rows": [[*k, v[0], v[1], round(v[2] / v[0], 2)] for k, v in sorted(agg.items())]}

# ---------- 5. 其他 ----------
log("原住民、獎學金、社團、新聞 …（來源：" + ("資料庫" if USE_SQL else "Excel") + "）")
if USE_SQL:
    ind, sch_, clb, day_, nws = (sql_fetch(k) for k in ("indigenous", "scholarship", "clubs", "dayStudents", "news"))
else:
    ind = pd.read_excel("原住民休退學率.xlsx")
    ind = ind.rename(columns=dict(zip(ind.columns[:6], ["y", "allStudents", "students", "leave_n", "drop_n", "rate"])))
    sch_ = pd.read_excel("獎學金資料.xlsx").rename(columns={"學年度": "y", "人次": "people", "金額": "amount", "獎學金類別": "type"})
    cl = pd.read_excel("社團參與率.xlsx", sheet_name=None)
    clb = cl["社團資料"].rename(columns={"學年度": "y", "社團類型": "type", "社團名稱": "name", "社團人數": "n"})
    day_ = cl["日間學士班學生數"].rename(columns={"學年度": "y", "日間學士班學生數": "n"})
    nws = pd.read_excel("新聞曝光度.xlsx").rename(columns={"年份": "year", "月份": "month", "日期": "day", "新聞摘要": "title", "媒體報導則數": "n"})

def ints(df, cols, drop_na=None):
    df = df.copy()
    for c_ in cols: df[c_] = pd.to_numeric(df[c_], errors="coerce")
    if drop_na: df = df.dropna(subset=drop_na)
    for c_ in cols: df[c_] = df[c_].fillna(0).astype(int)
    return df

ind = ints(ind, ["y", "allStudents", "students", "leave_n", "drop_n"], ["y"]).sort_values("y")
ind["rate"] = pd.to_numeric(ind["rate"], errors="coerce")
D["indigenous"] = {"cols": ["y", "allStudents", "students", "leave", "drop", "rate"], "rows": records(ind, ["y", "allStudents", "students", "leave_n", "drop_n", "rate"])}
sch_ = ints(sch_, ["y", "people", "amount"], ["y"])
D["scholarship"] = {"cols": ["y", "people", "amount", "type"], "rows": records(sch_, ["y", "people", "amount", "type"])}
clb = ints(clb, ["y", "n"], ["y"])
D["clubs"] = {"cols": ["y", "type", "name", "n"], "rows": records(clb, ["y", "type", "name", "n"])}
day_ = ints(day_, ["y", "n"], ["y"]).sort_values("y")
D["dayStudents"] = {"cols": ["y", "n"], "rows": records(day_, ["y", "n"])}
nws = ints(nws, ["year", "month", "day", "n"], ["year", "month"])
nws = nws[nws["month"] > 0]
D["news"] = {"cols": ["year", "month", "day", "title", "n"], "rows": records(nws, ["year", "month", "day", "title", "n"])}

# ---------- 6. 學餐滿意度 ----------
# 讀取所有「學餐滿意度調查_*.xlsx」。同一學年出現在多個檔案時，以「最新修改」的檔案為準。
# 問卷題目、餐廳名稱每年可能微調 → 用下面兩張對照表統一成同一個名稱，才能跨年比較。
# 新的一年若出現新寫法，在對照表加一行即可；沒對照到的名稱會原樣保留並在執行時列出。
FOOD_Q_ALIAS = {
    "整體": "整體好感度", "整體好感度": "整體好感度",
    "供餐種類、品項": "菜單豐富度", "菜單豐富度": "菜單豐富度",
    "用餐舒適度": "環境舒適度", "環境舒適度": "環境舒適度",
    "人員服務態度": "服務態度", "服務態度": "服務態度",
    "餐點新鮮度": "餐點新鮮度", "供餐速度": "供餐速度", "用餐環境衛生": "用餐環境衛生",
}
FOOD_R_ALIAS = {
    "男宿餐廳": "男宿餐廳", "男餐": "男宿餐廳",
    "女宿餐廳": "女宿餐廳",
    "花園餐廳": "花園餐廳", "花餐": "花園餐廳",
    "校友會館-青青餐廳": "青青餐館", "青青": "青青餐館", "校友會館—青青餐館": "青青餐館",
    "二悅蒔室餐廳": "二悅蒔室", "二悅蒔室": "二悅蒔室", "二悅": "二悅蒔室",
    "丹堤咖啡": "丹堤咖啡", "丹堤": "丹堤咖啡",
    "校企LUCE Café": "校企 LUCE Café", "校企": "校企 LUCE Café", "校企LUCE Cafe'": "校企 LUCE Café",
    "二校學餐-「一起吃飯」": "一起吃飯（二校）",
    "匠培咖啡": "匠培咖啡", "原點": "原點", "梨子": "梨子", "路易莎": "路易莎",
}
import glob as _glob
food_files = sorted([f for f in _glob.glob("學餐滿意度調查_*.xlsx") if not os.path.basename(f).startswith("~$")],
                    key=os.path.getmtime, reverse=True)  # 新 → 舊
if food_files:
    log("學餐滿意度 …（" + "、".join(food_files) + "）")
    taken = {"q": set(), "rec": set(), "pri": set()}
    q_rows, rec_rows, pri_rows, maps, unmapped = [], [], [], set(), set()
    for f in food_files:
        sheets = pd.read_excel(f, sheet_name=None)
        if "data1_Q" in sheets:
            q = sheets["data1_Q"].copy(); q.columns = [str(c).strip() for c in q.columns]
            q["年度"] = pd.to_numeric(q["年度"], errors="coerce")
            for y in sorted(q["年度"].dropna().unique()):
                if y in taken["q"]: continue
                taken["q"].add(y)
                for _, r in q[q["年度"] == y].iterrows():
                    ro, qo = str(r["餐廳名稱"]).strip(), str(r["Question"]).strip()
                    rs, qs = FOOD_R_ALIAS.get(ro, ro), FOOD_Q_ALIAS.get(qo, qo)
                    if ro not in FOOD_R_ALIAS: unmapped.add(("餐廳", ro))
                    if qo not in FOOD_Q_ALIAS: unmapped.add(("題目", qo))
                    maps.add((int(y), "餐廳", ro, rs)); maps.add((int(y), "題目", qo, qs))
                    cnt = [int(num(r.get(str(k))) or 0) for k in range(1, 6)]
                    q_rows.append([int(y), rs, qs, num(r["平均"]), sum(cnt)] + cnt)
        if "data2_rec" in sheets:
            rc = sheets["data2_rec"].copy(); rc["年度"] = pd.to_numeric(rc["年度"], errors="coerce")
            for y in sorted(rc["年度"].dropna().unique()):
                if y in taken["rec"]: continue
                taken["rec"].add(y)
                for _, r in rc[rc["年度"] == y].iterrows():
                    full = str(r["餐廳全名"]).strip()
                    loc = str(r["餐廳位置"]).strip() if pd.notna(r["餐廳位置"]) else ""
                    name = str(r["餐廳名稱"]).strip() if pd.notna(r["餐廳名稱"]) else full
                    rec_rows.append([int(y), FOOD_R_ALIAS.get(loc, loc) if loc else FOOD_R_ALIAS.get(full, full), name, int(num(r["推薦數"]) or 0)])
        for sn in [s for s in sheets if s.startswith("data3")]:
            p = sheets[sn].copy(); p.columns = [str(c).strip() for c in p.columns]
            ycol = "學年度" if "學年度" in p.columns else p.columns[0]
            icol, rcol, vcol = p.columns[1], p.columns[2], p.columns[3]
            p[ycol] = pd.to_numeric(p[ycol], errors="coerce")
            for y in sorted(p[ycol].dropna().unique()):
                if y in taken["pri"]: continue
                taken["pri"].add(y)
                for _, r in p[p[ycol] == y].iterrows():
                    pri_rows.append([int(y), str(r[icol]).strip(), num(r[rcol]), int(num(r[vcol]) or 0), icol])
    D["food"] = {"cols": ["y", "rest", "q", "mean", "n", "c1", "c2", "c3", "c4", "c5"], "rows": sorted(q_rows)}
    D["foodRec"] = {"cols": ["y", "loc", "name", "n"], "rows": rec_rows}
    D["foodPriority"] = {"cols": ["y", "item", "ratio", "votes", "question"], "rows": pri_rows}
    D["foodMap"] = {"cols": ["y", "kind", "orig", "std"], "rows": sorted(maps)}
    log(f"   滿意度學年：{sorted(int(y) for y in taken['q'])}；推薦：{sorted(int(y) for y in taken['rec'])}；最重視：{sorted(int(y) for y in taken['pri'])}")
    if unmapped:
        log("   ⚠ 未在對照表中的名稱（已原樣保留，可在 build_data.py 的 FOOD_*_ALIAS 補上）：",
            "、".join(f"{k}:{v}" for k, v in sorted(unmapped)))

# ---------- 7. 校園環境滿意度 ----------
# 讀取所有檔名含「校園環境滿意度調查」的 Excel（Google 表單回覆原始檔），在這裡就彙總成人次，網頁不含逐筆回覆。
# 學年由「時間戳記」判斷（8 月起算新學年）；同一學年的多個檔案（如第一、第二校區）會合併。
# 每年題目可能不同 → 用 ENV_DIMS 把題目歸到固定的「面向」，舊版細題（多題）合併計算，新版綜合題直接對應。
# 新的一年若題目改寫導致沒對應到，執行時會列出「未歸入面向的題目」，在下面的關鍵字補上即可。
ENV_DIMS = [  # (面向, 題目關鍵字 regex)
    ("自然環境", r"優美的自然環境"),
    ("國際化與校風", r"國際化|校風自由"),
    ("學校餐廳", r"學校餐廳餐點『|學校餐廳提供足夠的用餐選擇|學校餐廳提供的餐點價格合理|學校餐廳的用餐環境|學校餐廳的衛生"),
    ("校園交通", r"校車班次|公車的時刻表|YouBike|道路的平整度"),
    ("宿舍硬體", r"宿舍『硬體|宿舍設備維修|淋浴間的熱水|寢室內的空調"),
    ("宿舍清潔", r"整體清潔滿意度|衛浴設備（含淋浴間.*整潔度|宿舍清潔人員"),
    ("宿舍管理", r"宿舍管理『|門禁制度|代收包裹|棟長"),
    ("社團", r"社團資源、|社團種類的多樣性|社團提供的資源|社團活動的時間安排"),
    ("行政服務", r"各處室|各類申請作業|行政中心的諮詢|表達意見和申訴"),
    ("系所服務", r"就讀系所『|學業諮詢服務|溝通渠道"),
    ("圖書館", r"圖書館『|圖書館的營業時間|圖書館的閱讀環境|紙本館藏"),
    ("健身房", r"健身房『|健身房的收費|健身房的設備齊全|健身房環境清潔"),
    ("廁所", r"校園廁所『|廁所的清潔|廁所的照明|廁間門鎖"),
    ("飲水機", r"飲水機『|對於飲水機的水質|飲水機的數量|飲水機維護廠商"),
    ("垃圾處理", r"垃圾清理頻率|清理垃圾的頻率|回收桶的分類措施"),
    ("電腦設備", r"電腦設備『|電腦設備的整體效能|電腦軟體可以滿足"),
    ("無線網路", r"無線網路『|無線網路的覆蓋範圍|無線網路連接的穩定性|無線網路的速度"),
]
ENV_SCALE = {"非常不同意": 1, "不同意": 2, "普通": 3, "同意": 4, "非常同意": 5,
             "非常不滿意": 1, "不滿意": 2, "滿意": 4, "非常滿意": 5}
ENV_SKIP = {"未使用過", "nan", "", "None"}
# 不是「滿意度」而是意見／需求的題目（如「需要增加冰水嗎」）：列在細題表但不列入面向與排名
ENV_OPINION = r"需要|希望|支持|是否應|應有|應設|應採用|應加高|應提供|均須|均應|是一個好的|會影響|常常爆滿|路思義"
ENV_SECTION = [  # 舊版細題的分類（依題目關鍵字）
    ("校園印象", r"自然環境|路思義|國際化|校風|傑出校友"), ("學校餐廳", r"餐廳|餐飲"),
    ("宿舍", r"宿舍|寢室|住宿|棟長|淋浴|洗衣機"), ("校園交通", r"交通|導覽|公車|滑板車|YouBike|停車|道路|無障礙"),
    ("社團", r"社團"), ("行政與系所", r"行政|申請作業|申訴|建議|系所"), ("圖書館", r"圖書館"),
    ("健身房", r"健身"), ("廁所", r"廁|小便斗|洗手台|馬桶"), ("飲水機", r"飲水機"),
    ("垃圾處理", r"垃圾|子母車|回收|廚餘|無塑"), ("資訊設備", r"電腦|網路"),
]
env_files = sorted(f for f in _glob.glob("*校園環境滿意度調查*.xlsx") if not os.path.basename(f).startswith("~$"))
if env_files:
    log("校園環境滿意度 …（" + "、".join(env_files) + "）")
    frames = []
    for f in env_files:
        e = pd.read_excel(f, dtype=str)
        e.columns = [re.sub(r"\s+", " ", str(c)).strip() for c in e.columns]
        e = e[e.iloc[:, 0].notna()]                               # 去掉空白列
        ts = pd.to_datetime(e.iloc[:, 0], errors="coerce")
        e["_y"] = ts.apply(lambda t: None if pd.isna(t) else (t.year - 1911 if t.month >= 8 else t.year - 1912))
        e = e[e["_y"].notna()]
        e["_y"] = e["_y"].astype(int)
        frames.append(e)
    env_dim, env_item, env_fav, env_n, unmatched = {}, {}, {}, {}, set()
    for e in frames:
        cols = list(e.columns)
        ccol = next((c for c in cols if c.endswith("學院名稱")), None)
        rcol = next((c for c in cols if c == "住宿狀態"), None)
        bcol = next((c for c in cols if c.endswith("住宿棟別")), None)
        def resident(row):
            if rcol: return "住宿生" if str(row[rcol]).startswith("校內住宿") else "非住宿生"
            return "住宿生" if bcol and pd.notna(row[bcol]) else "非住宿生"
        e = e.assign(_c=e[ccol].map(lambda x: college("社會科學學院" if str(x).strip() == "社會科科學院" else x)) if ccol else "未分類")
        e = e.assign(_r=e.apply(resident, axis=1))
        for (y, c, r), g in e.groupby(["_y", "_c", "_r"]):
            env_n[(y, c, r)] = env_n.get((y, c, r), 0) + len(g)
        for col in cols:
            if col.startswith("_"): continue
            vals = e[col].fillna("").astype(str).str.strip()
            used = set(vals.unique()) - ENV_SKIP
            if not used or not used <= set(ENV_SCALE):                 # 不是 5 點量表題
                if "最高的項目" in col or "最滿意" in col:               # 「最滿意的…」單選題
                    q = re.sub(r"^\d+[.\s]*", "", col).strip()
                    for (y, it), k in e.assign(_v=vals).groupby(["_y", "_v"]).size().items():
                        if it in ENV_SKIP: continue
                        env_fav[(y, q, it)] = env_fav.get((y, q, it), 0) + int(k)
                continue
            q = re.sub(r"^\d+[.\s]*", "", col).strip()
            score = vals.map(ENV_SCALE)
            opinion = bool(re.search(ENV_OPINION, q))
            sec = next((s for s, p in ENV_SECTION if re.search(p, q)), "其他")
            dim = None if opinion else next((d for d, p in ENV_DIMS if re.search(p, q)), None)
            sub = e.assign(_s=score)
            for y, g in sub.groupby("_y"):
                cnt = [int((g["_s"] == k).sum()) for k in range(1, 6)]
                key = (y, sec, q, "意見" if opinion else "滿意度", dim or "")
                old = env_item.get(key, [0] * 5)
                env_item[key] = [a + b for a, b in zip(old, cnt)]
            if dim:
                for (y, c, r), g in sub.groupby(["_y", "_c", "_r"]):
                    cnt = [int((g["_s"] == k).sum()) for k in range(1, 6)]
                    old = env_dim.get((y, c, r, dim), [0] * 5)
                    env_dim[(y, c, r, dim)] = [a + b for a, b in zip(old, cnt)]
            elif not opinion:
                unmatched.add(q)
    def _mean(cnt):
        s = sum(cnt); return round(sum((i + 1) * k for i, k in enumerate(cnt)) / s, 3) if s else None
    D["env"] = {"cols": ["y", "college", "res", "dim", "mean", "n", "c1", "c2", "c3", "c4", "c5"],
                "rows": sorted([list(k) + [_mean(v), sum(v)] + v for k, v in env_dim.items()])}
    D["envResp"] = {"cols": ["y", "college", "res", "n"], "rows": sorted([list(k) + [v] for k, v in env_n.items()])}
    D["envItem"] = {"cols": ["y", "section", "item", "kind", "dim", "mean", "n", "c1", "c2", "c3", "c4", "c5"],
                    "rows": sorted([list(k) + [_mean(v), sum(v)] + v for k, v in env_item.items()])}
    D["envFav"] = {"cols": ["y", "q", "item", "n"], "rows": sorted([list(k) + [v] for k, v in env_fav.items()])}
    log(f"   學年：{sorted({k[0] for k in env_n})}；填答人數：" +
        "、".join(f"{y}={sum(v for k, v in env_n.items() if k[0] == y)}" for y in sorted({k[0] for k in env_n})))
    if unmatched:
        log(f"   （{len(unmatched)} 題滿意度細題未歸入面向，只列在細題表；要納入可在 ENV_DIMS 補關鍵字）")

# ---------- 資料擷取時間 ----------
# 資料庫：各表 MAX(updated_at)；手動維護的 Excel：檔案最後修改時間
if _conn is not None:
    import sql_source
    D["meta"]["tableUpdated"] = sql_source.updated_at(_conn)
    log("資料表 updated_at：", "、".join(f"{k} {v[:16]}" for k, v in D["meta"]["tableUpdated"].items()) or "（無）")
    _conn.close()
_fmt_mtime = lambda f: datetime.datetime.fromtimestamp(os.path.getmtime(f)).strftime("%Y-%m-%d %H:%M:%S")
D["meta"]["fileUpdated"] = {os.path.basename(f): _fmt_mtime(f) for f in
                            ["註冊率.xlsx", "就學穩定度.xlsx", "院系對照表.xlsx"] + _glob.glob("學餐滿意度調查_*.xlsx") + _glob.glob("*校園環境滿意度調查*.xlsx")
                            if os.path.exists(f) and not os.path.basename(f).startswith("~$")}

with open(OUT, "w", encoding="utf-8") as f:
    f.write("/* 由 tools/build_data.py 自動產生，請勿手動修改。來源：資料夾內 Excel（僅彙總人數，不含學號） */\n")
    f.write("window.DATA = ")
    json.dump(D, f, ensure_ascii=False, separators=(",", ":"))
    f.write(";\n")
log("完成：", OUT, round(os.path.getsize(OUT) / 1024), "KB")

# 更新 index.html 中 data.js 的版本號，讓瀏覽器讀到最新資料（不用按 Ctrl+F5）
idx = os.path.join(ROOT, "index.html")
if os.path.exists(idx):
    html = open(idx, encoding="utf-8").read()
    stamp = datetime.datetime.now().strftime("%Y%m%d%H%M%S")
    new_html = re.sub(r'data/data\.js(\?v=[^"]*)?"', f'data/data.js?v={stamp}"', html)
    if new_html != html:
        open(idx, "w", encoding="utf-8").write(new_html)
        log("   已更新網頁資料版本號：", stamp)
for k, v in D.items():
    if isinstance(v, dict) and "rows" in v: log(f"  {k}: {len(v['rows'])} 列")
