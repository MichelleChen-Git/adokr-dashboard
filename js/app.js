/* =========================================================================
 * 東海大學招好招滿 OKR 全週期決策導航系統
 * 版面：預警跑馬燈 → 固定頂部（標題／工具列／篩選／模組分頁）→ 全校／學院總覽
 *       → 本頁操作 3 步驟 → 4 張洞察卡 → 模組圖表
 * 資料：data/data.js（tools/build_data.py 由 Excel 產生）
 * ========================================================================= */
(function () {
  "use strict";
  const D = window.DATA;
  const $ = s => document.querySelector(s);
  const T = {};
  Object.keys(D).forEach(k => { if (D[k] && D[k].cols) T[k] = D[k].rows.map(r => Object.fromEntries(D[k].cols.map((c, i) => [c, r[i]]))); });

  /* ---------------- 工具 ---------------- */
  const uniq = a => [...new Set(a)];
  const asc = (a, b) => a - b;
  const last = a => a[a.length - 1];
  const sum = (a, f) => a.reduce((s, x) => s + (f ? f(x) : x), 0);
  const fmt = n => (n == null || isNaN(n) ? "—" : Math.round(n).toLocaleString("zh-TW"));
  const p1 = v => (v == null || isNaN(v) ? "—" : v.toFixed(1) + "%");
  const p2 = v => (v == null || isNaN(v) ? "—" : v.toFixed(2) + "%");
  const sg = (v, d = 1) => (v >= 0 ? "+" : "−") + Math.abs(v).toFixed(d);
  const cv = n => getComputedStyle(document.documentElement).getPropertyValue(n).trim();
  const SER = () => ["--s1", "--s2", "--s3", "--s4", "--s5", "--s6", "--s7", "--s8", "--s9"].map(cv);
  const CH = ["繁星推薦", "個人申請", "考試分發"];
  const CHC = () => ["--ch1", "--ch2", "--ch3"].map(cv);
  const gsum = (rows, key, val = "n") => { const m = new Map(); rows.forEach(r => m.set(r[key], (m.get(r[key]) || 0) + r[val])); return m; };
  const desc = m => [...m.entries()].sort((a, b) => b[1] - a[1]);
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
  const delta = (v, unit = "", lowerBetter = false, d = 1) => {
    if (v == null || isNaN(v)) return "—";
    const ok = lowerBetter ? v <= 0 : v >= 0;
    return `<span class="${ok ? "up" : "down"}">${v >= 0 ? "▲" : "▼"}${Math.abs(v).toFixed(d)}${unit}</span>`;
  };
  const status = (rate, target, { lowerBetter = false, full = false } = {}) => {
    if (rate == null || isNaN(rate)) return { cls: "plain", text: "—" };
    if (full && rate >= 100) return { cls: "full", text: "滿招" };
    const ok = lowerBetter ? rate <= target : rate >= target;
    return { cls: ok ? "good" : "bad", text: ok ? "達標" : "未達標" };
  };
  const donut = (val, label, sub = "", cls = "good", small = false, max = 100) =>
    `<div class="donut ${cls} ${small ? "sm" : ""}" style="--p:${Math.max(0, Math.min(100, val / max * 100))}"><div class="in"><b>${p1(val)}</b><span>${label}</span>${sub ? `<small>${sub}</small>` : ""}</div></div>`;
  // 每張卡片底部的「計算方式」：依目前分頁（G.tab）與卡片標題，從 FX 對照表找出公式
  const fxFor = title => { const t = String(title).replace(/<[^>]*>/g, ""); const hit = (FX[G.tab] || []).find(([re]) => re.test(t)); return hit ? hit[1] : ""; };
  const card = (cls, title, sub, inner, id = "") => { const fx = fxFor(title);
    return `<div class="card ${cls}"${id ? ` id="${id}"` : ""}><h3>${title}</h3>${sub ? `<p class="sub">${sub}</p>` : ""}${inner}${fx ? `<p class="formula"><b>計算方式</b>${fx}</p>` : ""}</div>`; };
  const canvas = (id, cls = "") => `<div class="chart ${cls}"><canvas id="${id}"></canvas></div>`;
  const hbars = (items, cls = "c1") => {
    const mx = Math.max(1, ...items.map(i => i.v));
    return `<div class="hbars">${items.map(i => `<div class="hbar ${i.cls || cls}"><span class="name" title="${esc(i.name)}">${esc(i.name)}</span><div class="track"><div class="fill" style="width:${i.v / mx * 78}%"></div><span class="lab" style="left:${i.v / mx * 78}%">${i.label}</span></div></div>`).join("")}</div>`;
  };
  const sel = (k, label, opts, val) => `<label>${label}<select data-k="${k}">${opts.map(o => { const [v, t] = Array.isArray(o) ? o : [o, o]; return `<option value="${esc(v)}"${String(v) === String(val) ? " selected" : ""}>${esc(t)}</option>`; }).join("")}</select></label>`;
  const numIn = (k, label, val) => `<label>${label}<input type="number" step="0.1" data-k="${k}" value="${val}"></label>`;

  /* ---------------- 目標值（存在本機瀏覽器） ---------------- */
  const DEFAULT_TARGET = { reg: 98, stab: 93, clubs: 25, indig: 15, food: 4.0, env: 4.0 };
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem("okrTargets") || "{}"); } catch (e) { saved = {}; }
  const target = k => (saved[k] != null && !isNaN(saved[k]) ? saved[k] : DEFAULT_TARGET[k]);
  const setTarget = (k, v) => { saved[k] = v; try { localStorage.setItem("okrTargets", JSON.stringify(saved)); } catch (e) { /* 忽略 */ } };

  /* ---------------- Chart.js：數值標籤外掛 ---------------- */
  Chart.register({
    id: "valueLabels",
    afterDatasetsDraw(chart, args, opts) {
      if (!opts || !opts.enabled) return;
      const { ctx } = chart; const horiz = chart.options.indexAxis === "y";
      ctx.save(); ctx.font = `600 11px ${cv("--mono") || "monospace"}`; ctx.fillStyle = cv("--text");
      chart.data.datasets.forEach((ds, i) => {
        if (opts.only && !opts.only.includes(i)) return;
        const meta = chart.getDatasetMeta(i); if (meta.hidden) return;
        meta.data.forEach((el, j) => {
          const v = ds.data[j]; if (v == null) return;
          const t = opts.fmt ? opts.fmt(v, i, j) : v; const p = el.tooltipPosition();
          ctx.textAlign = horiz ? "left" : "center"; ctx.textBaseline = horiz ? "middle" : "bottom";
          ctx.fillText(t, horiz ? p.x + 5 : p.x, horiz ? p.y : p.y - 5);
        });
      });
      ctx.restore();
    }
  });
  Chart.defaults.font.family = '"Noto Sans TC","Microsoft JhengHei",system-ui,sans-serif';
  const charts = []; let leafletMap = null;
  function clearCharts() { while (charts.length) charts.pop().destroy(); if (leafletMap) { leafletMap.remove(); leafletMap = null; } }
  function chart(id, cfg) {
    const el = document.getElementById(id); if (!el) return;
    Chart.defaults.color = cv("--muted"); Chart.defaults.borderColor = cv("--border");
    cfg.options = Object.assign({ responsive: true, maintainAspectRatio: false, interaction: { mode: "index", intersect: false }, layout: { padding: { top: 18, right: 24 } } }, cfg.options || {});
    cfg.options.plugins = Object.assign({ legend: { position: "bottom", labels: { boxWidth: 12, usePointStyle: true } } }, cfg.options.plugins || {});
    charts.push(new Chart(el, cfg));
  }

  /* ---------------- 共用狀態 ---------------- */
  const G = { tab: "reg", college: "" };
  const M = {}; // 各模組自己的學年等設定
  const inC = r => !G.college || r.college === G.college;
  const scopeName = () => G.college || "全校";

  /* ---------------- 共用計算 ---------------- */
  const intakeYears = uniq(T.intake.map(r => r.y)).sort(asc);
  const regYears = T.regSchool.map(r => r.y).sort(asc);
  // 就學穩定度：校＝教育部公開資料（手動輸入）；系＝校內 SQL 計算；院＝系加總
  const stabYears = T.stabSchool.map(r => r.y).sort(asc);                       // 有官方數字的學年
  const stabAllYears = uniq(T.stabDept.map(r => r.y).concat(stabYears)).sort(asc); // 含進行中學年
  const stabCalc = y => (T.stabSchoolCalc || []).find(r => r.y === y);
  const warnYears = uniq(T.warn.map(r => r.y)).sort(asc);
  const sclYears = uniq(T.scholarship.map(r => r.y)).sort(asc);
  const newsYears = uniq(T.news.map(r => r.year)).sort(asc);
  const indRows = T.indigenous.map(r => Object.assign({}, r, { pct: (r.leave + r.drop) / r.students * 100 }));
  const club = (() => {
    const years = uniq(T.clubs.map(r => r.y)).sort(asc);
    const day = new Map(T.dayStudents.map(r => [r.y, r.n]));
    const tot = y => sum(T.clubs.filter(r => r.y === y), r => r.n);
    const partial = new Set(years.filter((y, i) => i > 0 && tot(y) < tot(years[i - 1]) * 0.5));
    return { years, day, tot, partial, complete: years.filter(y => !partial.has(y)), rate: y => tot(y) / day.get(y) * 100 };
  })();
  const COLLEGES = uniq(T.regCollege.map(r => r.college)).sort();
  // 「不分院」（博雅學士學位學程）不在學院層級的圖表顯示；全校總數仍包含
  const HIDE_COLLEGE = "不分院";
  const showCol = r => r.college !== HIDE_COLLEGE;
  const regOf = y => G.college ? T.regCollege.find(r => r.y === y && r.college === G.college) : T.regSchool.find(r => r.y === y);
  // 回傳 { ...數字, src }：src = "official"（教育部）或 "calc"（校內 SQL）
  const stabOf = y => {
    if (G.college) { const r = T.stabCollege.find(x => x.y === y && x.college === G.college); return r && Object.assign({ src: "calc" }, r); }
    const o = T.stabSchool.find(x => x.y === y);
    if (o) return Object.assign({ src: "official" }, o);
    const c = stabCalc(y); return c && Object.assign({ src: "calc" }, c);
  };
  const intakeN = y => sum(T.intake.filter(r => r.y === y && inC(r)), r => r.n);
  const warnN = y => sum(T.warn.filter(r => r.y === y && inC(r)), r => r.n);

  /* =======================================================================
   * M1 生源調查
   * ===================================================================== */
  const COUNTY = {
    "臺北市": [25.06, 121.56, "北部"], "新北市": [24.95, 121.62, "北部"], "基隆市": [25.13, 121.74, "北部"], "桃園市": [24.93, 121.24, "北部"],
    "新竹市": [24.80, 120.96, "北部"], "新竹縣": [24.70, 121.15, "北部"], "宜蘭縣": [24.60, 121.70, "北部"],
    "苗栗縣": [24.49, 120.90, "中部"], "臺中市": [24.20, 120.75, "中部"], "彰化縣": [24.00, 120.48, "中部"], "南投縣": [23.84, 120.98, "中部"], "雲林縣": [23.70, 120.38, "中部"],
    "嘉義市": [23.48, 120.45, "南部"], "嘉義縣": [23.43, 120.62, "南部"], "臺南市": [23.10, 120.30, "南部"], "高雄市": [22.85, 120.52, "南部"], "屏東縣": [22.55, 120.60, "南部"],
    "花蓮縣": [23.75, 121.45, "東部"], "臺東縣": [22.90, 121.10, "東部"], "澎湖縣": [23.57, 119.60, "離島"], "金門縣": [24.44, 118.37, "離島"], "連江縣": [26.16, 119.95, "離島"]
  };
  const REGIONS = ["北部", "中部", "南部", "東部", "離島"];
  const schoolKind = n => (/^國立/.test(n) ? "國立" : /^(市立|縣立)|市立|縣立/.test(n) ? "公立（市縣立）" : /私立|^天主教|^基督/.test(n) ? "私立" : "其他");

  function mIntake() {
    const st = M.intake = Object.assign({ year: last(intakeYears) }, M.intake);
    const f = T.intake.filter(inC), fy = f.filter(r => r.y === st.year);
    const byYear = intakeYears.map(y => sum(f.filter(r => r.y === y), r => r.n));
    const gKey = G.college ? "dept" : "college";
    const groups = desc(gsum(fy.filter(showCol), gKey));
    const total = sum(fy, r => r.n), prevT = sum(f.filter(r => r.y === st.year - 1), r => r.n);
    const county = desc(gsum(fy, "county"));
    const regionShare = (rows, rg) => sum(rows.filter(r => (COUNTY[r.county] || [])[2] === rg), r => r.n) / Math.max(1, sum(rows, r => r.n)) * 100;
    const chShare = (rows, c) => sum(rows.filter(r => r.channel === c), r => r.n) / Math.max(1, sum(rows, r => r.n)) * 100;
    const y5 = st.year - 5, f5 = f.filter(r => r.y === y5);
    const sch = T.schools.filter(r => r.y === st.year && inC(r));
    const schPrev = gsum(T.schools.filter(r => r.y === st.year - 1 && inC(r)), "school");
    const unknown = sum(sch.filter(r => r.school.startsWith("（")), r => r.n);
    const sm = new Map();
    sch.filter(r => !r.school.startsWith("（")).forEach(r => { const o = sm.get(r.school) || { n: 0, ch: {} }; o.n += r.n; o.ch[r.channel] = (o.ch[r.channel] || 0) + r.n; sm.set(r.school, o); });
    const schTop = [...sm.entries()].sort((a, b) => b[1].n - a[1].n);
    const top10 = sum(schTop.slice(0, 10), s => s[1].n);
    const kind = new Map(); schTop.forEach(([n, o]) => kind.set(schoolKind(n), (kind.get(schoolKind(n)) || 0) + o.n));
    const maxSch = schTop.length ? schTop[0][1].n : 1;

    return {
      controls: sel("year", "入學年：", intakeYears.slice().reverse(), st.year),
      insights: [
        { tone: "", label: "個人申請占比", tag: `${st.year} 學年`, val: p1(chShare(fy, "個人申請")), desc: `${y5} 學年為 ${p1(chShare(f5, "個人申請"))}，五年 ${sg(chShare(fy, "個人申請") - chShare(f5, "個人申請"))} 個百分點` },
        { tone: "orange", label: "考試分發占比", tag: "五年變化", val: p1(chShare(fy, "考試分發")), desc: `較 ${y5} 學年 ${sg(chShare(fy, "考試分發") - chShare(f5, "考試分發"))} 個百分點；繁星推薦 ${p1(chShare(fy, "繁星推薦"))}` },
        { tone: "green", label: "中部生源占比（苗中彰投雲）", tag: "在地深耕", val: p1(regionShare(fy, "中部")), desc: `北部 ${p1(regionShare(fy, "北部"))}、南部 ${p1(regionShare(fy, "南部"))}；臺中市單一縣市 ${p1((county.find(c => c[0] === "臺中市") || [0, 0])[1] / total * 100)}` },
        { tone: "red", label: "前 10 名高中集中度", tag: "關係經營", val: p1(top10 / Math.max(1, total - unknown) * 100), desc: `第 1 名 ${schTop[0] ? esc(schTop[0][0]) + " " + schTop[0][1].n + " 人" : "—"}；共 ${schTop.length} 所高中` }
      ],
      steps: [["切換上方「入學年」與「學院」看各年生源結構", ".filters"], ["看入學管道與各院管道組成的變化", "#cardCh"], ["在縣市地圖與高中排名找出要經營的生源", "#cardMap"]],
      body: [
        card("s6", `${intakeYears[0]}–${last(intakeYears)} 學年入學人數趨勢`, `${scopeName()}・日間學士班・${st.year} 學年 ${fmt(total)} 人（較前一年 ${delta(total - prevT, " 人", false, 0)}）`, canvas("cA")),
        card("s6", `各${G.college ? "系" : "院"}入學人數`, `${st.year} 學年`, canvas("cB")),
        card("s6", "歷年入學管道 %", "繁星推薦／個人申請／考試分發占比", canvas("cC"), "cardCh"),
        card("s6", `各${G.college ? "系" : "院"}入學管道組成`, `${st.year} 學年・100% 堆疊`, canvas("cD")),
        card("s7", "學生通訊縣市分布 GIS 圖台", `${st.year} 學年・國土測繪中心電子地圖・圓點大小＝人數`, `<div id="countyMap"></div>`, "cardMap"),
        card("s5", "縣市排名", `${st.year} 學年・前 12 名`, hbars(county.slice(0, 12).map(([c, n]) => ({ name: `${c}（${(COUNTY[c] || [])[2] || "—"}）`, v: n, label: `${fmt(n)}（${p1(n / total * 100)}）` })))),
        card("s8", "歷年生源區域占比", "依學生通訊縣市歸區", canvas("cE")),
        card("s4", "公私立高中分布", `${st.year} 學年・依畢業學校名稱判斷`, canvas("cF")),
        card("s12", "畢業高中排名（前 50 名）", `${st.year} 學年・${schTop.length} 所學校${unknown ? `・另有 ${fmt(unknown)} 人未填畢業學校` : ""}`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>#</th><th class="l">畢業學校</th><th class="l">縣市</th><th>入學人數</th><th>前一年</th><th>增減</th>${CH.map(c => `<th>${c}</th>`).join("")}</tr></thead><tbody>${schTop.slice(0, 50).map(([n, o], i) => { const pv = schPrev.get(n) || 0;
            return `<tr><td>${i + 1}</td><td class="l">${esc(n)}</td><td class="l">${D.schoolCounty[n] || "—"}</td><td class="bar-cell"><i style="width:${o.n / maxSch * 85}%"></i><span>${o.n}</span></td><td>${pv}</td><td>${delta(o.n - pv, "", false, 0)}</td>${CH.map(c => `<td>${o.ch[c] || 0}</td>`).join("")}</tr>`; }).join("")}</tbody></table></div>`)
      ].join(""),
      after() {
        const ser = SER(), chc = CHC();
        chart("cA", { type: "bar", data: { labels: intakeYears.map(y => y + ""), datasets: [{ label: "入學人數", data: byYear, backgroundColor: intakeYears.map(y => y === st.year ? cv("--teal-2") : cv("--s1")), borderRadius: 5 }] }, options: { plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: (v, i, j) => { const keep = [0, byYear.length - 1, byYear.indexOf(Math.min(...byYear)), intakeYears.indexOf(st.year)]; return keep.includes(j) ? fmt(v) : ""; } } }, scales: { y: { beginAtZero: false, suggestedMin: Math.min(...byYear) * 0.8 } } } });
        chart("cB", { type: "bar", data: { labels: groups.map(g => g[0]), datasets: [{ label: "人數", data: groups.map(g => g[1]), backgroundColor: cv("--s1"), borderRadius: 4 }] }, options: { indexAxis: "y", plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => v + " 人" } } } });
        chart("cC", { type: "line", data: { labels: intakeYears, datasets: CH.map((c, i) => ({ label: c, data: intakeYears.map(y => +chShare(f.filter(r => r.y === y), c).toFixed(1)), borderColor: chc[i], backgroundColor: chc[i], pointRadius: 4, borderWidth: 2 })) }, options: { scales: { y: { ticks: { callback: v => v + "%" } } } } });
        chart("cD", { type: "bar", data: { labels: groups.map(g => g[0]), datasets: CH.map((c, i) => ({ label: c, backgroundColor: chc[i], data: groups.map(([g]) => +chShare(fy.filter(r => r[gKey] === g), c).toFixed(1)) })) }, options: { indexAxis: "y", plugins: { valueLabels: { enabled: false } }, scales: { x: { stacked: true, max: 100, ticks: { callback: v => v + "%" } }, y: { stacked: true } } } });
        chart("cE", { type: "line", data: { labels: intakeYears, datasets: REGIONS.map((rg, i) => ({ label: rg, borderColor: ser[i], backgroundColor: ser[i], pointRadius: 2, data: intakeYears.map(y => +regionShare(f.filter(r => r.y === y), rg).toFixed(1)) })) }, options: { scales: { y: { ticks: { callback: v => v + "%" } } } } });
        const ks = desc(kind);
        chart("cF", { type: "doughnut", data: { labels: ks.map(k => k[0]), datasets: [{ data: ks.map(k => k[1]), backgroundColor: [ser[0], ser[2], ser[3], ser[8]], borderColor: cv("--card") }] }, options: { interaction: { mode: "nearest" }, cutout: "58%" } });
        if (window.L) {
          leafletMap = L.map("countyMap", { scrollWheelZoom: false }).setView([23.75, 120.6], 7);
          L.tileLayer("https://wmts.nlsc.gov.tw/wmts/EMAP/default/GoogleMapsCompatible/{z}/{y}/{x}", { maxZoom: 18, attribution: "© 內政部國土測繪中心" }).addTo(leafletMap);
          const mx = county.length ? county[0][1] : 1;
          L.circleMarker([24.1797, 120.6007], { radius: 6, color: "#fff", weight: 2, fillColor: "#e0412f", fillOpacity: 1 }).bindTooltip("東海大學").addTo(leafletMap);
          county.forEach(([c, n]) => { const g = COUNTY[c]; if (!g) return;
            L.circleMarker([g[0], g[1]], { radius: 5 + Math.sqrt(n / mx) * 28, color: "#fff", weight: 1, fillColor: cv("--teal"), fillOpacity: .3 + .5 * n / mx }).bindTooltip(`${c}：${fmt(n)} 人（${p1(n / total * 100)}）`).addTo(leafletMap); });
        }
      }
    };
  }

  /* =======================================================================
   * M2 註冊率、M3 就學穩定度
   * ===================================================================== */
  function collegeMinis(rows, tg, opts, footFn) {
    return `<div class="mini-grid g3">${rows.map(c => { const s = status(c.rate, tg, opts); return `<div class="mini ${G.college === c.college ? "hl" : ""}"><h4>${c.college}</h4>${donut(c.rate, s.text, "", s.cls, true)}<div class="fn">${footFn(c)}</div></div>`; }).join("")}</div>`;
  }

  function mReg() {
    const st = M.reg = Object.assign({ year: last(regYears) }, M.reg);
    const tg = target("reg");
    const sc = regOf(st.year), s0 = status(sc.rate, tg, { full: true });
    const depAll = T.regDept.filter(r => r.y === st.year);
    const dep = depAll.filter(inC);
    const prev = new Map(T.regDept.filter(r => r.y === st.year - 1).map(r => [r.dept, r.rate]));
    const cnt = { full: dep.filter(r => r.rate >= 100).length, good: dep.filter(r => r.rate < 100 && r.rate >= tg).length, bad: dep.filter(r => r.rate < tg).length };
    const cols = T.regCollege.filter(r => r.y === st.year).sort((a, b) => b.rate - a.rate);
    const worst = dep.slice().sort((a, b) => a.rate - b.rate);
    const trend = regYears.map(regOf);
    const avg5 = sum(trend.slice(-5), r => r.rate) / Math.min(5, trend.length);
    return {
      controls: numIn("target", "目標 %：", tg) + sel("year", "學年：", regYears.slice().reverse(), st.year),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: `${scopeName()}註冊率`, tag: s0.text, val: p2(sc.rate), desc: `缺額 ${fmt(sc.vacancy)} 名；目標 ${tg}%，差距 ${sg(sc.rate - tg, 2)} 個百分點` },
        { tone: "", label: "滿招／達標／未達標系數", tag: "單位：系", val: `${cnt.full} / ${cnt.good} / ${cnt.bad}`, desc: `共 ${dep.length} 系；滿招＝註冊率 100%` },
        { tone: "red", label: "註冊率最低學系", tag: "優先關注", val: worst[0] ? p1(worst[0].rate) : "—", desc: worst.slice(0, 3).map(r => `${r.dept} ${p1(r.rate)}（缺 ${r.vacancy}）`).join("、") },
        { tone: "orange", label: "近 5 年平均註冊率", tag: `${regYears[Math.max(0, regYears.length - 5)]}–${last(regYears)}`, val: p2(avg5), desc: `歷年最低 ${p2(Math.min(...trend.map(r => r.rate)))}（${trend.reduce((a, b) => (b.rate < a.rate ? b : a)).y} 學年）` }
      ],
      steps: [["在上方輸入目標值，達標狀態會即時重算", ".filters"], ["比對各學院甜甜圈，找出未達標系數多的學院", "#cardCols"], ["在各系表格看缺額與較前一年增減", "#cardDept"]],
      body: [
        card("s5", `${st.year} 學年${scopeName()}註冊率`, "日間學士班（含四技）",
          `<div class="big-row">${donut(sc.rate, s0.text, `缺額 ${fmt(sc.vacancy)} 名`, s0.cls)}<table class="stat-table"><tr><td colspan="2"><b>達標概況統計</b> <span class="sub">單位：系數</span></td></tr><tr><td>滿招</td><td>${cnt.full}</td></tr><tr><td>達標</td><td>${cnt.good}</td></tr><tr><td>未達標</td><td>${cnt.bad}</td></tr><tr><td>總計</td><td>${dep.length}</td></tr></table></div>${canvas("cTrend", "short")}`),
        card("s7", "各學院註冊率", `${st.year} 學年・目標 ${tg}%`, collegeMinis(cols, tg, { full: true }, c => `缺額 ${c.vacancy} 名・未達標 ${depAll.filter(d => d.college === c.college && d.rate < tg).length} 系`), "cardCols"),
        card("s12", `各系註冊率（${scopeName()}）`, "依學院、註冊率由低到高排序",
          `<div class="table-wrap"><table class="data"><thead><tr><th>學院</th><th class="l">學系</th><th>註冊率</th><th>較前一年</th><th>缺額</th><th class="l">狀態</th></tr></thead><tbody>${dep.slice().sort((a, b) => a.college.localeCompare(b.college) || a.rate - b.rate).map(r => { const s = status(r.rate, tg, { full: true }); const pv = prev.get(r.dept);
            return `<tr><td>${r.college}</td><td class="l">${r.dept}</td><td>${p1(r.rate)}</td><td>${pv != null ? delta(r.rate - pv) : "—"}</td><td>${r.vacancy}</td><td class="l"><span class="chip ${s.cls}">${s.text}</span></td></tr>`; }).join("")}</tbody></table></div>`, "cardDept")
      ].join(""),
      after() {
        chart("cTrend", { data: { labels: regYears, datasets: [
          { type: "line", label: "註冊率 %", data: trend.map(r => +r.rate.toFixed(2)), borderColor: cv("--teal"), backgroundColor: cv("--teal"), yAxisID: "y2", pointRadius: regYears.map(y => y === st.year ? 6 : 3) },
          { type: "bar", label: "缺額", data: trend.map(r => r.vacancy), backgroundColor: cv("--track"), yAxisID: "y", borderRadius: 3 }] },
          options: { plugins: { valueLabels: { enabled: true, only: [1] } }, scales: { y: { title: { display: true, text: "缺額" } }, y2: { position: "right", suggestedMin: 75, max: 100, grid: { drawOnChartArea: false } } } } });
      }
    };
  }

  function mStab() {
    const st = M.stab = Object.assign({ year: last(stabYears) }, M.stab);
    const tg = target("stab");
    const sc = stabOf(st.year), s0 = status(sc.rate, tg);
    const depAll = T.stabDept.filter(r => r.y === st.year && showCol(r)), dep = depAll.filter(inC);
    const prev = new Map(T.stabDept.filter(r => r.y === st.year - 1).map(r => [r.dept, r.rate]));
    const cols = T.stabCollege.filter(r => r.y === st.year && showCol(r)).sort((a, b) => b.rate - a.rate);
    const lv = T.leaves.filter(r => r.y === st.year && inC(r)), dr = T.drops.filter(r => r.y === st.year && inC(r));
    const lvR = desc(gsum(lv, "reason")).slice(0, 10), drR = desc(gsum(dr, "reason")).slice(0, 10);
    const lvT = sum(lv, r => r.n), drT = sum(dr, r => r.n);
    const dest = desc(gsum(dr.filter(r => r.destKind !== "無"), "destKind"));
    const destTop = desc(gsum(T.dropDest.filter(inC), "school")).slice(0, 12);
    // 趨勢只畫一條：每個學年用與甜甜圈相同的來源（有教育部數字就用教育部，否則用校內計算）
    const series = stabAllYears.map(stabOf);
    const y1 = sum([...lv, ...dr].filter(r => r.grade === 1), r => r.n);
    const inProgress = y => !stabYears.includes(y) && y === last(stabAllYears);
    const srcText = sc.src === "official" ? "教育部大專校院公開資料（手動輸入）" : G.college ? "校內 SQL 計算（系加總）" : "校內 SQL 計算（教育部尚未公布）";
    const CALC_NOTE = "校內 SQL 計算・第 1 學期註冊／休學／退學名單";
    return {
      controls: numIn("target", "目標 %：", tg) + sel("year", "學年：", stabAllYears.slice().reverse().map(y => [y, inProgress(y) ? `${y}（進行中）` : y]), st.year),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: `${scopeName()}就學穩定度`, tag: `${s0.text}・${sc.src === "official" ? "教育部" : "校內計算"}`, val: p2(sc.rate), desc: `在學 ${fmt(sc.enrolled)}；學年底休學 ${fmt(sc.leave)}、學期間退學 ${fmt(sc.drop)}` },
        { tone: "red", label: "未達標學系", tag: `目標 ${tg}%`, val: `${dep.filter(r => r.rate < tg).length} / ${dep.length} 系`, desc: dep.slice().sort((a, b) => a.rate - b.rate).slice(0, 3).map(r => `${r.dept} ${p1(r.rate)}`).join("、") },
        { tone: "orange", label: "首要休學原因", tag: `${st.year} 學年`, val: lvR[0] ? p1(lvR[0][1] / lvT * 100) : "—", desc: lvR[0] ? `${lvR[0][0]}（${lvR[0][1]} 人次）；其次 ${lvR.slice(1, 3).map(r => r[0]).join("、")}` : "" },
        { tone: "", label: "首要退學原因", tag: `${st.year} 學年`, val: drR[0] ? p1(drR[0][1] / drT * 100) : "—", desc: drR[0] ? `${drR[0][0]}（${drR[0][1]} 人次）；1 年級休退學 ${fmt(y1)} 人次` : "" }
      ],
      steps: [["設定目標值並切換學年", ".filters"], ["比較各學院穩定度，再到表格看各系休退學人數", "#cardCols"], ["看休學／退學原因與年級，規劃關懷介入時點", "#cardWhy"]],
      body: [
        card("s5", `${st.year} 學年${scopeName()}就學穩定度${inProgress(st.year) ? '<span class="flag">學年進行中</span>' : ""}`, `來源：${srcText}｜(在學 − 休學 − 退學) ÷ 在學`,
          `<div class="big-row">${donut(sc.rate, s0.text, `休 ${fmt(sc.leave)}・退 ${fmt(sc.drop)}`, s0.cls)}<table class="stat-table"><tr><td colspan="2"><b>達標概況統計</b> <span class="sub">單位：系數</span></td></tr><tr><td>達標</td><td>${dep.filter(r => r.rate >= tg).length}</td></tr><tr><td>未達標</td><td>${dep.filter(r => r.rate < tg).length}</td></tr><tr><td>總計</td><td>${dep.length}</td></tr></table></div>${canvas("cTrend", "short")}<p class="sub" style="margin:6px 0 0">${G.college ? "學院數字為校內 SQL 計算（系加總）" : `全校數字採教育部公開資料${series.some(r => r && r.src === "calc") ? "；＊為教育部尚未公布的學年，暫以校內 SQL 計算（空心點、虛線）" : ""}`}</p>`),
        card("s7", "各學院就學穩定度", `${st.year} 學年・目標 ${tg}%・${CALC_NOTE}（系加總）`, collegeMinis(cols, tg, {}, c => `休 ${c.leave}・退 ${c.drop}・未達標 ${depAll.filter(d => d.college === c.college && d.rate < tg).length} 系`), "cardCols"),
        card("s12", `各系就學穩定度（${scopeName()}）`, `依學院、穩定度由低到高排序・${CALC_NOTE}`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>學院</th><th class="l">學系</th><th>在學</th><th>休學</th><th>退學</th><th>穩定度</th><th>較前一年</th><th class="l">狀態</th></tr></thead><tbody>${dep.slice().sort((a, b) => a.college.localeCompare(b.college) || a.rate - b.rate).map(r => { const s = status(r.rate, tg); const pv = prev.get(r.dept);
            return `<tr><td>${r.college}</td><td class="l">${r.dept}</td><td>${fmt(r.enrolled)}</td><td>${r.leave}</td><td>${r.drop}</td><td>${p1(r.rate)}</td><td>${pv != null ? delta(r.rate - pv) : "—"}</td><td class="l"><span class="chip ${s.cls}">${s.text}</span></td></tr>`; }).join("")}</tbody></table></div>`),
        card("s6", "休學原因 TOP 10", `${scopeName()}・${st.year} 學年 ${fmt(lvT)} 人次`, hbars(lvR.map(([k, v]) => ({ name: k, v, label: `${v}（${p1(v / lvT * 100)}）` })), "c2"), "cardWhy"),
        card("s6", "退學原因 TOP 10", `${scopeName()}・${st.year} 學年 ${fmt(drT)} 人次`, hbars(drR.map(([k, v]) => ({ name: k, v, label: `${v}（${p1(v / drT * 100)}）` })), "c3")),
        card("s4", "休退學年級分布", `${scopeName()}・${st.year} 學年`, canvas("cGr")),
        card("s4", "退學轉往學校類型", `${st.year} 學年有填轉學校者（不含本校）`, canvas("cDest")),
        card("s4", "退學轉往學校 TOP 12", "105 學年起累計", hbars(destTop.map(([k, v]) => ({ name: k, v, label: v + " 人次" })), "c1"))
      ].join(""),
      after() {
        const isCalc = series.map(r => !!r && r.src === "calc" && !G.college); // 全校口徑下改用校內計算的學年
        chart("cTrend", { data: { labels: stabAllYears.map((y, i) => isCalc[i] ? `${y}*` : y + ""), datasets: [
          { type: "line", label: "就學穩定度 %", data: series.map(r => (r ? +r.rate.toFixed(2) : null)), borderColor: cv("--teal"), backgroundColor: cv("--teal"), yAxisID: "y2",
            pointRadius: stabAllYears.map(y => y === st.year ? 6 : 3), pointBackgroundColor: isCalc.map(c => c ? cv("--card") : cv("--teal")),
            segment: { borderDash: ctx => (isCalc[ctx.p1DataIndex] ? [5, 4] : undefined) } },
          { type: "bar", label: "休學", data: series.map(r => r ? r.leave : null), backgroundColor: cv("--s7"), stack: "a", yAxisID: "y" },
          { type: "bar", label: "退學", data: series.map(r => r ? r.drop : null), backgroundColor: cv("--ch1"), stack: "a", yAxisID: "y" }] },
          options: { scales: { y: { stacked: true }, y2: { position: "right", suggestedMin: 85, max: 100, grid: { drawOnChartArea: false } } } } });
        const gr = [1, 2, 3, 4, 5];
        chart("cGr", { type: "bar", data: { labels: gr.map(g => g + " 年級"), datasets: [
          { label: "休學", backgroundColor: cv("--s7"), data: gr.map(g => sum(lv.filter(r => r.grade === g), r => r.n)) },
          { label: "退學", backgroundColor: cv("--ch1"), data: gr.map(g => sum(dr.filter(r => r.grade === g), r => r.n)) }] }, options: { plugins: { valueLabels: { enabled: true } } } });
        const ser = SER();
        chart("cDest", { type: "doughnut", data: { labels: dest.map(d => d[0]), datasets: [{ data: dest.map(d => d[1]), backgroundColor: [ser[0], ser[2], ser[8], ser[3]], borderColor: cv("--card") }] }, options: { interaction: { mode: "nearest" }, cutout: "58%" } });
      }
    };
  }

  /* =======================================================================
   * M4 學業預警（學期二分之一不及格名單）
   * ===================================================================== */
  function mWarn() {
    const st = M.warn = Object.assign({ year: last(warnYears) }, M.warn);
    const f = T.warn.filter(inC), fy = f.filter(r => r.y === st.year);
    const tot = sum(fy, r => r.n), prevT = sum(f.filter(r => r.y === st.year - 1), r => r.n);
    const nLv = sum(fy.filter(r => r.status === "休學"), r => r.n), nDr = sum(fy.filter(r => r.status === "退學"), r => r.n), nY = sum(fy.filter(r => r.dropped === "Y"), r => r.n);
    const g1 = sum(fy.filter(r => r.grade === 1), r => r.n);
    const sems = []; warnYears.forEach(y => [1, 2].forEach(t => sems.push([y, t])));
    const enr = new Map(T.stabCollege.filter(r => r.y === st.year).map(r => [r.college, r.enrolled]));
    const byCol = desc(gsum(T.warn.filter(r => r.y === st.year), "college"));
    const ratio = byCol.filter(([c]) => enr.get(c)).map(([c, n]) => [c, n / enr.get(c) * 100]).sort((a, b) => b[1] - a[1]);
    const dm = new Map();
    fy.forEach(r => { const o = dm.get(r.dept) || { college: r.college, n: 0, g: {}, lv: 0, dr: 0, y: 0 }; o.n += r.n; o.g[r.grade] = (o.g[r.grade] || 0) + r.n; if (r.status === "休學") o.lv += r.n; if (r.status === "退學") o.dr += r.n; if (r.dropped === "Y") o.y += r.n; dm.set(r.dept, o); });
    const depts = [...dm.entries()].sort((a, b) => b[1].n - a[1].n);
    const times = T.warnTimes.filter(r => r.times > 0);
    const tl = uniq(times.map(r => r.times)).sort(asc);
    const twice = sum(times.filter(r => r.times === 2 && r.dropped === "N"), r => r.n);
    return {
      controls: sel("year", "學年：", warnYears.slice().reverse(), st.year),
      insights: [
        { tone: "red", label: "學期二分之一不及格名單", tag: `${st.year} 學年`, val: `${fmt(tot)} 人次`, desc: `${scopeName()}上下學期合計；較前一年 ${delta(tot - prevT, " 人次", true, 0)}` },
        { tone: "orange", label: "1 年級占名單比例", tag: "新生適應", val: p1(g1 / Math.max(1, tot) * 100), desc: `1 年級 ${fmt(g1)} 人次；當學期即休學 ${nLv}、退學 ${nDr} 人次` },
        { tone: "", label: "累計 2 次、尚未退學", tag: "高風險名單", val: `${fmt(twice)} 人次`, desc: "全校 110–114 學年紀錄；再列入一次即達「累計三次」退學門檻" },
        { tone: "green", label: "名單人次÷在學人數 最高學院", tag: `${st.year} 學年`, val: ratio[0] ? p1(ratio[0][1]) : "—", desc: ratio.slice(0, 3).map(([c, v]) => `${c} ${p1(v)}`).join("、") }
      ],
      steps: [["切換學年與學院", ".filters"], ["看累計次數與退學標記的關係，鎖定累計 2 次的學生", "#cardTimes"], ["在各系表格找出名單集中的學系與年級", "#cardDeptW"]],
      body: [
        card("s7", "各學期二分之一不及格名單人次", `${scopeName()}・依當學期休退學狀態`, canvas("cSem")),
        card("s5", "累計列入次數 × 是否退學標記", "全校・次數愈多，標記「是否退學＝Y」愈多", canvas("cTimes"), "cardTimes"),
        card("s7", "各學院名單人次與「名單人次÷在學人數」", `${st.year} 學年・上下學期人次合計，非人數；在學人數取自就學穩定度（系加總，校內計算）`, canvas("cCol")),
        card("s5", "名單年級分布", `${scopeName()}・${st.year} 學年`, canvas("cGrade")),
        card("s12", `各系名單人次（${scopeName()}）`, `${st.year} 學年`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>學院</th><th class="l">學系</th><th>名單人次</th><th>1 年級</th><th>2 年級</th><th>3 年級</th><th>4 年級以上</th><th>當學期休學</th><th>當學期退學</th><th>是否退學＝Y</th></tr></thead><tbody>${depts.map(([d, o]) =>
            `<tr><td>${o.college}</td><td class="l">${d}</td><td class="bar-cell"><i style="width:${o.n / depts[0][1].n * 85}%"></i><span>${o.n}</span></td><td>${o.g[1] || 0}</td><td>${o.g[2] || 0}</td><td>${o.g[3] || 0}</td><td>${(o.g[4] || 0) + (o.g[5] || 0)}</td><td>${o.lv}</td><td>${o.dr}</td><td>${o.y}</td></tr>`).join("")}</tbody></table></div>`, "cardDeptW")
      ].join(""),
      after() {
        const stt = [["在學", cv("--s2")], ["休學", cv("--s7")], ["退學", cv("--ch1")]];
        chart("cSem", { type: "bar", data: { labels: sems.map(([y, t]) => `${y}-${t}`), datasets: stt.map(([s, c]) => ({ label: s, backgroundColor: c, data: sems.map(([y, t]) => sum(f.filter(r => r.y === y && r.term === t && r.status === s), r => r.n)) })) }, options: { scales: { x: { stacked: true }, y: { stacked: true } } } });
        chart("cTimes", { type: "bar", data: { labels: tl.map(t => t + " 次"), datasets: [["N", cv("--s2")], ["Y", cv("--i-red")], ["無紀錄", cv("--s9")]].map(([k, c]) => ({ label: k === "無紀錄" ? k : `是否退學＝${k}`, backgroundColor: c, data: tl.map(t => sum(times.filter(r => r.times === t && r.dropped === k), r => r.n)) })) }, options: { scales: { x: { stacked: true }, y: { stacked: true } } } });
        chart("cCol", { data: { labels: byCol.map(c => c[0]), datasets: [
          { type: "line", label: "名單人次÷在學人數 %", data: byCol.map(([c, n]) => enr.get(c) ? +(n / enr.get(c) * 100).toFixed(1) : null), borderColor: cv("--i-red"), backgroundColor: cv("--i-red"), yAxisID: "y2" },
          { type: "bar", label: "名單人次", data: byCol.map(c => c[1]), backgroundColor: cv("--s1"), yAxisID: "y", borderRadius: 3 }] },
          options: { plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v + "%" } }, scales: { y2: { position: "right", grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } } } } });
        chart("cGrade", { type: "bar", data: { labels: ["1 年級", "2 年級", "3 年級", "4 年級以上"], datasets: [{ label: "人次", backgroundColor: cv("--s1"), borderRadius: 5, data: [1, 2, 3].map(g => sum(fy.filter(r => r.grade === g), r => r.n)).concat(sum(fy.filter(r => r.grade >= 4), r => r.n)) }] }, options: { plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => fmt(v) } } } });
      }
    };
  }

  /* =======================================================================
   * M5 社團參與率
   * ===================================================================== */
  function mClubs() {
    const st = M.clubs = Object.assign({ year: last(club.complete) }, M.clubs);
    const tg = target("clubs");
    const types = uniq(T.clubs.map(r => r.type));
    const r = club.rate(st.year), hasPrev = club.years.includes(st.year - 1), rp = hasPrev ? club.rate(st.year - 1) : null;
    const s0 = status(r, tg);
    const tr = (t, y) => sum(T.clubs.filter(x => x.y === y && x.type === t), x => x.n) / club.day.get(y) * 100;
    const mxT = Math.max(...types.map(t => tr(t, st.year))) * 1.2;
    const rows = T.clubs.filter(x => x.y === st.year).sort((a, b) => b.n - a.n);
    const prev = new Map(T.clubs.filter(x => x.y === st.year - 1).map(x => [x.name, x.n]));
    const tShare = desc(new Map(types.map(t => [t, tr(t, st.year)])));
    const tGrow = hasPrev ? types.map(t => [t, tr(t, st.year) - tr(t, st.year - 1)]).sort((a, b) => b[1] - a[1]) : [];
    return {
      controls: numIn("target", "目標 %：", tg) + sel("year", "學年度：", club.years.slice().reverse().map(y => [y, club.partial.has(y) ? `${y}（未完整）` : y]), st.year),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: "社團參與率", tag: s0.text, val: p1(r), desc: `${fmt(club.tot(st.year))} 人次 ÷ 日間學士班 ${fmt(club.day.get(st.year))} 人；距目標 ${sg(r - tg)} 個百分點` },
        { tone: "", label: "參與最多類型", tag: `${st.year} 學年`, val: tShare[0] ? p1(tShare[0][1]) : "—", desc: tShare[0] ? `${tShare[0][0]}；其次 ${tShare.slice(1, 3).map(([t, v]) => `${t} ${p1(v)}`).join("、")}` : "" },
        { tone: "orange", label: "成長最多類型", tag: "較前一年", val: tGrow[0] ? sg(tGrow[0][1]) + "%" : "—", desc: tGrow[0] ? `${tGrow[0][0]}；下降最多：${last(tGrow)[0]} ${sg(last(tGrow)[1])}%` : "無前一年資料" },
        { tone: "green", label: "社團總數", tag: `${st.year} 學年`, val: `${rows.length} 個`, desc: `平均每社 ${(club.tot(st.year) / Math.max(1, rows.length)).toFixed(1)} 人；最大社團 ${rows[0] ? esc(rows[0].name) + " " + rows[0].n + " 人" : "—"}` }
      ],
      steps: [["輸入參與率目標值、切換學年度", ".filters"], ["比較 7 類社團參與率與較前一年增減", "#cardTypes"], ["在排名表找出成長或流失的社團", "#cardClubs"]],
      body: [
        card("s4", "社團參與率", `${st.year} 學年・全校口徑`, `${donut(r, s0.text, `${fmt(club.tot(st.year))} 人次`, s0.cls)}<p style="text-align:center;margin:0">較前一年 ${rp != null ? delta(r - rp, "%") : "—"}</p>`),
        card("s8", "各類型社團參與率", `${st.year} 學年・較前一年增減`, `<div class="mini-grid">${types.map(t => { const v = tr(t, st.year); const pv = hasPrev ? tr(t, st.year - 1) : null;
          return `<div class="mini"><h4>${t}</h4><div class="fn">${pv != null ? delta(v - pv, "%") : ""}</div>${donut(v, "參與率", `共 ${T.clubs.filter(x => x.y === st.year && x.type === t).length} 社`, "plain", true, mxT)}</div>`; }).join("")}</div>`, "cardTypes"),
        card("s7", "歷年社團參與率", `折線：整體參與率；長條：各類型人次${club.partial.size ? `<span class="flag">${[...club.partial].join("、")} 學年資料未完整</span>` : ""}`, canvas("cTrend", "tall")),
        card("s5", "社團人數排名", `${st.year} 學年・${rows.length} 個社團`,
          `<div class="table-wrap" style="max-height:380px"><table class="data"><thead><tr><th>社團</th><th class="l">類型</th><th>人數</th><th>較前一年</th></tr></thead><tbody>${rows.map(c => `<tr><td>${esc(c.name)}</td><td class="l">${c.type}</td><td>${c.n}</td><td>${prev.has(c.name) ? delta(c.n - prev.get(c.name), "", false, 0) : "—"}</td></tr>`).join("")}</tbody></table></div>`, "cardClubs")
      ].join(""),
      after() {
        const ser = SER();
        chart("cTrend", { data: { labels: club.years.map(y => club.partial.has(y) ? `${y}*` : y + ""), datasets: [
          { type: "line", label: "參與率 %", data: club.years.map(y => +club.rate(y).toFixed(1)), borderColor: cv("--text"), backgroundColor: cv("--text"), yAxisID: "y2" },
          ...types.map((t, i) => ({ type: "bar", label: t, stack: "a", backgroundColor: ser[i], yAxisID: "y", data: club.years.map(y => sum(T.clubs.filter(x => x.y === y && x.type === t), x => x.n)) }))] },
          options: { plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v + "%" } }, scales: { y: { stacked: true }, y2: { position: "right", min: 0, grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } } } } });
      }
    };
  }

  /* =======================================================================
   * M6 獎學金資源
   * ===================================================================== */
  function mScholar() {
    const rows = T.scholarship, types = uniq(rows.map(r => r.type));
    const st = M.scholar = Object.assign({ year: last(sclYears) }, M.scholar);
    const yr = y => rows.filter(r => r.y === y);
    const get = (y, t) => rows.find(x => x.y === y && x.type === t);
    const amt = sum(yr(st.year), r => r.amount), ppl = sum(yr(st.year), r => r.people), amtP = sum(yr(st.year - 1), r => r.amount);
    const share = desc(new Map(types.map(t => [t, ((get(st.year, t) || {}).amount || 0) / amt * 100])));
    const chg = types.map(t => { const a = get(st.year, t), b = get(st.year - 1, t); return [t, a && b ? (a.amount - b.amount) : null]; }).filter(x => x[1] != null).sort((a, b) => b[1] - a[1]);
    return {
      controls: sel("year", "學年：", sclYears.slice().reverse(), st.year),
      insights: [
        { tone: "", label: "獎助學金總金額", tag: `${st.year} 學年`, val: `${(amt / 1e8).toFixed(2)} 億`, desc: `${fmt(amt)} 元；較前一年 ${amtP ? delta((amt - amtP) / 1e4, " 萬元", false, 0) : "—"}` },
        { tone: "green", label: "總人次／人均金額", tag: "受惠廣度", val: fmt(ppl), desc: `每人次平均 ${fmt(amt / ppl)} 元` },
        { tone: "orange", label: "最大類別占比", tag: "結構", val: share[0] ? p1(share[0][1]) : "—", desc: share.slice(0, 3).map(([t, v]) => `${t} ${p1(v)}`).join("、") },
        { tone: "red", label: "金額增減最大類別", tag: "較前一年", val: chg[0] ? `${sg(chg[0][1] / 1e4, 0)} 萬` : "—", desc: chg.length ? `${chg[0][0]}；減少最多：${last(chg)[0]} ${sg(last(chg)[1] / 1e4, 0)} 萬` : "" }
      ],
      steps: [["切換學年查看當年總人次與金額", ".filters"], ["看各類別金額結構的變化", "#cardStack"], ["在小圖比較各類別人次與金額走勢", "#cardTypes"]],
      body: [
        card("s4", `${st.year} 學年獎助學金`, "全校口徑", `<table class="stat-table"><tr><td>總人次</td><td>${fmt(ppl)}</td></tr><tr><td>總金額</td><td>${fmt(amt)}</td></tr><tr><td>較前一年金額</td><td>${amtP ? `<span class="${amt >= amtP ? "up" : "down"}">${amt >= amtP ? "▲" : "▼"}${fmt(Math.abs(amt - amtP))}</span>` : "—"}</td></tr></table>${canvas("cShare", "short")}`),
        card("s8", "歷年金額結構", "各類別金額堆疊（元）", canvas("cStack", "tall"), "cardStack"),
        `<div class="card s12" id="cardTypes"><h3>各類別人次與金額</h3><p class="sub">長條：人次；折線：金額</p><div class="grid">${types.map((t, i) => `<div class="card s4" style="box-shadow:none"><h3>${t}</h3>${canvas("cT" + i, "short")}<table class="data"><thead><tr><th>學年</th><th>人次</th><th>金額</th></tr></thead><tbody>${sclYears.map(y => { const r = get(y, t); return `<tr${y === st.year ? ' class="hl"' : ""}><td>${y}</td><td>${r ? fmt(r.people) : "—"}</td><td>${r ? fmt(r.amount) : "—"}</td></tr>`; }).join("")}</tbody></table></div>`).join("")}</div><p class="formula"><b>計算方式</b>各學年該類別獎助學金人次、金額加總；長條＝人次、折線＝金額（M＝百萬元）</p></div>`
      ].join(""),
      after() {
        const ser = SER();
        chart("cStack", { type: "bar", data: { labels: sclYears, datasets: types.map((t, i) => ({ label: t, backgroundColor: ser[i], data: sclYears.map(y => (get(y, t) || {}).amount || 0) })) }, options: { scales: { x: { stacked: true }, y: { stacked: true, ticks: { callback: v => (v / 1e6) + "M" } } } } });
        chart("cShare", { type: "doughnut", data: { labels: share.map(s => s[0]), datasets: [{ data: share.map(s => +s[1].toFixed(1)), backgroundColor: share.map(s => ser[types.indexOf(s[0])]), borderColor: cv("--card") }] }, options: { interaction: { mode: "nearest" }, cutout: "58%", plugins: { legend: { position: "right" } } } });
        types.forEach((t, i) => chart("cT" + i, { data: { labels: sclYears, datasets: [
          { type: "line", label: "金額", yAxisID: "y2", borderColor: cv("--s5"), backgroundColor: cv("--s5"), data: sclYears.map(y => (get(y, t) || {}).amount ?? null) },
          { type: "bar", label: "人次", yAxisID: "y", borderRadius: 3, backgroundColor: sclYears.map(y => y === st.year ? cv("--teal-2") : cv("--s1")), data: sclYears.map(y => (get(y, t) || {}).people ?? null) }] },
          options: { plugins: { legend: { display: false } }, scales: { y2: { position: "right", grid: { drawOnChartArea: false }, ticks: { callback: v => (v / 1e6).toFixed(1) + "M" } } } } }));
      }
    };
  }

  /* =======================================================================
   * M7 新聞曝光度
   * ===================================================================== */
  function mNews() {
    const rows = T.news;
    const st = M.news = Object.assign({ year: "", month: "", q: "" }, M.news);
    const cell = (y, m) => sum(rows.filter(r => r.year === y && r.month === m), r => r.n);
    const mx = Math.max(...newsYears.flatMap(y => Array.from({ length: 12 }, (_, i) => cell(y, i + 1))));
    const ly = last(newsYears), lm = Math.max(...rows.filter(r => r.year === ly).map(r => r.month));
    const ytd = (y) => sum(rows.filter(r => r.year === y && r.month <= lm), r => r.n);
    const list = rows.filter(r => (!st.year || r.year === +st.year) && (!st.month || r.month === +st.month) && (!st.q || String(r.title).includes(st.q))).sort((a, b) => b.year - a.year || b.month - a.month || b.day - a.day);
    const peak = newsYears.flatMap(y => Array.from({ length: 12 }, (_, i) => [y, i + 1, cell(y, i + 1)])).sort((a, b) => b[2] - a[2])[0];
    const topNews = rows.filter(r => r.year === ly).sort((a, b) => b.n - a.n)[0];
    const scope = `${st.year ? st.year + " 年" : "全部年份"}${st.month ? st.month + " 月" : ""}${st.q ? `・含「${esc(st.q)}」` : ""}`;
    return {
      controls: sel("year", "年份：", [["", "全部"], ...newsYears.map(y => [y, y])], st.year) + sel("month", "月份：", [["", "全部"], ...Array.from({ length: 12 }, (_, i) => [i + 1, i + 1 + " 月"])], st.month) + `<label>關鍵字：<input data-k="q" value="${esc(st.q)}" placeholder="例如：USR、招生" style="width:150px"></label>`,
      insights: [
        { tone: "", label: `${ly} 年累計報導`, tag: `1–${lm} 月`, val: `${fmt(ytd(ly))} 則`, desc: `去年同期 ${fmt(ytd(ly - 1))} 則，${delta((ytd(ly) - ytd(ly - 1)) / Math.max(1, ytd(ly - 1)) * 100, "%")}` },
        { tone: "green", label: "全年報導最多年份", tag: "歷年", val: (() => { const b = newsYears.map(y => [y, sum(rows.filter(r => r.year === y), r => r.n)]).sort((a, b) => b[1] - a[1])[0]; return `${b[0]} 年`; })(), desc: newsYears.map(y => `${y}：${fmt(sum(rows.filter(r => r.year === y), r => r.n))}`).join("、") },
        { tone: "orange", label: "單月報導高峰", tag: "熱度", val: peak ? `${peak[2]} 則` : "—", desc: peak ? `${peak[0]} 年 ${peak[1]} 月` : "" },
        { tone: "red", label: `${ly} 年最高曝光新聞`, tag: topNews ? `${topNews.n} 則報導` : "", val: topNews ? `${topNews.month}/${topNews.day}` : "—", desc: topNews ? esc(topNews.title) : "" }
      ],
      steps: [["點熱度表的格子，篩選該年該月新聞", "#cardHeat"], ["用上方關鍵字搜尋特定主題（例：招生、USR）", ".filters"], ["在新聞列表看各則報導的曝光量", "#cardList"]],
      body: [
        card("s8", "新聞曝光度統計", "媒體報導則數・點選格子篩選；再點一次取消", `<div class="table-wrap"><table class="data heat"><thead><tr><th>年份</th>${Array.from({ length: 12 }, (_, i) => `<th>${i + 1}</th>`).join("")}<th>總計</th></tr></thead><tbody>${newsYears.map(y => `<tr><td><b>${y}</b></td>${Array.from({ length: 12 }, (_, i) => { const v = cell(y, i + 1), a = v / mx; return `<td data-y="${y}" data-m="${i + 1}" class="${+st.year === y && +st.month === i + 1 ? "sel" : ""}" style="background:${v ? `color-mix(in srgb, var(--teal) ${Math.round(10 + a * 85)}%, transparent)` : "transparent"};color:${a > .5 ? "#fff" : "inherit"}">${v || ""}</td>`; }).join("")}<td><b>${fmt(sum(rows.filter(r => r.year === y), r => r.n))}</b></td></tr>`).join("")}</tbody></table></div>`, "cardHeat"),
        card("s4", "歷年報導則數", `${ly} 年為 1–${lm} 月累計`, canvas("cYear", "short")),
        card("s12", `新聞摘要（${fmt(list.length)} 則新聞・${fmt(sum(list, r => r.n))} 則報導）`, scope,
          `<div class="table-wrap"><table class="data"><thead><tr><th>報導日</th><th class="l">新聞摘要</th><th>媒體報導則數</th></tr></thead><tbody>${list.map(r => `<tr><td>${r.year}/${r.month}/${r.day}</td><td class="wrap">${esc(r.title)}</td><td class="bar-cell"><i style="width:${Math.min(85, r.n / 30 * 85)}%"></i><span>${r.n}</span></td></tr>`).join("")}</tbody></table></div>`, "cardList")
      ].join(""),
      after() {
        chart("cYear", { type: "bar", data: { labels: newsYears, datasets: [{ label: "報導則數", backgroundColor: newsYears.map(y => y === ly ? cv("--teal-2") : cv("--s1")), borderRadius: 5, data: newsYears.map(y => sum(rows.filter(r => r.year === y), r => r.n)) }] }, options: { plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => fmt(v) } } } });
        document.querySelectorAll("table.heat td[data-y]").forEach(td => td.onclick = () => {
          const same = +st.year === +td.dataset.y && +st.month === +td.dataset.m;
          st.year = same ? "" : +td.dataset.y; st.month = same ? "" : +td.dataset.m; render(true);
        });
      }
    };
  }

  /* =======================================================================
   * M8 原住民學生休退學率（愈低愈好）
   * ===================================================================== */
  function mIndig() {
    const years = indRows.map(r => r.y);
    const st = M.indig = Object.assign({ year: last(years) }, M.indig);
    const tg = target("indig");
    const cur = indRows.find(r => r.y === st.year), prev = indRows.find(r => r.y === st.year - 1), first = indRows[0];
    const s0 = status(cur.pct, tg, { lowerBetter: true });
    const okYears = indRows.filter(r => r.pct <= tg).length;
    const showTgLine = tg <= Math.max(...indRows.map(r => r.pct)) * 2; // 目標遠高於實際值時不畫虛線，避免壓扁趨勢
    return {
      controls: numIn("target", "目標值 %（≤）：", tg) + sel("year", "學年：", years.slice().reverse(), st.year),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: "原住民學生休退學率", tag: s0.text, val: p1(cur.pct), desc: `休學 ${cur.leave}、退學 ${cur.drop} ÷ 學生 ${cur.students} 人；較前一年 ${prev ? delta(cur.pct - prev.pct, "%", true) : "—"}` },
        { tone: "", label: "原住民學生人數", tag: `${first.y}→${st.year}`, val: `${first.students} → ${cur.students}`, desc: `${(cur.students / first.students).toFixed(1)} 倍；占日間學士班 ${p2(cur.students / cur.allStudents * 100)}` },
        { tone: "orange", label: "歷年達標學年數", tag: `目標 ≤ ${tg}%`, val: `${okYears} / ${indRows.length}`, desc: `未達標：${indRows.filter(r => r.pct > tg).map(r => r.y).join("、") || "無"}` },
        { tone: "green", label: "休學 vs 退學", tag: `${st.year} 學年`, val: `${cur.leave} : ${cur.drop}`, desc: `近 3 學年合計休學 ${sum(indRows.slice(-3), r => r.leave)}、退學 ${sum(indRows.slice(-3), r => r.drop)}` }
      ],
      steps: [["輸入目標值（休退學率愈低愈好）", ".filters"], ["看趨勢圖的綠點／紅點，判斷哪些學年未達標", "#cardRate"], ["比對學生數成長與休退學人數", "#cardBar"]],
      body: [
        card("s4", `${st.year} 學年原住民學生休退學率`, "(休學數 + 退學數) ÷ 原住民學生數", `${donut(cur.pct, s0.text, `休 ${cur.leave}・退 ${cur.drop}`, s0.cls, false, 25)}<p style="text-align:center;margin:0">較前一年 ${prev ? delta(cur.pct - prev.pct, "%", true) : "—"}</p>`),
        card("s8", "原住民學生休退學率趨勢", `${showTgLine ? `虛線為目標值 ${tg}%` : `目標值 ≤ ${tg}%（遠高於歷年數值，未畫目標線）`}・綠點達標、紅點未達標`, canvas("cRate"), "cardRate"),
        card("s8", "學生數與休退學人數", "", canvas("cBar"), "cardBar"),
        card("s4", "原住民學生占日間學士班比例", "", canvas("cShare", "short"))
      ].join(""),
      after() {
        chart("cRate", { type: "line", data: { labels: years, datasets: [
          { label: "休退學率 %", data: indRows.map(r => +r.pct.toFixed(1)), borderColor: cv("--s1"), pointRadius: 6, pointBackgroundColor: indRows.map(r => r.pct <= tg ? cv("--good") : cv("--bad")) },
          ...(showTgLine ? [{ label: "目標值", data: years.map(() => tg), borderColor: cv("--s9"), borderDash: [6, 4], pointRadius: 0 }] : [])] }, options: { plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v + "%" } }, scales: { y: { ticks: { callback: v => v + "%" } } } } });
        chart("cBar", { type: "bar", data: { labels: years, datasets: [
          { label: "學生數", backgroundColor: cv("--s1"), data: indRows.map(r => r.students) },
          { label: "休學數", backgroundColor: cv("--s7"), data: indRows.map(r => r.leave) },
          { label: "退學數", backgroundColor: cv("--i-red"), data: indRows.map(r => r.drop) }] }, options: { plugins: { valueLabels: { enabled: true, only: [0] } } } });
        chart("cShare", { type: "line", data: { labels: years, datasets: [{ label: "占比 %", data: indRows.map(r => +(r.students / r.allStudents * 100).toFixed(2)), borderColor: cv("--s3"), backgroundColor: cv("--s3") }] }, options: { plugins: { legend: { display: false } }, scales: { y: { ticks: { callback: v => v + "%" } } } } });
      }
    };
  }

  /* =======================================================================
   * 模組清單、總覽、預警
   * ===================================================================== */
  /* =======================================================================
   * M9 學餐滿意度（5 分量表；問卷題目每年可能微調，已在 build_data.py 統一名稱）
   * ===================================================================== */
  const FOOD = T.food || [];
  const foodYears = uniq(FOOD.map(r => r.y)).sort(asc);
  const OVERALL = "整體好感度";
  const foodOverall = y => { const rs = FOOD.filter(r => r.y === y && r.q === OVERALL && r.mean != null); return rs.length ? sum(rs, r => r.mean) / rs.length : null; };

  function mFood() {
    const st = M.food = Object.assign({ year: last(foodYears) }, M.food);
    const tg = target("food");
    const fy = FOOD.filter(r => r.y === st.year);
    const rests = uniq(fy.map(r => r.rest));
    const ov = r => (fy.find(x => x.rest === r && x.q === OVERALL) || {}).mean;
    const restSorted = rests.slice().sort((a, b) => (ov(b) ?? 0) - (ov(a) ?? 0));
    const dims = uniq(fy.filter(r => r.q !== OVERALL).map(r => r.q));
    const dimAvg = d => { const rs = fy.filter(r => r.q === d && r.mean != null); return rs.length ? sum(rs, r => r.mean) / rs.length : null; };
    const dimRank = dims.map(d => [d, dimAvg(d)]).sort((a, b) => a[1] - b[1]);
    const avg = foodOverall(st.year), prevY = foodYears[foodYears.indexOf(st.year) - 1], prevAvg = prevY ? foodOverall(prevY) : null;
    const s0 = status(avg, tg);
    const hasDist = fy.some(r => r.n > 0);
    const rec = (T.foodRec || []).filter(r => r.y === st.year).sort((a, b) => b.n - a.n);
    const pri = (T.foodPriority || []).filter(r => r.y === st.year).sort((a, b) => b.votes - a.votes);
    const maps = (T.foodMap || []).filter(r => r.orig !== r.std);
    const allRests = uniq(FOOD.filter(r => r.q === OVERALL).map(r => r.rest));
    const allDims = uniq(FOOD.filter(r => r.q !== OVERALL).map(r => r.q));
    const cell = v => {
      if (v == null) return `<td style="color:var(--muted)">—</td>`;
      const gap = Math.min(1, Math.abs(v - tg) / 0.6), pctc = Math.round(12 + gap * 55);
      return `<td style="background:color-mix(in srgb, var(${v >= tg ? "--good" : "--bad"}) ${pctc}%, transparent)">${v.toFixed(2)}</td>`;
    };
    const best = restSorted[0], worst = last(restSorted);
    return {
      controls: numIn("target", "目標平均分（5 分滿分）：", tg) + sel("year", "學年：", foodYears.slice().reverse(), st.year),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: "全校學餐整體好感度", tag: `${s0.text}・目標 ${tg}`, val: avg != null ? avg.toFixed(2) : "—", desc: `${rests.length} 間餐廳「整體好感度」平均；較前一年 ${prevAvg != null ? delta(avg - prevAvg, " 分", false, 2) : "—"}` },
        { tone: "", label: "整體好感度最高", tag: `${st.year} 學年`, val: best ? ov(best).toFixed(2) : "—", desc: best ? `${best}；其次 ${restSorted.slice(1, 3).map(r => `${r} ${ov(r).toFixed(2)}`).join("、")}` : "" },
        { tone: "orange", label: "最需改善面向", tag: "各餐廳平均", val: dimRank[0] ? dimRank[0][1].toFixed(2) : "—", desc: dimRank[0] ? `${dimRank[0][0]}；最低分餐廳：${worst} ${ov(worst).toFixed(2)}` : "" },
        pri.length
          ? { tone: "red", label: "學生最重視的餐廳服務", tag: `${pri[0].votes} 票`, val: p1(pri[0].ratio * 100), desc: `${pri[0].item}；其次 ${pri.slice(1, 3).map(p => `${p.item} ${p1(p.ratio * 100)}`).join("、")}` }
          : { tone: "red", label: "推薦人次最多", tag: `${st.year} 學年`, val: rec[0] ? `${rec[0].n} 次` : "—", desc: rec[0] ? `${rec[0].loc ? rec[0].loc + "－" : ""}${rec[0].name}` : "本學年未調查推薦" }
      ],
      steps: [["選學年並設定目標平均分", ".filters"], ["在熱度表找出各餐廳低於目標的面向（紅色）", "#cardHeat"], ["看歷年趨勢，追蹤改善成效", "#cardTrendF"]],
      body: [
        card("s5", `${st.year} 學年各餐廳整體好感度`, `5 分量表・虛線為目標 ${tg} 分`, canvas("cOv", "tall")),
        card("s7", "各餐廳 × 服務面向", `${st.year} 學年平均分數・綠色達標、紅色未達標（顏色愈深差距愈大）`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>餐廳</th><th>${OVERALL}</th>${dims.map(d => `<th>${d}</th>`).join("")}</tr></thead><tbody>${restSorted.map(r =>
            `<tr><td>${esc(r)}</td>${cell(ov(r))}${dims.map(d => cell((fy.find(x => x.rest === r && x.q === d) || {}).mean)).join("")}</tr>`).join("")}<tr><td><b>各餐廳平均</b></td>${cell(avg)}${dims.map(d => cell(dimAvg(d))).join("")}</tr></tbody></table></div>`, "cardHeat"),
        card("s7", "歷年整體好感度", "粗線為全校（各餐廳平均）", canvas("cTrendF", "tall"), "cardTrendF"),
        card("s5", "各服務面向雷達圖",
          `<label style="display:inline-flex;gap:6px;align-items:center">對象：<select id="foodRadarRest"><option value="">全校（各餐廳平均）</option>${restSorted.map(r => `<option value="${esc(r)}"${st.radar === r ? " selected" : ""}>${esc(r)}</option>`).join("")}</select></label>　實心＝${st.year} 學年、虛線＝${prevY ? prevY + " 學年" : "前一年（無）"}、灰色圈＝目標 ${tg} 分`,
          canvas("cDims", "tall"), "cardRadar"),
        hasDist
          ? card("s6", "整體好感度分數分布", `${st.year} 學年・填答人數比例（4、5 分為滿意）`, canvas("cDist", "tall"))
          : card("s6", "整體好感度分數分布", `${st.year} 學年`, `<p class="sub">本學年資料僅提供平均分數，沒有各分數的人數，無法計算分布與滿意比例（111、112 學年有）。</p>`),
        pri.length
          ? card("s6", pri[0].question || "學生最重視的餐廳服務", `${st.year} 學年・共 ${fmt(sum(pri, p => p.votes))} 票`, hbars(pri.map(p => ({ name: p.item, v: p.votes, label: `${p.votes} 票（${p1(p.ratio * 100)}）` })), "c2"))
          : card("s6", "最願意推薦的餐廳（可複選）", rec.length ? `${st.year} 學年・前 12 名` : `${st.year} 學年`, rec.length ? hbars(rec.slice(0, 12).map(r => ({ name: `${r.loc ? r.loc + "－" : ""}${r.name}`, v: r.n, label: r.n + " 次" })), "c1") : `<p class="sub">本學年問卷未調查推薦餐廳。</p>`),
        card("s12", "問卷題目與餐廳名稱對照", "問卷每年微調，以下寫法已統一為同一名稱以便跨年比較（設定在 tools/build_data.py 的 FOOD_Q_ALIAS、FOOD_R_ALIAS）",
          maps.length ? `<div class="table-wrap" style="max-height:260px"><table class="data"><thead><tr><th>類別</th><th class="l">原始寫法</th><th class="l">統一名稱</th><th class="l">出現學年</th></tr></thead><tbody>${
            [...new Map(maps.map(m => [m.kind + "|" + m.orig, m])).values()].map(m => `<tr><td>${m.kind}</td><td class="l">${esc(m.orig)}</td><td class="l">${esc(m.std)}</td><td class="l">${maps.filter(x => x.kind === m.kind && x.orig === m.orig).map(x => x.y).join("、")}</td></tr>`).join("")
          }</tbody></table></div>` : `<p class="sub">各年寫法一致，無需對照。</p>`)
      ].join(""),
      after() {
        const ser = SER().concat(SER());
        chart("cOv", { type: "bar", data: { labels: restSorted, datasets: [
          { label: OVERALL, data: restSorted.map(r => ov(r) != null ? +ov(r).toFixed(2) : null), backgroundColor: restSorted.map(r => (ov(r) ?? 0) >= tg ? cv("--good") : cv("--bad")), borderRadius: 4 },
          { type: "line", label: "目標", data: restSorted.map(() => tg), borderColor: cv("--s9"), borderDash: [6, 4], pointRadius: 0 }] },
          options: { indexAxis: "y", plugins: { legend: { display: false }, valueLabels: { enabled: true, only: [0], fmt: v => v.toFixed(2) } }, scales: { x: { min: 3, max: 5 } } } });
        chart("cTrendF", { type: "line", data: { labels: foodYears, datasets: [
          { label: "全校（各餐廳平均）", data: foodYears.map(y => { const v = foodOverall(y); return v != null ? +v.toFixed(2) : null; }), borderColor: cv("--text"), backgroundColor: cv("--text"), borderWidth: 4, pointRadius: 5 },
          ...allRests.map((r, i) => ({ label: r, data: foodYears.map(y => { const x = FOOD.find(z => z.y === y && z.rest === r && z.q === OVERALL); return x && x.mean != null ? +x.mean.toFixed(2) : null; }), borderColor: ser[i], backgroundColor: ser[i], borderWidth: 1.5, pointRadius: 3, spanGaps: false }))] },
          options: { scales: { y: { suggestedMin: 3.4, suggestedMax: 4.6 } } } });
        // 雷達圖：軸＝本學年問卷的服務面向；對象＝全校平均或單一餐廳
        const who = st.radar && rests.includes(st.radar) ? st.radar : "";
        const valOf = (y, d) => {
          const rs = FOOD.filter(r => r.y === y && r.q === d && r.mean != null && (!who || r.rest === who));
          return rs.length ? +(sum(rs, r => r.mean) / rs.length).toFixed(2) : null;
        };
        const cur = dims.map(d => valOf(st.year, d)), prv = prevY ? dims.map(d => valOf(prevY, d)) : [];
        const vals = cur.concat(prv, [tg]).filter(v => v != null);
        const rMin = Math.max(1, Math.floor((Math.min(...vals) - 0.2) * 10) / 10), rMax = Math.min(5, Math.ceil((Math.max(...vals) + 0.1) * 10) / 10);
        const teal = cv("--teal");
        chart("cDims", { type: "radar", data: { labels: dims, datasets: [
          { label: `${st.year} 學年`, data: cur, borderColor: teal, backgroundColor: `color-mix(in srgb, ${teal} 22%, transparent)`, borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: cur.map(v => v != null && v < tg ? cv("--bad") : teal) },
          ...(prevY ? [{ label: `${prevY} 學年`, data: prv, borderColor: cv("--s3"), backgroundColor: "transparent", borderDash: [5, 4], borderWidth: 1.5, pointRadius: 2 }] : []),
          { label: `目標 ${tg}`, data: dims.map(() => tg), borderColor: cv("--s9"), backgroundColor: "transparent", borderDash: [2, 3], borderWidth: 1.5, pointRadius: 0 }] },
          options: { interaction: { mode: "nearest", intersect: false }, plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v.toFixed(2) } },
            scales: { r: { min: rMin, max: rMax, ticks: { stepSize: 0.2, backdropColor: "transparent" }, pointLabels: { font: { size: 13, weight: "600" }, color: cv("--text") }, grid: { color: cv("--border") }, angleLines: { color: cv("--border") } } } } });
        const rs = document.getElementById("foodRadarRest");
        if (rs) rs.onchange = () => { M.food.radar = rs.value; render(true); };
        if (hasDist) {
          const rows = restSorted.map(r => fy.find(x => x.rest === r && x.q === OVERALL)).filter(x => x && x.n > 0);
          const cols = [cv("--bad"), cv("--ch2"), cv("--s9"), cv("--s2"), cv("--good")];
          chart("cDist", { type: "bar", data: { labels: rows.map(x => `${x.rest}（滿意 ${p1((x.c4 + x.c5) / x.n * 100)}）`), datasets: [1, 2, 3, 4, 5].map(k => ({ label: `${k} 分`, backgroundColor: cols[k - 1], data: rows.map(x => +(x["c" + k] / x.n * 100).toFixed(1)) })) },
            options: { indexAxis: "y", scales: { x: { stacked: true, max: 100, ticks: { callback: v => v + "%" } }, y: { stacked: true } } } });
        }
      }
    };
  }

  /* =======================================================================
   * M10 校園環境滿意度（5 分量表；各年題目不同，已在 build_data.py 歸到固定「面向」）
   * ===================================================================== */
  const ENV = T.env || [];
  const envYears = uniq(ENV.map(r => r.y)).sort(asc);
  const ENV_DIM_ORDER = ["自然環境", "國際化與校風", "學校餐廳", "校園交通", "宿舍硬體", "宿舍清潔", "宿舍管理", "社團", "行政服務", "系所服務", "圖書館", "健身房", "廁所", "飲水機", "垃圾處理", "電腦設備", "無線網路"];
  const envPool = rows => { const c = [1, 2, 3, 4, 5].map(k => sum(rows, r => r["c" + k])); const n = sum(c); return { n, c, mean: n ? sum(c.map((v, i) => v * (i + 1))) / n : null, sat: n ? (c[3] + c[4]) / n * 100 : null }; };
  const envRows = (y, res, college) => ENV.filter(r => r.y === y && (!res || r.res === res) && (college === undefined ? inC(r) : (!college || r.college === college)));
  const envDims = rows => ENV_DIM_ORDER.filter(d => rows.some(r => r.dim === d)).concat(uniq(rows.map(r => r.dim)).filter(d => !ENV_DIM_ORDER.includes(d)));
  const envDimStat = (rows, d) => envPool(rows.filter(r => r.dim === d));
  // 整體分數＝各面向平均分的平均（每個面向權重相同，不受題數多寡影響）
  const envOverall = rows => { const ms = envDims(rows).map(d => envDimStat(rows, d).mean).filter(v => v != null); return ms.length ? sum(ms) / ms.length : null; };
  const envResp = (y, res, college) => sum((T.envResp || []).filter(r => r.y === y && (!res || r.res === res) && (college === undefined ? inC(r) : (!college || r.college === college))), r => r.n);

  function mEnv() {
    const st = M.env = Object.assign({ year: last(envYears), res: "", sec: "" }, M.env);
    if (!envYears.includes(st.year)) st.year = last(envYears);
    const resOpts = uniq((T.envResp || []).filter(r => r.y === st.year).map(r => r.res));
    if (st.res && !resOpts.includes(st.res)) st.res = "";
    const tg = target("env");
    const rows = envRows(st.year, st.res);
    const prevY = envYears[envYears.indexOf(st.year) - 1];
    const prow = prevY ? envRows(prevY, st.res) : [];
    const dims = envDims(rows);
    const stat = d => envDimStat(rows, d), pstat = d => envDimStat(prow, d);
    const ranked = dims.map(d => [d, stat(d)]).filter(x => x[1].mean != null).sort((a, b) => b[1].mean - a[1].mean);
    const ov = envOverall(rows), pov = prevY ? envOverall(prow.filter(r => dims.includes(r.dim))) : null;
    const s0 = status(ov, tg);
    const all = envPool(rows), n = envResp(st.year, st.res);
    const below = ranked.filter(x => x[1].mean < tg);
    const resName = st.res || "全部填答者";
    const has113Note = prevY && st.res !== "住宿生" && !(T.envResp || []).some(r => r.y === prevY && r.res === "非住宿生");
    // 學院 × 面向
    const cols = uniq((T.envResp || []).filter(r => r.y === st.year).map(r => r.college)).sort();
    const cRow = c => envRows(st.year, st.res, c);
    const cell = (v, nn) => {
      if (v == null) return `<td style="color:var(--muted)">—</td>`;
      const gap = Math.min(1, Math.abs(v - tg) / 0.8), pc = Math.round(12 + gap * 55);
      return `<td title="${nn} 人次" style="background:color-mix(in srgb, var(${v >= tg ? "--good" : "--bad"}) ${pc}%, transparent)${nn < 10 ? ";opacity:.55" : ""}">${v.toFixed(2)}</td>`;
    };
    const items = (T.envItem || []).filter(r => r.y === st.year && r.n > 0);
    const secs = uniq(items.map(r => r.section));
    const shownItems = items.filter(r => !st.sec || r.section === st.sec).sort((a, b) => (a.kind === b.kind ? a.mean - b.mean : a.kind === "滿意度" ? -1 : 1));
    const fav = (T.envFav || []).filter(r => r.y === st.year).sort((a, b) => b.n - a.n);
    const favMain = fav.filter(r => r.n >= 3), favOther = sum(fav.filter(r => r.n < 3), r => r.n);
    return {
      controls: numIn("target", "目標平均分（5 分滿分）：", tg) + sel("year", "學年：", envYears.slice().reverse(), st.year) +
        sel("res", "填答對象：", [["", "全部"], ...resOpts.map(r => [r, r])], st.res),
      insights: [
        { tone: s0.cls === "bad" ? "red" : "green", label: `${scopeName()}校園環境整體滿意度`, tag: `${s0.text}・目標 ${tg}`, val: ov != null ? ov.toFixed(2) : "—",
          desc: `${dims.length} 個面向平均；較 ${prevY ? prevY + " 學年" : "前次"} ${pov != null ? delta(ov - pov, " 分", false, 2) : "—"}${has113Note ? "（113 僅調查住宿生）" : ""}` },
        { tone: "", label: "滿意比例（4、5 分）", tag: `${fmt(n)} 人填答`, val: p1(all.sat), desc: `${resName}・所有面向合計 ${fmt(all.n)} 人次回答` },
        { tone: "green", label: "最滿意面向", tag: `${st.year} 學年`, val: ranked[0] ? ranked[0][1].mean.toFixed(2) : "—", desc: ranked[0] ? `${ranked[0][0]}；其次 ${ranked.slice(1, 3).map(x => `${x[0]} ${x[1].mean.toFixed(2)}`).join("、")}` : "" },
        { tone: "orange", label: "最需改善面向", tag: `${below.length} / ${ranked.length} 面向未達標`, val: ranked.length ? last(ranked)[1].mean.toFixed(2) : "—", desc: ranked.length ? `${last(ranked)[0]}；其次 ${ranked.slice(-3, -1).reverse().map(x => `${x[0]} ${x[1].mean.toFixed(2)}`).join("、")}` : "" }
      ],
      steps: [["在雷達圖找出低於目標（紅點）的面向", "#cardRadarE"], ["用學院 × 面向熱度表找出需優先改善的學院", "#cardHeatE"], ["看問卷細題了解具體問題", "#cardItems"]],
      body: [
        card("s6", `${st.year} 學年各面向平均分`, `${scopeName()}・${resName}・綠色達標、紅色未達標；灰色為 ${prevY ? prevY + " 學年" : "前次"}`, canvas("cEnvBar", "tall"), "cardBarE"),
        card("s6", "各面向雷達圖", `實心＝${st.year} 學年、虛線＝${prevY ? prevY + " 學年" : "前次（無）"}、灰色圈＝目標 ${tg} 分${has113Note ? "｜113 學年僅住宿生填答，且為多題細項合併，比較時請留意" : ""}`, canvas("cEnvRadar", "tall"), "cardRadarE"),
        card("s12", "學院 × 面向平均分", `${st.year} 學年・${resName}・顏色愈深差距愈大；淡色＝該格回答少於 10 人次，僅供參考`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>學院</th><th>填答人數</th><th>整體</th>${dims.map(d => `<th>${d}</th>`).join("")}</tr></thead><tbody>${
            cols.map(c => { const rr = cRow(c); const nn = envResp(st.year, st.res, c); if (!nn) return "";
              return `<tr${G.college === c ? ' style="outline:2px solid var(--teal)"' : ""}><td>${esc(c)}</td><td>${nn}</td>${cell(envOverall(rr), sum(rr, r => r.n))}${dims.map(d => { const s = envDimStat(rr, d); return cell(s.mean, s.n); }).join("")}</tr>`; }).join("")
          }<tr><td><b>全校</b></td><td>${envResp(st.year, st.res, "")}</td>${(() => { const rr = envRows(st.year, st.res, ""); return cell(envOverall(rr), sum(rr, r => r.n)) + dims.map(d => { const s = envDimStat(rr, d); return cell(s.mean, s.n); }).join(""); })()}</tr></tbody></table></div>`, "cardHeatE"),
        card("s7", "各面向分數分布", `${st.year} 學年・${scopeName()}・${resName}・回答人次比例`, canvas("cEnvDist", "tall")),
        card("s5", fav[0] ? fav[0].q.replace(/^您/, "").replace(/[？?]$/, "") : "最滿意項目", fav.length ? `${st.year} 學年・共 ${fmt(sum(fav, r => r.n))} 票（全校）` : `${st.year} 學年`,
          fav.length ? hbars(favMain.map(r => ({ name: r.item, v: r.n, label: `${r.n} 票（${p1(r.n / sum(fav, x => x.n) * 100)}）` })).concat(favOther ? [{ name: "其他（各 1–2 票）", v: favOther, label: `${favOther} 票`, cls: "c1" }] : []), "c2") : `<p class="sub">本學年未調查。</p>`),
        card("s12", "問卷細題", `${st.year} 學年・全校・依平均分由低到高；「意見」題（如「需要增加冰水嗎」）不是滿意度，不列入面向
          <label style="display:inline-flex;gap:6px;align-items:center;margin-left:8px">分類：<select id="envSec"><option value="">全部（${items.length} 題）</option>${secs.map(s => `<option value="${esc(s)}"${st.sec === s ? " selected" : ""}>${esc(s)}</option>`).join("")}</select></label>`,
          `<div class="table-wrap" style="max-height:420px"><table class="data"><thead><tr><th>分類</th><th class="l">題目</th><th>類型</th><th>歸入面向</th><th>平均</th><th>滿意比例</th><th>回答人次</th></tr></thead><tbody>${
            shownItems.map(r => `<tr><td>${esc(r.section)}</td><td class="l">${esc(r.item)}</td><td>${r.kind}</td><td>${esc(r.dim || "—")}</td>${r.kind === "滿意度" ? cell(r.mean, r.n) : `<td>${r.mean.toFixed(2)}</td>`}<td>${p1((r.c4 + r.c5) / r.n * 100)}</td><td>${r.n}</td></tr>`).join("")
          }</tbody></table></div>`, "cardItems")
      ].join(""),
      after() {
        const teal = cv("--teal");
        const order = ranked.map(x => x[0]);
        chart("cEnvBar", { type: "bar", data: { labels: order, datasets: [
          { label: `${st.year} 學年`, data: order.map(d => +stat(d).mean.toFixed(2)), backgroundColor: order.map(d => stat(d).mean >= tg ? cv("--good") : cv("--bad")), borderRadius: 4 },
          ...(prevY ? [{ label: `${prevY} 學年`, data: order.map(d => { const v = pstat(d).mean; return v != null ? +v.toFixed(2) : null; }), backgroundColor: `color-mix(in srgb, ${cv("--muted")} 35%, transparent)`, borderRadius: 4 }] : []),
          { type: "line", label: `目標 ${tg}`, data: order.map(() => tg), borderColor: cv("--s9"), borderDash: [6, 4], pointRadius: 0 }] },
          options: { indexAxis: "y", plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v.toFixed(2) } }, scales: { x: { min: 2, max: 5 } } } });
        const cur = dims.map(d => { const v = stat(d).mean; return v != null ? +v.toFixed(2) : null; });
        const prv = prevY ? dims.map(d => { const v = pstat(d).mean; return v != null ? +v.toFixed(2) : null; }) : [];
        const vals = cur.concat(prv, [tg]).filter(v => v != null);
        const rMin = Math.max(1, Math.floor((Math.min(...vals) - 0.2) * 10) / 10), rMax = Math.min(5, Math.ceil((Math.max(...vals) + 0.1) * 10) / 10);
        chart("cEnvRadar", { type: "radar", data: { labels: dims, datasets: [
          { label: `${st.year} 學年`, data: cur, borderColor: teal, backgroundColor: `color-mix(in srgb, ${teal} 22%, transparent)`, borderWidth: 2.5, pointRadius: 4, pointBackgroundColor: cur.map(v => v != null && v < tg ? cv("--bad") : teal) },
          ...(prevY ? [{ label: `${prevY} 學年`, data: prv, borderColor: cv("--s3"), backgroundColor: "transparent", borderDash: [5, 4], borderWidth: 1.5, pointRadius: 2 }] : []),
          { label: `目標 ${tg}`, data: dims.map(() => tg), borderColor: cv("--s9"), backgroundColor: "transparent", borderDash: [2, 3], borderWidth: 1.5, pointRadius: 0 }] },
          options: { interaction: { mode: "nearest", intersect: false }, plugins: { valueLabels: { enabled: true, only: [0], fmt: v => v.toFixed(2) } },
            scales: { r: { min: rMin, max: rMax, ticks: { stepSize: 0.2, backdropColor: "transparent" }, pointLabels: { font: { size: 12, weight: "600" }, color: cv("--text") }, grid: { color: cv("--border") }, angleLines: { color: cv("--border") } } } } });
        const dc = [cv("--bad"), cv("--ch2"), cv("--s9"), cv("--s2"), cv("--good")];
        const ds = order.map(d => stat(d));
        chart("cEnvDist", { type: "bar", data: { labels: order.map((d, i) => `${d}（滿意 ${p1(ds[i].sat)}）`), datasets: [1, 2, 3, 4, 5].map(k => ({ label: ["非常不滿意", "不滿意", "普通", "滿意", "非常滿意"][k - 1], backgroundColor: dc[k - 1], data: ds.map(s => +(s.c[k - 1] / s.n * 100).toFixed(1)) })) },
          options: { indexAxis: "y", scales: { x: { stacked: true, max: 100, ticks: { callback: v => v + "%" } }, y: { stacked: true } } } });
        const es = document.getElementById("envSec");
        if (es) es.onchange = () => { M.env.sec = es.value; render(true); };
      }
    };
  }

  /* =======================================================================
   * M11 因經濟困難休學（110 學年起；上下學期都算，學年內不重複人數）
   * 分母＝在學人數：該學年 THUIR_REGISTER 中 A_REG≠退學 的不重複學號（與 Tableau 相同；未重跑 --sql 前暫用第 1 學期在學人數）
   * ===================================================================== */
  const ECON = T.econYear || [];
  const econYears = uniq(ECON.map(r => r.y)).sort(asc);
  const nowTerm = (() => { const d = new Date(String(D.meta.built || "").slice(0, 10) || Date.now()); const m = d.getMonth() + 1, ad = d.getFullYear() - 1911;
    return m >= 8 ? { y: ad, t: 1 } : { y: ad - 1, t: m >= 2 ? 2 : 1 }; })();  // 依儀表板更新日期判斷目前學期
  const econPartial = y => y === nowTerm.y && nowTerm.t === 1;               // 本學年下學期尚未發生
  const econN = (y, c = G.college) => { const r = ECON.find(x => x.y === y && x.college === (c || "") && x.dept === ""); return r ? r.n : 0; };
  // 分母＝在學人數：該學年 THUIR_REGISTER 中 A_REG≠退學 的不重複學號（與 Tableau 相同）；ECON_DEN_TYPE＝"*" 全部學制，或指定學制名稱
  const ECON_DEN_TYPE = "日間學士班";  // 與分子（日間學士班休學人數）同一範圍
  const EDEN = (T.econDen || []).filter(r => r.type === ECON_DEN_TYPE);
  const econDenOf = (y, c, d) => { const r = EDEN.find(x => x.y === y && x.college === (c || "") && x.dept === (d || "")); return r ? r.n : null; };
  const econDen = (y, c = G.college) => {
    if (EDEN.length) return econDenOf(y, c, "");
    const r = c ? T.stabCollege.find(x => x.y === y && x.college === c) : (T.stabSchoolCalc || []).find(x => x.y === y); return r ? r.enrolled : null; };
  const econRate = (y, c) => { const d = econDen(y, c); return d ? econN(y, c) / d * 100 : null; };
  const leaveAll = (y, c = G.college) => { const r = (T.leaveReasons || []).find(x => x.y === y && x.college === (c || "") && x.reason === ""); return r ? r.n : 0; };
  const yl = y => econPartial(y) ? `${y}*` : String(y);
  // 目標：休學率比前一學年下降（進行中學年不判定）
  const econStatus = (y, c) => {
    const py = econYears[econYears.indexOf(y) - 1], r = econRate(y, c), pr = py != null ? econRate(py, c) : null;
    if (econPartial(y)) return { cls: "plain", text: "進行中", r, pr, py };
    if (r == null || pr == null) return { cls: "plain", text: "—", r, pr, py };
    return { cls: r < pr ? "good" : "bad", text: r < pr ? "達標（下降）" : "未達標（未下降）", r, pr, py };
  };
  const econLastDone = () => last(econYears.filter(v => !econPartial(v))) || last(econYears);

  function mEcon() {
    const st = M.econ = Object.assign({ year: econLastDone() }, M.econ);
    const y = st.year, py = econYears[econYears.indexOf(y) - 1];
    const n = econN(y), rate = econRate(y), all = leaveAll(y);
    const reasons = (T.leaveReasons || []).filter(r => r.y === y && r.college === (G.college || "") && r.reason !== "").sort((a, b) => b.n - a.n);
    const rank = reasons.findIndex(r => /經濟/.test(r.reason)) + 1;
    const EL = (T.econLeave || []).filter(inC);
    const ely = EL.filter(r => r.y === y);
    const backY = sum(EL.filter(r => r.back === "Y"), r => r.n), backAll = sum(EL, r => r.n);
    const key = (yy, tt) => yy * 10 + tt, nowK = key(nowTerm.y, nowTerm.t);
    const due = EL.filter(r => r.back !== "Y" && r.backY > 0 && key(r.backY, r.backT) >= nowK);
    const dueKeys = uniq(due.map(r => key(r.backY, r.backT))).sort(asc);
    const nextK = dueKeys.find(k => k > nowK);
    const dueNext = sum(due.filter(r => key(r.backY, r.backT) === nextK), r => r.n);
    const kName = k => `${Math.floor(k / 10)} 學年第 ${k % 10} 學期`;
    const groups = G.college ? uniq(T.stabDept.filter(r => r.college === G.college && econYears.includes(r.y)).map(r => r.dept)).sort()
                             : COLLEGES;
    const gN = (yy, g) => { const r = ECON.find(x => x.y === yy && (G.college ? (x.college === G.college && x.dept === g) : (x.college === g && x.dept === ""))); return r ? r.n : 0; };
    const gDen = (yy, g) => { if (EDEN.length) return G.college ? econDenOf(yy, G.college, g) : econDenOf(yy, g, "");
      const r = G.college ? T.stabDept.find(x => x.y === yy && x.dept === g) : T.stabCollege.find(x => x.y === yy && x.college === g); return r ? r.enrolled : null; };
    const shownGroups = groups.filter(g => econYears.some(yy => gN(yy, g) > 0));
    const heat = (v, mx) => v ? `<td style="background:color-mix(in srgb, var(--bad) ${Math.round(10 + v / mx * 55)}%, transparent)">${v}</td>` : `<td style="color:var(--muted)">0</td>`;
    const mxN = Math.max(1, ...shownGroups.flatMap(g => econYears.map(yy => gN(yy, g))));
    const partialNote = econPartial(y) ? `（${y} 學年目前只有上學期資料）` : "";
    return {
      controls: sel("year", "學年：", econYears.slice().reverse().map(v => [v, econPartial(v) ? `${v}（進行中）` : v]), y),
      insights: [
        (() => { const s = econStatus(y); const dd = s.r != null && s.pr != null ? s.r - s.pr : null;
          return { tone: s.cls === "bad" ? "red" : s.cls === "good" ? "green" : "", label: `${scopeName()}因經濟困難休學率`, tag: `${s.text}・目標：比前一年下降`, val: s.r != null ? s.r.toFixed(3) + "%" : "—",
            desc: `${s.py ? `${s.py} 學年 ${s.pr != null ? s.pr.toFixed(3) + "%" : "—"} → ${y} 學年 ${s.r != null ? s.r.toFixed(3) + "%" : "—"}，${dd == null ? "—" : `${dd < 0 ? "降低" : "增加"} ${(dd >= 0 ? "+" : "") + dd.toFixed(3)}%`}` : "無前一年可比較"}；${fmt(n)} 人 ÷ 在學 ${fmt(econDen(y))} 人${partialNote}` }; })(),
        { tone: "orange", label: "占全部休學比例", tag: rank ? `原因排名第 ${rank}／${reasons.length}` : "", val: all ? p1(n / all * 100) : "—",
          desc: `${y} 學年休學共 ${fmt(all)} 人；前三大原因：${reasons.slice(0, 3).map(r => `${r.reason} ${r.n}`).join("、")}` },
        { tone: "green", label: "經濟困難休學者已復學", tag: `${econYears[0]}–${last(econYears)} 學年累計`, val: backAll ? p1(backY / backAll * 100) : "—",
          desc: `${fmt(backAll)} 人次中 ${fmt(backY)} 人次已復學（近期休學者多半尚未到復學時間）` },
        { tone: "", label: "下學期應復學（尚未復學）", tag: nextK ? kName(nextK) : "—", val: `${fmt(dueNext)} 人次`,
          desc: `可提前聯繫、提供獎助學金或急難救助資訊；之後各學期應復學共 ${fmt(sum(due, r => r.n))} 人次` }
      ],
      steps: [["看趨勢：休學率是否比前一年下降（綠點達標、紅點未達標）", "#cardEconTrend"], ["找出人數較多的學院／學系", "#cardEconHeat"], ["查看應復學名單統計，安排關懷與資源", "#cardEconDue"]],
      body: [
        card("s8", "因經濟困難休學人數與占在學比例", `長條＝學年內不重複人數；折線＝休學率（÷ 在學人數：學年內 A_REG≠退學 的學生）・綠點＝比前一年下降、紅點＝未下降${econYears.some(econPartial) ? "；* 為進行中學年（只有上學期）" : ""}`, canvas("cEconTrend", "tall"), "cardEconTrend"),
        card("s4", "上下學期分布", "人次（依休學學期）", canvas("cEconTerm", "tall")),
        card("s12", G.college ? `${G.college}各學系因經濟困難休學人數` : "各學院因經濟困難休學人數", `學年內不重複人數；顏色愈深人數愈多｜最右欄為 ${y} 學年占在學比例`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>${G.college ? "學系" : "學院"}</th>${econYears.map(yy => `<th>${yl(yy)}</th>`).join("")}<th>合計</th><th>${y} 占在學</th></tr></thead><tbody>${
            shownGroups.length ? shownGroups.map(g => { const d = gDen(y, g); return `<tr><td>${esc(g)}</td>${econYears.map(yy => heat(gN(yy, g), mxN)).join("")}<td><b>${sum(econYears.map(yy => gN(yy, g)))}</b></td><td>${d ? (gN(y, g) / d * 100).toFixed(2) + "%" : "—"}</td></tr>`; }).join("")
              : `<tr><td colspan="${econYears.length + 3}" style="color:var(--muted)">無因經濟困難休學紀錄</td></tr>`
          }<tr><td><b>${scopeName()}合計</b></td>${econYears.map(yy => `<td><b>${econN(yy)}</b></td>`).join("")}<td><b>${sum(econYears.map(yy => econN(yy)))}</b></td><td><b>${rate != null ? rate.toFixed(2) + "%" : "—"}</b></td></tr></tbody></table></div>`, "cardEconHeat"),
        card("s4", "年級分布", `${y} 學年・人次`, canvas("cEconGrade", "short")),
        card("s4", "休學原因排名", `${y} 學年・${scopeName()}・人數（紅色＝經濟困難）`, reasons.length ? hbars(reasons.slice(0, 10).map(r => ({ name: r.reason, v: r.n, label: `${r.n} 人`, cls: /經濟/.test(r.reason) ? "c3" : "c1" }))) : `<p class="sub">無資料</p>`),
        card("s4", "復學狀況", `${econYears[0]}–${last(econYears)} 學年累計人次`, canvas("cEconBack", "short")),
        card("s12", "應復學追蹤（尚未復學）", `依「應復學學年學期」統計，${kName(nowK)}起；只顯示人數，不含學號`,
          dueKeys.length ? `<div class="table-wrap"><table class="data"><thead><tr><th>應復學學期</th>${(G.college ? uniq(due.map(r => r.dept)) : COLLEGES.filter(c => due.some(r => r.college === c))).map(c => `<th>${esc(c)}</th>`).join("")}<th>合計</th></tr></thead><tbody>${
            dueKeys.map(k => { const rs = due.filter(r => key(r.backY, r.backT) === k); const cols = G.college ? uniq(due.map(r => r.dept)) : COLLEGES.filter(c => due.some(r => r.college === c));
              return `<tr${k === nextK ? ' style="outline:2px solid var(--teal)"' : ""}><td>${kName(k)}</td>${cols.map(c => { const v = sum(rs.filter(r => (G.college ? r.dept : r.college) === c), r => r.n); return `<td>${v || "—"}</td>`; }).join("")}<td><b>${sum(rs, r => r.n)}</b></td></tr>`; }).join("")
          }</tbody></table></div>` : `<p class="sub">目前沒有尚未復學、且應復學時間在本學期之後的紀錄。</p>`, "cardEconDue")
      ].join(""),
      after() {
        const nums = econYears.map(yy => econN(yy)), rates = econYears.map(yy => { const v = econRate(yy); return v != null ? +v.toFixed(2) : null; });
        chart("cEconTrend", { type: "bar", data: { labels: econYears.map(yl), datasets: [
          { label: "人數", data: nums, backgroundColor: econYears.map(yy => econPartial(yy) ? `color-mix(in srgb, ${cv("--bad")} 45%, transparent)` : cv("--bad")), borderRadius: 4, yAxisID: "y" },
          { type: "line", label: "休學率 %", data: rates, borderColor: cv("--navy") || cv("--text"), pointRadius: 6, yAxisID: "y1",
            pointBackgroundColor: econYears.map(yy => { const s = econStatus(yy); return s.cls === "good" ? cv("--good") : s.cls === "bad" ? cv("--bad") : cv("--muted"); }) }] },
          options: { plugins: { valueLabels: { enabled: true, fmt: (v, i) => i === 1 ? v.toFixed(3) + "%" : v } },
            scales: { y: { beginAtZero: true, title: { display: true, text: "人" } }, y1: { position: "right", beginAtZero: true, grid: { drawOnChartArea: false }, ticks: { callback: v => v + "%" } } } } });
        chart("cEconTerm", { type: "bar", data: { labels: econYears.map(yl), datasets: [1, 2].map((t, i) => ({ label: `第 ${t} 學期`, backgroundColor: SER()[i], data: econYears.map(yy => sum(EL.filter(r => r.y === yy && r.term === t), r => r.n)) })) },
          options: { scales: { x: { stacked: true }, y: { stacked: true, beginAtZero: true } } } });
        const grades = uniq(ely.map(r => r.grade)).filter(g => g > 0).sort(asc);
        chart("cEconGrade", { type: "bar", data: { labels: grades.map(g => `${g} 年級`), datasets: [{ label: "人次", backgroundColor: cv("--s2"), data: grades.map(g => sum(ely.filter(r => r.grade === g), r => r.n)) }] },
          options: { plugins: { legend: { display: false }, valueLabels: { enabled: true } }, scales: { y: { beginAtZero: true } } } });
        chart("cEconBack", { type: "doughnut", data: { labels: ["已復學", "尚未復學"], datasets: [{ data: [backY, backAll - backY], backgroundColor: [cv("--good"), cv("--bad")] }] },
          options: { interaction: { mode: "nearest" }, plugins: { legend: { position: "bottom" } } } });
      }
    };
  }

  /* =======================================================================
   * M12 復學比例分析（105 學年起、日間學士班；每筆休學紀錄 1 人次）
   * 狀態：已復學（BACK_TYPE=Y）→ 已退學（之後出現在退學名單）→ 到期未復學（應復學學期已到）→ 尚未到期
   * 復學率＝已復學 ÷ 已到期（已復學＋已退學＋到期未復學）；尚未到應復學時間的不列入分母
   * ===================================================================== */
  const RET = T.returnLeave || [];
  const retYears = uniq(RET.map(r => r.y)).sort(asc);
  const RET_ST = ["已復學", "已退學", "到期未復學", "尚未到期"];
  const retKey = (y, t) => y * 10 + t;
  const retNowK = retKey(nowTerm.y, nowTerm.t);
  const retStatus = r => r.back === "Y" ? "已復學" : r.quit === "Y" ? "已退學" : (r.backY > 0 && retKey(r.backY, r.backT) <= retNowK) ? "到期未復學" : "尚未到期";
  const retAgg = rows => { const o = { 已復學: 0, 已退學: 0, 到期未復學: 0, 尚未到期: 0 }; rows.forEach(r => { o[retStatus(r)] += r.n; });
    o.total = o.已復學 + o.已退學 + o.到期未復學 + o.尚未到期; o.due = o.已復學 + o.已退學 + o.到期未復學; o.rate = o.due ? o.已復學 / o.due * 100 : null; return o; };

  function mRet() {
    const st = M.ret = Object.assign({ year: "" }, M.ret);
    const scope = RET.filter(inC);
    const rows = scope.filter(r => !st.year || r.y === st.year);
    const a = retAgg(rows);
    const yName = st.year ? `${st.year} 學年` : `${retYears[0]}–${last(retYears)} 學年`;
    const groups = uniq(rows.map(r => r.group));
    const gStats = groups.map(g => [g, retAgg(rows.filter(r => r.group === g))]).filter(x => x[1].due >= 10).sort((p, q) => q[1].rate - p[1].rate);
    const units = G.college ? uniq(rows.map(r => r.dept)).sort() : COLLEGES.filter(c => rows.some(r => r.college === c));
    const uStats = units.map(u => [u, retAgg(rows.filter(r => (G.college ? r.dept : r.college) === u))]).sort((p, q) => (q[1].rate ?? -1) - (p[1].rate ?? -1));
    const best = uStats.filter(x => x[1].due >= 10);
    const quitRate = a.due ? a.已退學 / a.due * 100 : null;
    const colors = () => [cv("--good"), cv("--bad"), cv("--ch2"), cv("--border")];
    return {
      controls: sel("year", "休學學年：", [["", "全部學年"], ...retYears.slice().reverse().map(v => [v, v])], st.year),
      insights: [
        { tone: "", label: "休學人數", tag: `${yName}・人次`, val: fmt(a.total), desc: `${scopeName()}日間學士班；其中已到應復學時間 ${fmt(a.due)} 人次、尚未到期 ${fmt(a.尚未到期)} 人次` },
        { tone: "green", label: "已復學人數", tag: "人次", val: fmt(a.已復學), desc: `占已到期 ${a.due ? p1(a.已復學 / a.due * 100) : "—"}` },
        { tone: "red", label: "未復學人數", tag: "已到期", val: fmt(a.已退學 + a.到期未復學), desc: `已退學 ${fmt(a.已退學)}（${quitRate != null ? p1(quitRate) : "—"}）、到期仍未復學 ${fmt(a.到期未復學)}` },
        { tone: "orange", label: "復學率", tag: "已復學 ÷ 已到期", val: a.rate != null ? p1(a.rate) : "—",
          desc: best.length ? `最高：${best[0][0]} ${p1(best[0][1].rate)}；最低：${last(best)[0]} ${p1(last(best)[1].rate)}` : "" }
      ],
      steps: [["看各休學學年的復學／未復學組成", "#cardRetYear"], ["比較不同學院（學系）的復學率", "#cardRetUnit"], ["看哪類休學原因最難復學", "#cardRetReason"]],
      body: [
        card("s6", "復學／未復學（依休學學年）", `${scopeName()}・人次比例；「尚未到期」為還沒到應復學時間`, canvas("cRetYear", "tall"), "cardRetYear"),
        card("s6", "應復學年度復學率", `依「應復學學年」：該年應復學者中已復學的比例（只計到 ${nowTerm.y} 學年）`, canvas("cRetDue", "short")),
        card("s6", "各休學學年度復學率", "依「休學學年」：已到期者中已復學的比例；近年尚未到期者較多，數字會隨時間上升", canvas("cRetLeave", "short")),
        card("s6", G.college ? `${G.college}各學系復學率` : "不同學院復學率", `${yName}・已復學 ÷ 已到期`, canvas("cRetUnit", "tall"), "cardRetUnit"),
        card("s6", "休學原因 × 復學率", `${yName}・原因已歸類（已到期少於 10 人次的類別不列）`, canvas("cRetReason", "tall"), "cardRetReason"),
        card("s12", G.college ? `${G.college}各學系明細` : "各學院明細", `${yName}・人次`,
          `<div class="table-wrap"><table class="data"><thead><tr><th>${G.college ? "學系" : "學院"}</th><th>休學</th><th>已復學</th><th>已退學</th><th>到期未復學</th><th>尚未到期</th><th>復學率</th><th>退學率</th></tr></thead><tbody>${
            uStats.map(([u, s]) => `<tr><td>${esc(u)}</td><td>${fmt(s.total)}</td><td>${fmt(s.已復學)}</td><td>${fmt(s.已退學)}</td><td>${fmt(s.到期未復學)}</td><td>${fmt(s.尚未到期)}</td><td>${s.rate != null ? p1(s.rate) : "—"}</td><td>${s.due ? p1(s.已退學 / s.due * 100) : "—"}</td></tr>`).join("")
          }<tr><td><b>${scopeName()}合計</b></td><td><b>${fmt(a.total)}</b></td><td><b>${fmt(a.已復學)}</b></td><td><b>${fmt(a.已退學)}</b></td><td><b>${fmt(a.到期未復學)}</b></td><td><b>${fmt(a.尚未到期)}</b></td><td><b>${a.rate != null ? p1(a.rate) : "—"}</b></td><td><b>${quitRate != null ? p1(quitRate) : "—"}</b></td></tr></tbody></table></div>`),
        card("s12", "休學原因歸類對照", "設定在 tools/build_data.py 的 RETURN_GROUP；新出現的原因會先歸「其他／特殊因素」",
          `<p class="sub" style="line-height:1.9">${uniq(RET.map(r => r.group)).sort().map(g => `<b>${esc(g)}</b>：${uniq(RET.filter(r => r.group === g).map(r => r.reason)).map(esc).join("、")}`).join("<br>")}</p>`)
      ].join(""),
      after() {
        const ys = retYears, by = ys.map(y => retAgg(scope.filter(r => r.y === y))), col = colors();
        chart("cRetYear", { type: "bar", data: { labels: ys, datasets: RET_ST.map((s, i) => ({ label: s, backgroundColor: col[i], data: by.map(o => o.total ? +(o[s] / o.total * 100).toFixed(1) : 0) })) },
          options: { indexAxis: "y", scales: { x: { stacked: true, max: 100, ticks: { callback: v => v + "%" } }, y: { stacked: true, reverse: true } },
            plugins: { tooltip: { callbacks: { label: c => `${c.dataset.label}：${c.raw}%（${fmt(by[c.dataIndex][c.dataset.label])} 人次）` } } } } });
        const dueYs = uniq(scope.map(r => r.backY)).filter(y => y > 0 && y <= nowTerm.y).sort(asc);
        const dueRate = dueYs.map(y => { const o = retAgg(scope.filter(r => r.backY === y)); return o.rate != null ? +o.rate.toFixed(1) : null; });
        chart("cRetDue", { type: "line", data: { labels: dueYs, datasets: [{ label: "復學率 %", data: dueRate, borderColor: cv("--s1"), backgroundColor: cv("--s1"), pointRadius: 4 }] },
          options: { plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => v + "%" } }, scales: { y: { beginAtZero: true, ticks: { callback: v => v + "%" } } } } });
        chart("cRetLeave", { type: "line", data: { labels: ys, datasets: [{ label: "復學率 %", data: by.map(o => o.rate != null ? +o.rate.toFixed(1) : null), borderColor: cv("--s2"), backgroundColor: cv("--s2"), pointRadius: 4 }] },
          options: { plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => v + "%" },
            tooltip: { callbacks: { afterLabel: c => `已到期 ${fmt(by[c.dataIndex].due)} / ${fmt(by[c.dataIndex].total)} 人次` } } }, scales: { y: { beginAtZero: true, ticks: { callback: v => v + "%" } } } } });
        const us = uStats.filter(x => x[1].rate != null);
        chart("cRetUnit", { type: "bar", data: { labels: us.map(x => x[0]), datasets: [{ label: "復學率 %", data: us.map(x => +x[1].rate.toFixed(1)), backgroundColor: cv("--s1"), borderRadius: 4 }] },
          options: { indexAxis: "y", plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => v + "%" },
            tooltip: { callbacks: { afterLabel: c => `已復學 ${fmt(us[c.dataIndex][1].已復學)} / 已到期 ${fmt(us[c.dataIndex][1].due)} 人次` } } }, scales: { x: { beginAtZero: true, ticks: { callback: v => v + "%" } } } } });
        const ser = SER();
        chart("cRetReason", { type: "bar", data: { labels: gStats.map(x => x[0]), datasets: [{ label: "復學率 %", data: gStats.map(x => +x[1].rate.toFixed(1)), backgroundColor: gStats.map((x, i) => ser[i % ser.length]), borderRadius: 4 }] },
          options: { indexAxis: "y", plugins: { legend: { display: false }, valueLabels: { enabled: true, fmt: v => v + "%" },
            tooltip: { callbacks: { afterLabel: c => `已復學 ${fmt(gStats[c.dataIndex][1].已復學)} / 已到期 ${fmt(gStats[c.dataIndex][1].due)} 人次` } } }, scales: { x: { beginAtZero: true, ticks: { callback: v => v + "%" } } } } });
      }
    };
  }

  /* ---------------- 各圖計算方式（顯示在卡片底部）----------------
   * key＝分頁 id；每列 [標題規則, 說明]，依序比對、取第一個符合者 */
  const FX = {
    reg: [
      [/各學院註冊率/, "院註冊率＝所屬各系（註冊人數＋境外生）加總 ÷ 各系（量內核定 − 擴充 − 保留＋境外生）加總 × 100%（數字取自註冊率.xlsx 院工作表）<br>缺額：註冊率.xlsx 院工作表；未達標系數＝該院系註冊率 &lt; 目標值的系數；註冊率 ≥ 100% 為「滿招」"],
      [/各系註冊率/, "系註冊率＝（註冊人數＋境外生）÷（量內核定名額 − 擴充名額 − 保留名額＋境外生）× 100%（資料庫 sus_registration_rate）<br>較前一年＝本學年註冊率 − 前一學年註冊率（百分點）；狀態：≥ 100% 滿招、≥ 目標值達標、其餘未達標"],
      [/註冊率$/, "系註冊率＝（註冊人數＋境外生）÷（量內核定名額 − 擴充名額 − 保留名額＋境外生）× 100%<br>院／校註冊率＝所屬各系分子加總 ÷ 各系分母加總 × 100%（數字取自註冊率.xlsx 院、校工作表）<br>達標概況：滿招＝系註冊率 ≥ 100%、達標＝≥ 目標值、未達標＝&lt; 目標值；趨勢圖長條＝缺額、折線＝註冊率"]
    ],
    stab: [
      [/學年.*就學穩定度/, "就學穩定度＝（在學人數 − 休學人數 − 退學人數）÷ 在學人數 × 100%<br>全校：採教育部大專校院公開資料；教育部尚未公布的學年（＊）以校內 SQL 計算<br>學院：所屬各系的在學、休學、退學人數分別加總後再代入公式"],
      [/各學院就學穩定度/, "院就學穩定度＝（Σ系在學 − Σ系休學 − Σ系退學）÷ Σ系在學 × 100%<br>系資料：校內 SQL，以第 1 學期註冊名單為在學人數，休學、退學為該學年名單人數"],
      [/各系就學穩定度/, "系就學穩定度＝（在學 − 休學 − 退學）÷ 在學 × 100%；較前一年＝本學年 − 前一學年（百分點）"],
      [/休學原因/, "各原因人次 ÷ 該學年休學總人次 × 100%（括號內為占比）；僅列前 10 名"],
      [/退學原因/, "各原因人次 ÷ 該學年退學總人次 × 100%（括號內為占比）；僅列前 10 名"],
      [/年級分布/, "依休學、退學當時的年級分別計算人次；5 年級含延畢生"],
      [/轉往學校類型/, "退學名單中有填寫轉往學校者，依校名歸類（不含轉回本校）後計算人次與占比"],
      [/轉往學校 TOP/, "105 學年起退學名單中「轉往學校」的人次加總，取前 12 名"]
    ],
    intake: [
      [/入學人數趨勢/, "各學年日間學士班新生人數加總（依學院篩選時只計該院）"],
      [/入學人數$/, "所選學年各學院（或學系）新生人數加總"],
      [/歷年入學管道/, "管道占比＝該管道入學人數 ÷ 當學年入學總人數 × 100%（繁星推薦、個人申請、考試分發各自計算）"],
      [/入學管道組成/, "各院（系）管道占比＝該院（系）該管道人數 ÷ 該院（系）入學人數 × 100%，三種管道合計 100%"],
      [/GIS/, "依學生通訊地址縣市加總人數；圓點大小＝√（該縣市人數 ÷ 最多縣市人數）"],
      [/縣市排名/, "該縣市入學人數 ÷ 當學年入學總人數 × 100%（括號內為占比）"],
      [/區域占比/, "區域占比＝該區域各縣市入學人數加總 ÷ 當學年入學總人數 × 100%<br>北部：北北基桃竹宜；中部：苗中彰投雲；南部：嘉南高屏；東部：花東；離島：澎金馬"],
      [/公私立/, "依畢業學校名稱判斷：開頭為「國立」→國立；含「市立／縣立」→公立；含「私立」或天主教、基督教學校→私立；其餘→其他（未填畢業學校者不計）"],
      [/畢業高中排名/, "依畢業學校加總當學年入學人數；增減＝本學年 − 前一學年人數；各管道欄為該校各管道人數"]
    ],
    warn: [
      [/各學期/, "各學期列入「學期二分之一不及格名單」的人次，依當學期學籍狀態（在學／休學／退學）分色堆疊"],
      [/累計列入次數/, "全校 110 學年起，每位學生累計列入名單的次數；依學生「是否退學」標記分類計算人次"],
      [/各學院名單/, "名單人次＝該院上、下學期名單人次合計（同一人兩學期都列入算 2 人次）<br>名單人次 ÷ 在學人數＝名單人次 ÷ 該院在學人數（就學穩定度的系在學人數加總）× 100%"],
      [/年級分布/, "依列入名單當學期的年級計算人次；4 年級以上含延畢生"],
      [/各系名單/, "依學系、年級加總上、下學期名單人次；當學期休學／退學＝列入名單當學期即休學、退學的人次"]
    ],
    clubs: [
      [/^社團參與率$/, "社團參與率＝各社團參與人次加總 ÷ 日間學士班學生數 × 100%（一人參加多個社團算多人次）<br>較前一年＝本學年 − 前一學年（百分點）"],
      [/各類型/, "類型參與率＝該類型各社團人次加總 ÷ 日間學士班學生數 × 100%"],
      [/歷年社團參與率/, "折線＝各學年社團人次加總 ÷ 日間學士班學生數 × 100%；長條＝各類型社團人次<br>＊人次不到前一學年一半的學年視為資料未完整"],
      [/人數排名/, "各社團當學年登錄人數；較前一年＝本學年 − 前一學年人數"]
    ],
    scholar: [
      [/學年獎助學金/, "總人次、總金額＝各類別加總；圓餅圖：類別占比＝該類別金額 ÷ 總金額 × 100%"],
      [/金額結構/, "各學年依類別加總獎助學金金額後堆疊（單位：元，M＝百萬）"]
    ],
    news: [
      [/曝光度統計/, "各年、各月媒體報導則數加總；顏色愈深報導愈多"],
      [/歷年報導/, "各年媒體報導則數加總；最新年份為 1 月至最新月份的累計"],
      [/新聞摘要/, "依篩選條件列出新聞；媒體報導則數＝該則新聞被媒體報導的次數"]
    ],
    indig: [
      [/學年原住民學生休退學率/, "休退學率＝（休學人數＋退學人數）÷ 原住民學生數 × 100%；愈低愈好，≤ 目標值為達標"],
      [/休退學率趨勢/, "各學年（休學人數＋退學人數）÷ 原住民學生數 × 100%；綠點 ≤ 目標值、紅點 &gt; 目標值"],
      [/學生數與休退學/, "原住民學生數、休學人數、退學人數，均為各學年人數"],
      [/占日間學士班/, "原住民學生占比＝原住民學生數 ÷ 日間學士班學生數 × 100%"]
    ],
    food: [
      [/各餐廳整體好感度/, "餐廳整體好感度＝該餐廳「整體好感度」題目的平均分數（1–5 分）；≥ 目標值為綠色"],
      [/各餐廳 × 服務面向/, "各格＝該餐廳該面向題目的平均分數；「各餐廳平均」＝各餐廳平均分數的簡單平均（每間餐廳權重相同）"],
      [/歷年整體好感度/, "全校＝當學年各餐廳整體好感度平均分數的簡單平均；細線為各餐廳"],
      [/雷達圖/, "各面向分數＝所選對象該面向的平均分數；選「全校」時為各餐廳該面向平均分數的簡單平均"],
      [/分數分布/, "各分數比例＝選該分數的人數 ÷ 填答人數 × 100%；滿意比例＝（4 分＋5 分人數）÷ 填答人數 × 100%"],
      [/對照/, ""],
      [/.*/, "票數＝勾選該項目的人次（可複選）；占比＝該項票數 ÷ 總票數 × 100%"]
    ],
    env: [
      [/各面向平均分/, "面向平均分＝該面向所有題目的（分數 × 回答人次）加總 ÷ 回答人次加總（1–5 分）<br>題目依關鍵字歸入面向；灰色長條為前一次調查同面向分數"],
      [/雷達圖/, "各面向平均分＝Σ（分數 × 回答人次）÷ Σ回答人次；整體分數＝各面向平均分的平均（每個面向權重相同）"],
      [/學院 × 面向/, "各格＝該院填答者在該面向的 Σ（分數 × 回答人次）÷ Σ回答人次<br>整體＝該院各面向平均分的平均；填答人數＝該院填答問卷的人數"],
      [/分數分布/, "各分數比例＝該面向選該分數的回答人次 ÷ 該面向回答人次 × 100%<br>滿意比例＝（滿意＋非常滿意）回答人次 ÷ 回答人次 × 100%"],
      [/問卷細題/, "平均＝Σ（分數 × 人次）÷ 回答人次；滿意比例＝（4 分＋5 分人次）÷ 回答人次 × 100%"],
      [/.*/, "票數＝選該項目的人次；占比＝該項票數 ÷ 總票數 × 100%；1–2 票的項目合併為「其他」"]
    ],
    econ: [
      [/人數與占在學比例/, "因經濟困難休學人數＝該學年（上、下學期）休學原因含「經濟」的日間學士班學生，不重複人數<br>休學率＝因經濟困難休學人數 ÷ 在學人數 × 100%<br>在學人數＝該學年日間學士班註冊名單中註冊狀態不是「退學」的不重複人數<br>目標：休學率比前一學年下降（綠點＝下降、紅點＝未下降；進行中學年不判定）"],
      [/上下學期/, "依休學學期分別計算人次；同一人上、下學期都休學算 2 人次"],
      [/因經濟困難休學人數$/, "各欄＝該學年不重複人數；合計＝各學年人數相加<br>占在學比例＝該院（系）因經濟困難休學人數 ÷ 該院（系）日間學士班在學人數 × 100%"],
      [/年級分布/, "依休學當時年級計算人次"],
      [/休學原因排名/, "該學年各休學原因的不重複人數（含所有原因，紅色＝經濟困難）"],
      [/復學狀況/, "已復學＝休學紀錄的復學註記為「是」；其餘為尚未復學（含尚未到應復學時間者）"],
      [/應復學追蹤/, "尚未復學、且應復學學期在目前學期（含）之後的休學人次，依應復學學期與學院（學系）統計"]
    ],
    ret: [
      [/依休學學年/, "每筆休學紀錄算 1 人次，依序判斷狀態：<br>已復學＝復學註記為「是」 → 已退學＝休學後出現在退學名單 → 到期未復學＝應復學學期已到仍未復學 → 尚未到期<br>各狀態比例＝該狀態人次 ÷ 該休學學年休學人次 × 100%"],
      [/應復學年度/, "復學率＝應復學學年為該年者中，已復學人次 ÷（已復學＋已退學＋到期未復學）人次 × 100%"],
      [/各休學學年度/, "復學率＝該休學學年中，已復學人次 ÷ 已到期人次（已復學＋已退學＋到期未復學）× 100%；尚未到期者不列入分母"],
      [/休學原因 × 復學率/, "休學原因先依對照表歸類，再計算各類 已復學人次 ÷ 已到期人次 × 100%；已到期少於 10 人次的類別不列"],
      [/復學率$/, "復學率＝已復學人次 ÷ 已到期人次 × 100%<br>已到期＝已復學＋已退學＋到期未復學（尚未到應復學時間者不列入分母）"],
      [/明細/, "復學率＝已復學 ÷（已復學＋已退學＋到期未復學）× 100%<br>退學率＝已退學 ÷（已復學＋已退學＋到期未復學）× 100%"]
    ]
  };

  // 分頁順序；代碼 M1、M2… 依順序自動編號（沒有資料的分頁會略過）
  const MODS = [
    { id: "reg", name: "註冊率", fn: mReg, college: true, target: "reg" },
    { id: "stab", name: "就學穩定度", fn: mStab, college: true, target: "stab" },
    { id: "intake", name: "生源調查", fn: mIntake, college: true },
    { id: "clubs", name: "社團參與", fn: mClubs, target: "clubs" },
    { id: "scholar", name: "獎助學金", fn: mScholar },
    { id: "news", name: "新聞曝光", fn: mNews },
    ...(FOOD.length ? [{ id: "food", name: "學餐滿意度", fn: mFood, target: "food" }] : []),
    ...(ENV.length ? [{ id: "env", name: "校園環境", fn: mEnv, college: true, target: "env" }] : []),
    ...(ECON.length ? [{ id: "econ", name: "經濟休學率", fn: mEcon, college: true }] : []),
    ...(RET.length ? [{ id: "ret", name: "復學分析", fn: mRet, college: true }] : []),
    { id: "indig", name: "原民休退學", fn: mIndig, target: "indig" },
    { id: "warn", name: "學業預警", fn: mWarn, college: true }
  ].map((m, i) => Object.assign(m, { code: "M" + (i + 1) }));

  /* ---------------- 資料擷取時間（各分頁右上方） ----------------
   * 資料庫表：MAX(updated_at)（build_data.py --sql 時讀取）；手動維護的 Excel：檔案修改時間 */
  const SRC = {
    reg: { db: ["sus_registration_rate"], files: [/^註冊率\.xlsx$/] },
    stab: { db: ["THUIR_REGISTER", "THUIR_LEAVE_SCHOOL", "THUIR_QUIT_SCHOOL"], files: [/^就學穩定度\.xlsx$/] },
    intake: { db: ["student_info", "thuir_school"] },
    warn: { db: ["THUIR_S_DANG", "THUIR_S_FAILED"] },
    clubs: { db: ["THUIR_STUDENT_ASSOCIATIONS", "THUIR_REGISTER"] },
    scholar: { db: ["sus_scholarship"] },
    news: { db: ["sus_news_exposure"] },
    indig: { db: ["THUIR_REGISTER", "student_info"] },
    food: { files: [/^學餐滿意度調查_/], org: "學務處健諮中心" },
    env: { files: [/校園環境滿意度調查/], org: "永續處" },
    econ: { db: ["THUIR_LEAVE_SCHOOL", "THUIR_REGISTER"] },
    ret: { db: ["THUIR_LEAVE_SCHOOL", "THUIR_QUIT_SCHOOL"] }
  };
  const DB_ORG = "圖資處資料庫";
  const fetchInfo = id => {
    const src = SRC[id] || {}, tu = D.meta.tableUpdated || {}, fu = D.meta.fileUpdated || {};
    const org = src.org || (src.db ? DB_ORG : "");
    // 資料表沒有 updated_at 欄位時，改用儀表板更新時間（＝執行 build_data.py 的日期）
    const built = String(D.meta.built || "");
    const parts = (src.db || []).filter(t => tu[t] || built).map(t => tu[t] ? [t, tu[t]] : [`${t}（無 updated_at，以儀表板更新時間計）`, built])
      .concat(Object.keys(fu).filter(f => (src.files || []).some(re => re.test(f))).map(f => [f, fu[f]]));
    if (!parts.length && !org) return null;
    const f = v => v.slice(0, 10).replace(/-/g, "/");
    const latest = parts.length ? parts.map(p => p[1]).sort().pop() : null;
    const text = [org && `資料來源：${org}`, latest && `資料擷取時間：${f(latest)}`].filter(Boolean).join("｜");
    return { text, tip: parts.length ? "各資料來源最後更新時間：\n" + parts.map(p => `${p[0]}：${f(p[1])}`).join("\n") : "" };
  };

  function kpiList() {
    const iy = last(intakeYears), ry = last(regYears), sy = last(stabYears), wy = last(warnYears), cy = last(club.complete), ind = last(indRows);
    const r = regOf(ry), s = stabOf(sy), cr = club.rate(cy);
    const rs = status(r.rate, target("reg"), { full: true }), ss = status(s.rate, target("stab")), cs = status(cr, target("clubs")), is = status(ind.pct, target("indig"), { lowerBetter: true });
    const amt = sum(T.scholarship.filter(x => x.y === last(sclYears)), x => x.amount);
    return [
      { tab: "reg", l: `${ry} 註冊率（${scopeName()}）`, v: p2(r.rate), d: `${rs.text}・目標 ${target("reg")}%`, cls: rs.cls },
      { tab: "stab", l: `${sy} 就學穩定度（${scopeName()}）`, v: p2(s.rate), d: `${ss.text}・目標 ${target("stab")}%`, cls: ss.cls },
      { tab: "intake", l: `${iy} 學年新生（${scopeName()}）`, v: `${fmt(intakeN(iy))} 人`, d: `較前一年 ${sg(intakeN(iy) - intakeN(iy - 1), 0)} 人` },
      { tab: "warn", l: `${wy} 二分之一不及格名單（${scopeName()}）`, v: `${fmt(warnN(wy))} 人次`, d: `較前一年 ${sg(warnN(wy) - warnN(wy - 1), 0)}` },
      { tab: "clubs", l: `${cy} 社團參與率（全校）`, v: p1(cr), d: `${cs.text}・目標 ${target("clubs")}%`, cls: cs.cls },
      { tab: "scholar", l: `${last(sclYears)} 獎助學金（全校）`, v: `${(amt / 1e8).toFixed(2)} 億`, d: `${fmt(sum(T.scholarship.filter(x => x.y === last(sclYears)), x => x.people))} 人次` },
      { tab: "indig", l: `${ind.y} 原住民休退學率（全校）`, v: p1(ind.pct), d: `${is.text}・目標 ≤ ${target("indig")}%`, cls: is.cls },
      ...(foodYears.length ? (() => { const fyy = last(foodYears), fv = foodOverall(fyy), fs = status(fv, target("food"));
        return [{ tab: "food", l: `${fyy} 學餐整體好感度（全校）`, v: fv != null ? fv.toFixed(2) + " 分" : "—", d: `${fs.text}・目標 ${target("food")} 分`, cls: fs.cls }]; })() : []),
      ...(econYears.length ? (() => { const ey = econLastDone(), s = econStatus(ey);
        return [{ tab: "econ", l: `${ey} 經濟困難休學率（${scopeName()}）`, v: s.r != null ? s.r.toFixed(3) + "%" : "—", d: `${s.text}・前一年 ${s.pr != null ? s.pr.toFixed(3) + "%" : "—"}`, cls: s.cls === "plain" ? "" : s.cls }]; })() : []),
      ...(envYears.length ? (() => { const ey = last(envYears), ev = envOverall(envRows(ey, "")), es = status(ev, target("env"));
        return [{ tab: "env", l: `${ey} 校園環境滿意度（${scopeName()}）`, v: ev != null ? ev.toFixed(2) + " 分" : "—", d: `${es.text}・目標 ${target("env")} 分`, cls: es.cls }]; })() : [])
    ];
  }

  function renderOverview() {
    const tier = G.college ? `${G.college} OKR 總覽` : `全校 OKR 總覽（${COLLEGES.length} 學院・日間學士班）`;
    $("#overview").innerHTML = `<h2>${tier}</h2><p class="sub">點選指標可切換到對應模組｜社團、獎助學金、新聞、原住民為全校口徑｜達標判定依上方目標值即時計算</p>
      <div class="kpis">${kpiList().sort((a, b) => MODS.findIndex(m => m.id === a.tab) - MODS.findIndex(m => m.id === b.tab)).map(k => `<div class="kpi" data-tab="${k.tab}"><div class="l">${k.l}</div><div class="v ${k.cls === "bad" ? "bad" : k.cls ? "good" : ""}">${k.v}</div><div class="d">${k.d}</div></div>`).join("")}</div>`;
    document.querySelectorAll(".kpi[data-tab]").forEach(el => el.onclick = () => { G.tab = el.dataset.tab; render(); });
  }

  function renderTicker() {
    const ry = last(regYears), sy = last(stabYears), cy = last(club.complete), ind = last(indRows), ly = last(newsYears);
    const rTg = target("reg"), sTg = target("stab");
    const regBad = T.regDept.filter(r => r.y === ry && r.rate < rTg).sort((a, b) => a.rate - b.rate);
    const stBad = T.stabDept.filter(r => r.y === sy && r.rate < sTg).sort((a, b) => a.rate - b.rate);
    const colLow = T.stabCollege.filter(r => r.y === sy).sort((a, b) => a.rate - b.rate)[0];
    const twice = sum(T.warnTimes.filter(r => r.times === 2 && r.dropped === "N"), r => r.n);
    const iy = last(intakeYears);
    const chNow = sum(T.intake.filter(r => r.y === iy && r.channel === "個人申請"), r => r.n) / sum(T.intake.filter(r => r.y === iy), r => r.n) * 100;
    const items = [
      `<b>［註冊］</b>${ry} 學年 ${regBad.length} 系未達 ${rTg}%：${regBad.slice(0, 3).map(r => `${r.dept} ${p1(r.rate)}`).join("、")}`,
      `<b>［穩定］</b>${sy} 學年就學穩定度最低為${colLow.college} ${p1(colLow.rate)}；${stBad.length} 系未達 ${sTg}%`,
      `<b>［預警］</b>二分之一不及格紀錄中累計 2 次、尚未退學者 ${fmt(twice)} 人次，再一次即達退學門檻`,
      `<b>［生源］</b>${iy} 學年新生 ${fmt(intakeN(iy))} 人，個人申請占 ${p1(chNow)}`,
      `<b>［社團］</b>${cy} 學年參與率 ${p1(club.rate(cy))}，${club.rate(cy) >= target("clubs") ? `已達目標 ${target("clubs")}%（超出 ${(club.rate(cy) - target("clubs")).toFixed(1)} 個百分點）` : `距目標 ${target("clubs")}% 尚差 ${(target("clubs") - club.rate(cy)).toFixed(1)} 個百分點`}`,
      `<b>［原民］</b>${ind.y} 學年原住民學生休退學率 ${p1(ind.pct)}（${ind.pct <= target("indig") ? "達標" : "未達標"}），學生數 ${ind.students} 人創新高`,
      `<b>［曝光］</b>${ly} 年累計媒體報導 ${fmt(sum(T.news.filter(r => r.year === ly), r => r.n))} 則`,
      ...(foodYears.length ? (() => { const fyy = last(foodYears), fv = foodOverall(fyy);
        const low = FOOD.filter(r => r.y === fyy && r.q === OVERALL && r.mean != null).sort((a, b) => a.mean - b.mean)[0];
        return [`<b>［學餐］</b>${fyy} 學年整體好感度 ${fv.toFixed(2)} 分（目標 ${target("food")}）${low ? `；最低為${low.rest} ${low.mean.toFixed(2)} 分` : ""}`]; })() : []),
      ...(envYears.length ? (() => { const ey = last(envYears), rr = envRows(ey, "", ""), ev = envOverall(rr);
        const low = envDims(rr).map(d => [d, envDimStat(rr, d).mean]).filter(x => x[1] != null && x[1] < target("env")).sort((a, b) => a[1] - b[1]);
        return [`<b>［環境］</b>${ey} 學年校園環境整體滿意度 ${ev.toFixed(2)} 分（目標 ${target("env")}）；${low.length ? `未達標面向 ${low.length} 個，最低為${low.slice(0, 3).map(x => `${x[0]} ${x[1].toFixed(2)}`).join("、")}` : "各面向皆達標"}`]; })() : []),
      ...(econYears.length ? (() => { const ey = last(econYears.filter(v => !econPartial(v))) || last(econYears), n = econN(ey, ""), r = econRate(ey, "");
        const s = econStatus(ey, "");
        return [`<b>［經濟］</b>${ey} 學年因經濟困難休學 ${n} 人、休學率 ${r != null ? r.toFixed(3) + "%" : "—"}（前一年 ${s.pr != null ? s.pr.toFixed(3) + "%" : "—"}，${s.text}）`]; })() : [])
    ].map(t => `<span>${t}</span>`).join("");
    $("#ticker").innerHTML = items + items; // 重複一次讓跑馬燈無縫
  }

  function renderTabs() {
    const kp = kpiList();
    $("#tabs").innerHTML = MODS.map(m => { const k = kp.find(x => x.tab === m.id && x.cls); const dot = k ? `<span class="dot-s" style="background:${k.cls === "bad" ? cv("--bad") : cv("--good")}"></span>` : "";
      return `<button class="tab ${G.tab === m.id ? "active" : ""}" data-tab="${m.id}"><b>${m.code}</b>${m.name}${dot}</button>`; }).join("");
    document.querySelectorAll(".tab").forEach(b => b.onclick = () => { G.tab = b.dataset.tab; render(); });
  }

  /* =======================================================================
   * 主繪製
   * ===================================================================== */
  let current = null;
  function render(keepScroll) {
    const y = window.scrollY;
    clearCharts();
    const mod = MODS.find(m => m.id === G.tab);
    const out = mod.fn();
    current = { mod, out };
    renderTicker(); renderTabs(); renderOverview();
    const fi = fetchInfo(mod.id), fc = $("#buildChip");
    if (fc) { fc.hidden = !fi; fc.textContent = fi ? fi.text : ""; fc.title = fi ? fi.tip : ""; }
    $("#scopeChip").textContent = mod.college ? `🛡 本模組套用學院篩選：${scopeName()}` : "🌐 本模組為全校口徑（不套用學院篩選）";
    $("#moduleControls").innerHTML = out.controls || "";
    $("#steps").innerHTML = `<span class="head">本頁操作 3 步驟（點選任一步驟直接定位）：</span>` + out.steps.map((s, i) => `<button class="step" data-i="${i}"><i>${i + 1}</i>${s[0]}</button>`).join("");
    $("#insights").innerHTML = out.insights.map(c => `<div class="insight ${c.tone}"><div class="top"><span>${c.label}</span><span>${c.tag}</span></div><div class="val">${c.val}</div><div class="desc">${c.desc}</div></div>`).join("");
    $("#module").innerHTML = out.body;
    document.querySelectorAll("#steps .step").forEach(b => b.onclick = () => highlight(out.steps[+b.dataset.i][1]));
    document.querySelectorAll("#moduleControls [data-k]").forEach(el => el.addEventListener("change", () => {
      const k = el.dataset.k;
      if (k === "target") setTarget(mod.target, parseFloat(el.value));
      else { M[mod.id] = M[mod.id] || {}; M[mod.id][k] = (k !== "q" && el.value !== "" && !isNaN(el.value)) ? +el.value : el.value; }
      render(true);
    }));
    out.after && out.after();
    if (keepScroll) window.scrollTo(0, y);
  }

  function highlight(selector) {
    document.querySelectorAll(".tour-hl").forEach(e => e.classList.remove("tour-hl"));
    const el = document.querySelector(selector); if (!el) return;
    el.classList.add("tour-hl");
    const top = el.getBoundingClientRect().top + window.scrollY - ($("#stickyTop").offsetHeight || 0) - 12;
    if (!el.closest(".sticky-top")) window.scrollTo({ top, behavior: "smooth" });
    setTimeout(() => el.classList.remove("tour-hl"), 3500);
  }

  /* ---------------- 動態導覽 ---------------- */
  const tour = { i: -1 };
  function tourStep(i) {
    const steps = current.out.steps;
    if (i >= steps.length) return endTour();
    tour.i = i; highlight(steps[i][1]);
    $("#tourStep").textContent = `${current.mod.code} ${current.mod.name}｜步驟 ${i + 1} / ${steps.length}`;
    $("#tourText").textContent = steps[i][0];
    $("#tourNext").textContent = i === steps.length - 1 ? "完成" : "下一步";
    $("#tourTip").hidden = false;
  }
  function endTour() { $("#tourTip").hidden = true; tour.i = -1; document.querySelectorAll(".tour-hl").forEach(e => e.classList.remove("tour-hl")); }
  $("#btnTour").onclick = () => tourStep(0);
  $("#tourNext").onclick = () => tourStep(tour.i + 1);
  $("#tourSkip").onclick = endTour;

  /* ---------------- 工具列 ---------------- */
  $("#btnTheme").onclick = () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    try { localStorage.setItem("okrTheme", root.dataset.theme); } catch (e) { /* 忽略 */ }
    render(true);
  };
  try { const t = localStorage.getItem("okrTheme"); if (t) document.documentElement.dataset.theme = t; } catch (e) { /* 忽略 */ }

  /* ---------------- 篩選器 ---------------- */
  $("#fCollege").innerHTML = `<option value="">全校總覽（${COLLEGES.length} 學院合計）</option>` + COLLEGES.map(c => `<option value="${c}">${c}</option>`).join("");
  $("#fCollege").onchange = e => { G.college = e.target.value; render(true); };
  $("#updated").textContent = `儀表板更新時間：${String(D.meta.built).replace(/-/g, "/")}`;

  /* ---------------- 伺服器版（irsys）：登入者浮水印與匯出權限 ----------------
   * window.OKR_VIEWER 由伺服器 index.php 在登入檢查後提供；本機版與單檔版沒有，這段不會作用。 */
  const V = window.OKR_VIEWER;
  if (V && V.name) {
    const stamp = new Date().toLocaleString("zh-TW", { hour12: false });
    const wm = document.createElement("div");
    wm.className = "watermark"; wm.setAttribute("aria-hidden", "true");
    wm.innerHTML = Array.from({ length: 80 }, () => `<span>${esc(V.name)}・${esc(stamp)}・校內資料請勿外流</span>`).join("");
    document.body.appendChild(wm);
  }

  render();
})();
