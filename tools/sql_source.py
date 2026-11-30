"""
直接從校務研究資料庫（SQL Server）取得「彙總後」的資料。
- 帳號密碼在執行時由使用者輸入，只存在記憶體，不寫入任何檔案。
- 所有查詢都在資料庫端 GROUP BY，只取回人數統計，不取回學號或逐筆資料。
- 帳號留空直接按 Enter = 使用 Windows 整合驗證（目前登入的 Windows 帳號）。
"""
import getpass
import os
import pandas as pd

# 伺服器位址不寫在程式裡：先讀環境變數 THUIR_SQL_SERVER，沒有設定就在執行時詢問
SERVER = os.environ.get("THUIR_SQL_SERVER", "").strip()
DATABASE = "thuir"
DRIVER = "ODBC Driver 17 for SQL Server"

# 與 生源資料.xlsx 的 Power Query 相同的篩選條件
_INTAKE_WHERE = """
    [enter_year] > 99
    AND [type_name] = N'日間學士班'
    AND [kind2_name] IN (N'繁星推薦', N'個人申請', N'考試分發')
"""

QUERIES = {
    # 入學人數：學年 × 學院 × 學系 × 管道 × 通訊縣市
    "intake": f"""
        SELECT [enter_year] AS y, [college_name] AS college, [majr_full_name] AS dept,
               [kind2_name] AS channel, [mail_address_city] AS county, COUNT(*) AS n
        FROM [dbo].[student_info]
        WHERE {_INTAKE_WHERE}
        GROUP BY [enter_year], [college_name], [majr_full_name], [kind2_name], [mail_address_city]
    """,
    # 畢業高中：學年 × 學院 × 管道 × 高中代碼／校名
    "schools": f"""
        SELECT [enter_year] AS y, [college_name] AS college, [kind2_name] AS channel,
               [graduate_school_no] AS code, [graduate_school_name] AS name, COUNT(*) AS n
        FROM [dbo].[student_info]
        WHERE {_INTAKE_WHERE}
        GROUP BY [enter_year], [college_name], [kind2_name], [graduate_school_no], [graduate_school_name]
    """,
    # 高中所在縣市（以學生通訊縣市的多數決推估）
    "schoolCounty": f"""
        SELECT [graduate_school_no] AS code, [graduate_school_name] AS name,
               [mail_address_city] AS county, COUNT(*) AS n
        FROM [dbo].[student_info]
        WHERE {_INTAKE_WHERE}
        GROUP BY [graduate_school_no], [graduate_school_name], [mail_address_city]
    """,
    # 大學名單（公開資料，用於判斷退學轉往學校的公私立）
    "universities": "SELECT [school_name], [kind_type] FROM [dbo].[thuir_school]",

    # ---- 原住民學生休退學率（與 原住民休退學率.xlsx 的 Power Query 相同） ----
    "indigenous": """
        SELECT r.SETYEAR AS y,
               COUNT(DISTINCT r.STUD_NO) AS allStudents,
               COUNT(DISTINCT CASE WHEN s.kind1_name LIKE N'%原住民%' THEN r.STUD_NO END) AS students,
               COUNT(DISTINCT CASE WHEN r.A_REG = N'休學' AND s.kind1_name LIKE N'%原住民%' THEN r.STUD_NO END) AS leave_n,
               COUNT(DISTINCT CASE WHEN r.A_REG = N'退學' AND s.kind1_name LIKE N'%原住民%' THEN r.STUD_NO END) AS drop_n,
               CAST(COUNT(DISTINCT CASE WHEN r.A_REG IN (N'休學', N'退學') AND s.kind1_name LIKE N'%原住民%' THEN r.STUD_NO END) * 1.0
                    / NULLIF(COUNT(DISTINCT CASE WHEN s.kind1_name LIKE N'%原住民%' THEN r.STUD_NO END), 0) AS DECIMAL(6, 2)) AS rate
        FROM [thuir].[dbo].[THUIR_REGISTER] r
        JOIN [thuir].[dbo].[student_info] s ON r.STUD_NO = s.stud_no
        WHERE r.TYPE_NAME = N'日間學士班' AND r.SETYEAR > 103
        GROUP BY r.SETYEAR
    """,
    # ---- 獎學金（與 獎學金資料.xlsx 相同） ----
    "scholarship": "SELECT [學年度] AS y, [人次] AS people, [金額] AS amount, [獎學金類別] AS type FROM [thuir].[dbo].[sus_scholarship]",
    # ---- 社團參與（與 社團參與率.xlsx 相同） ----
    "clubs": """
        SELECT [SETYEAR] AS y, [ASSOCIATIONS_TYPE] AS type, [ASSOCIATIONS_NAME] AS name, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_STUDENT_ASSOCIATIONS]
        WHERE [SETYEAR] > 110 AND (([ASSOCIATIONS_TYPE] LIKE N'%社團') OR ([ASSOCIATIONS_TYPE] = N'系學會'))
        GROUP BY [SETYEAR], [ASSOCIATIONS_TYPE], [ASSOCIATIONS_NAME]
    """,
    "dayStudents": """
        SELECT [SETYEAR] AS y, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_REGISTER]
        WHERE [A_REG] = N'註冊' AND [TYPE_NAME] = N'日間學士班'
        GROUP BY [SETYEAR]
    """,
    # ---- 新聞曝光度（與 新聞曝光度.xlsx 相同） ----
    "news": "SELECT [年份] AS year, [月份] AS month, [日期] AS day, [新聞摘要] AS title, [媒體報導則數] AS n FROM [thuir].[dbo].[sus_news_exposure]",
    # ---- 學業預警：二分之一不及格名單（與 學生成績與休學分析.xlsx 的 semster_order 相同條件，但在資料庫端計數，不取回學號） ----
    "warn": """
        WITH s AS (
            SELECT COALESCE(d.[SETYEAR], f.[SETYEAR]) AS y, COALESCE(d.[SETTERM], f.[SETTERM]) AS term,
                   COALESCE(d.[COLLEGE], f.[COLLEGE]) AS college, COALESCE(d.[MAJR_FULL_NAME], f.[MAJR_FULL_NAME]) AS dept,
                   COALESCE(d.[GRADE], f.[GRADE]) AS grade, d.[LEAVE_STATUS] AS status, f.[OUT_STATE] AS dropped
            FROM [thuir].[dbo].[THUIR_S_DANG] d
            FULL JOIN [thuir].[dbo].[THUIR_S_FAILED] f
              ON d.SETYEAR = f.SETYEAR AND d.SETTERM = f.SETTERM AND d.STUD_NO = f.STUD_NO
            WHERE COALESCE(d.[SETYEAR], f.[SETYEAR]) >= 110 AND d.TYPE_NAME = N'日間學士班'
              AND COALESCE(d.[COLLEGE], f.[COLLEGE]) != N'不分院'
        )
        SELECT y, term, college, dept, grade, status, dropped, COUNT(*) AS n
        FROM s GROUP BY y, term, college, dept, grade, status, dropped
    """,
    "warnTimes": """
        WITH s AS (
            SELECT f.[FAIL_SERI] AS times, f.[OUT_STATE] AS dropped
            FROM [thuir].[dbo].[THUIR_S_DANG] d
            FULL JOIN [thuir].[dbo].[THUIR_S_FAILED] f
              ON d.SETYEAR = f.SETYEAR AND d.SETTERM = f.SETTERM AND d.STUD_NO = f.STUD_NO
            WHERE COALESCE(d.[SETYEAR], f.[SETYEAR]) >= 110 AND d.TYPE_NAME = N'日間學士班'
              AND COALESCE(d.[COLLEGE], f.[COLLEGE]) != N'不分院'
        )
        SELECT times, dropped, COUNT(*) AS n FROM s GROUP BY times, dropped
    """,

    # ---- 註冊率（系）：與 註冊率.xlsx 的 Power Query 相同 ----
    "reg_dept": """
        SELECT [學年度] AS y, [系所名稱] AS dept, [學院] AS college, [註冊率] AS rate, [缺額] AS vacancy
        FROM [dbo].[sus_registration_rate]
    """,

    # ---- 就學穩定度（系）：與 就學穩定度.xlsx 輔助工作表相同的條件，在資料庫端計數 ----
    # 在學：第 1 學期註冊名單（註冊-註冊／註冊-休學／註冊-退學）不重複學生數
    "stab_enrolled": """
        SELECT [SETYEAR] AS y, MAX([COLLEGE]) AS college, [MAJR_FULL_NAME] AS dept, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [dbo].[THUIR_REGISTER]
        WHERE [SETYEAR] > 104 AND [SETTERM] = 1 AND [TYPE_NAME] = N'日間學士班' AND [REG_STRING] LIKE N'註冊-%'
        GROUP BY [SETYEAR], [MAJR_FULL_NAME]
    """,
    # 休學：休學名單不重複學生數
    "stab_leave": """
        SELECT [ASTK_YEAR] AS y, MAX([COLLEGE]) AS college, [MAJR_FULL_NAME] AS dept, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [dbo].[THUIR_LEAVE_SCHOOL]
        WHERE [ASTK_YEAR] > 104 AND [ASTK_TERM] = 1 AND [TYPE_NAME] = N'日間學士班'
        GROUP BY [ASTK_YEAR], [MAJR_FULL_NAME]
    """,
    # 退學：退學名單不重複學生數
    "stab_drop": """
        SELECT [ASTK_YEAR] AS y, MAX([COLLEGE]) AS college, [MAJR_FULL_NAME] AS dept, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [dbo].[THUIR_QUIT_SCHOOL]
        WHERE [ASTK_YEAR] > 104 AND [ASTK_TERM] = 1 AND [TYPE_NAME] = N'日間學士班'
        GROUP BY [ASTK_YEAR], [MAJR_FULL_NAME]
    """,
    # 休學原因明細（人次）
    "leave_detail": """
        SELECT [ASTK_YEAR] AS y, [COLLEGE] AS college, [MAJR_FULL_NAME] AS dept, [GRADE] AS grade,
               [REASON_NAME] AS reason, [BACK_TYPE] AS back, COUNT(*) AS n
        FROM [dbo].[THUIR_LEAVE_SCHOOL]
        WHERE [ASTK_YEAR] > 104 AND [ASTK_TERM] = 1 AND [TYPE_NAME] = N'日間學士班'
        GROUP BY [ASTK_YEAR], [COLLEGE], [MAJR_FULL_NAME], [GRADE], [REASON_NAME], [BACK_TYPE]
    """,
    # ---- 因經濟困難休學（110 學年起、上下學期都算；只取回人數，不取回學號與備註） ----
    # 明細：學年 × 學期 × 學院 × 系 × 年級 × 休學期限 × 是否復學 × 應復學學年學期
    "econ_leave": """
        SELECT [ASTK_YEAR] AS y, [ASTK_TERM] AS term, [COLLEGE] AS college, [MAJR_FULL_NAME] AS dept, [GRADE] AS grade,
               [SUSPEN_LIMIT_YEAR] AS lim, [BACK_TYPE] AS back, [BACK_SETYEAR] AS backY, [BACK_SETTERM] AS backT,
               COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_LEAVE_SCHOOL]
        WHERE [ASTK_YEAR] > 109 AND [TYPE_NAME] = N'日間學士班' AND [REASON_NAME] LIKE N'%經濟%'
        GROUP BY [ASTK_YEAR], [ASTK_TERM], [COLLEGE], [MAJR_FULL_NAME], [GRADE], [SUSPEN_LIMIT_YEAR], [BACK_TYPE], [BACK_SETYEAR], [BACK_SETTERM]
    """,
    # 學年內不重複人數（同一人上下學期都休只算 1 人）：系、院、校三層各自去重
    "econ_year": """
        SELECT [ASTK_YEAR] AS y, [COLLEGE] AS college, [MAJR_FULL_NAME] AS dept,
               GROUPING([COLLEGE]) AS gc, GROUPING([MAJR_FULL_NAME]) AS gd, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_LEAVE_SCHOOL]
        WHERE [ASTK_YEAR] > 109 AND [TYPE_NAME] = N'日間學士班' AND [REASON_NAME] LIKE N'%經濟%'
        GROUP BY GROUPING SETS (([ASTK_YEAR]), ([ASTK_YEAR], [COLLEGE]), ([ASTK_YEAR], [COLLEGE], [MAJR_FULL_NAME]))
    """,
    # 休學率分母（與 Tableau「在學人數」相同）：該學年 THUIR_REGISTER 中 A_REG 不是「退學」的不重複學號，上下學期都算
    # 依學制分開計數，另含全部學制合計（type 為 NULL 且 gt=1），院、系各自去重
    "econ_den": """
        SELECT [SETYEAR] AS y, [TYPE_NAME] AS type, [COLLEGE] AS college, [MAJR_FULL_NAME] AS dept,
               GROUPING([TYPE_NAME]) AS gt, GROUPING([COLLEGE]) AS gc, GROUPING([MAJR_FULL_NAME]) AS gd,
               COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_REGISTER]
        WHERE [SETYEAR] > 109 AND [A_REG] <> N'退學'
        GROUP BY GROUPING SETS (([SETYEAR]), ([SETYEAR], [COLLEGE]), ([SETYEAR], [COLLEGE], [MAJR_FULL_NAME]),
                                ([SETYEAR], [TYPE_NAME]), ([SETYEAR], [TYPE_NAME], [COLLEGE]), ([SETYEAR], [TYPE_NAME], [COLLEGE], [MAJR_FULL_NAME]))
    """,
    # ---- 復學比例分析（105 學年起、日間學士班、上下學期都算；每筆休學紀錄 1 人次） ----
    # quit：該生在這次休學之後（同學期或更晚）是否出現在退學名單；在資料庫端判斷，不取回學號與備註
    "return_leave": """
        SELECT y, term, college, dept, grade, reason, lim, back, backY, backT, quit, COUNT(*) AS n
        FROM (
            SELECT DISTINCT l.[STUD_NO], l.[ASTK_YEAR] AS y, l.[ASTK_TERM] AS term, l.[COLLEGE] AS college, l.[MAJR_FULL_NAME] AS dept,
                   l.[GRADE] AS grade, l.[REASON_NAME] AS reason, l.[SUSPEN_LIMIT_YEAR] AS lim, l.[BACK_TYPE] AS back,
                   l.[BACK_SETYEAR] AS backY, l.[BACK_SETTERM] AS backT,
                   CASE WHEN EXISTS (SELECT 1 FROM [thuir].[dbo].[THUIR_QUIT_SCHOOL] q
                                     WHERE q.[STUD_NO] = l.[STUD_NO] AND q.[ASTK_YEAR] * 10 + q.[ASTK_TERM] >= l.[ASTK_YEAR] * 10 + l.[ASTK_TERM])
                        THEN 'Y' ELSE 'N' END AS quit
            FROM [thuir].[dbo].[THUIR_LEAVE_SCHOOL] l
            WHERE l.[ASTK_YEAR] > 104 AND l.[TYPE_NAME] = N'日間學士班'
        ) t
        GROUP BY y, term, college, dept, grade, reason, lim, back, backY, backT, quit
    """,
    # 全部休學原因（上下學期都算，學年內不重複）：比較經濟困難占全部休學的比例與排名
    "leave_reasons": """
        SELECT [ASTK_YEAR] AS y, [COLLEGE] AS college, [REASON_NAME] AS reason,
               GROUPING([COLLEGE]) AS gc, GROUPING([REASON_NAME]) AS gr, COUNT(DISTINCT [STUD_NO]) AS n
        FROM [thuir].[dbo].[THUIR_LEAVE_SCHOOL]
        WHERE [ASTK_YEAR] > 109 AND [TYPE_NAME] = N'日間學士班'
        GROUP BY GROUPING SETS (([ASTK_YEAR], [REASON_NAME]), ([ASTK_YEAR], [COLLEGE], [REASON_NAME]), ([ASTK_YEAR]), ([ASTK_YEAR], [COLLEGE]))
    """,
    # 退學原因與轉往學校（人次；與原 Power Query 一樣先 DISTINCT）
    "drop_detail": """
        SELECT t.[ASTK_YEAR] AS y, t.[COLLEGE] AS college, t.[MAJR_FULL_NAME] AS dept, t.[GRADE] AS grade,
               t.[REASON_NAME] AS reason, t.[TRANS_SCHOOL] AS dest, COUNT(*) AS n
        FROM (
            SELECT DISTINCT [STUD_NO], [ASTK_YEAR], [ASTK_TERM], [TRC_DATE], [TYPE_NAME], [COLLEGE], [MAJR_NO],
                   [MAJR_FULL_NAME], [GRADE], [REJ_NO], [REASON_NAME], [REMARK], [TRANS_SCHOOL], [school_kind_type]
            FROM [dbo].[THUIR_QUIT_SCHOOL]
            WHERE [TYPE_NAME] = N'日間學士班' AND [ASTK_TERM] = 1 AND [ASTK_YEAR] > 104
        ) t
        GROUP BY t.[ASTK_YEAR], t.[COLLEGE], t.[MAJR_FULL_NAME], t.[GRADE], t.[REASON_NAME], t.[TRANS_SCHOOL]
    """,
}


def connect():
    import pyodbc
    global SERVER
    if not SERVER:
        SERVER = input("資料庫伺服器位址（可設定環境變數 THUIR_SQL_SERVER 省略此步）：").strip()
    print(f"連線到 {SERVER} / {DATABASE}")
    user = input("資料庫帳號（留空＝Windows 驗證）：").strip()
    base = f"DRIVER={{{DRIVER}}};SERVER={SERVER};DATABASE={DATABASE};Encrypt=yes;TrustServerCertificate=yes;ApplicationIntent=ReadOnly;"
    if user:
        pwd = getpass.getpass("密碼（輸入時不會顯示）：")
        conn = pyodbc.connect(base + f"UID={user};PWD={pwd}", timeout=15, readonly=True)
        del pwd
    else:
        conn = pyodbc.connect(base + "Trusted_Connection=yes;", timeout=15, readonly=True)
    print("連線成功（唯讀）")
    return conn


# 儀表板各分頁用到的資料表：讀各表 MAX([updated_at]) 作為「資料擷取時間」
SOURCE_TABLES = ["student_info", "thuir_school", "THUIR_REGISTER", "THUIR_LEAVE_SCHOOL", "THUIR_QUIT_SCHOOL",
                 "THUIR_S_DANG", "THUIR_S_FAILED", "THUIR_STUDENT_ASSOCIATIONS",
                 "sus_registration_rate", "sus_scholarship", "sus_news_exposure"]


def updated_at(conn):
    """回傳 {資料表: 'YYYY-MM-DD HH:MM:SS'}；某張表沒有 updated_at 欄位或沒有資料就略過，不影響其他資料。"""
    out = {}
    for t in SOURCE_TABLES:
        cur = conn.cursor()
        try:
            cur.execute(f"SELECT MAX([updated_at]) FROM [thuir].[dbo].[{t}]")
            v = cur.fetchone()[0]
            if v is not None:
                out[t] = v.strftime("%Y-%m-%d %H:%M:%S") if hasattr(v, "strftime") else str(v)[:19]
        except Exception as e:
            print(f"   （{t} 讀不到 updated_at，略過：{str(e)[:80]}）")
        finally:
            cur.close()
    return out


def fetch(conn, name):
    cur = conn.cursor()
    cur.execute(QUERIES[name])
    cols = [c[0] for c in cur.description]
    df = pd.DataFrame.from_records(cur.fetchall(), columns=cols)
    cur.close()
    return df
