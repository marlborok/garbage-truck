// 噗噗來了：打開就看附近的垃圾車幾點來（臺北市、新北市）
// 地圖上的主角是垃圾車：發光的路線、沿線的時間、照時刻表移動的卡車，和快到時聚集的人潮
"use strict";

// 每個點的 days 是週日到週六 7 個字元，1＝那天有收（臺北市週三、週日停收；新北市各點不同）
const SHOW = 15;                         // 列表顯示幾個最近的點
const DEFAULT = [25.0478, 121.5170];     // 台北車站
const BRAND_NAME = { "711": "7-ELEVEN", fami: "全家", hilife: "萊爾富", ok: "OK mart" };
const BRAND_CHAR = { "711": "7", fami: "全", hilife: "萊", ok: "OK" };
const CROWD_COLORS = ["#ffcb3d", "#ff8a5c", "#7cc8ff", "#f2f4f6", "#b98cff", "#ff7eb6", "#4ade6b"];

// ?t=17:02 假裝現在時間；?period=day|night 指定日夜
const QS = new URLSearchParams(location.search);
const FAKE = QS.get("t");
const BOOT = Date.now();
function NOW() {
  if (!FAKE) return new Date();
  const [h, m] = FAKE.split(":").map(Number), d = new Date();
  d.setHours(h, m, 0, 0);
  return new Date(d.getTime() + (Date.now() - BOOT));
}

const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

let points = [], trips = new Map(), stores = [], logos = {};
let here = null, placeName = "", sel = null, userSel = false;

// ---------- 時間 ----------
const toMin = (hhmm) => { const [h, m] = hhmm.split(":").map(Number); return h * 60 + m; };
const nowMin = () => { const d = NOW(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };
const WEEK = "日一二三四五六";
const runs = (p, dow) => (p.days || "0110111")[dow] === "1";
const isOff = (p = sel) => !p || !runs(p, NOW().getDay());
function nextServiceDay(from, p = sel) {
  for (let k = 1; k <= 7; k++) if (runs(p, (from + k) % 7)) return k;
  return 1;
}
const dayWord = (k, dow) => (k === 1 ? "明天" : k === 2 ? "後天" : `週${WEEK[dow]}`);

function status(p) {
  const today = NOW().getDay(), off = isOff(p);
  const a = toMin(p.arrive), l = toMin(p.leave || p.arrive), n = Math.floor(nowMin());
  if (!off && n >= a && n <= l) return { cls: "here", badge: "車在這裡", sort: -1, min: 0 };
  if (!off && n < a) {
    const d = a - n;
    const txt = d < 60 ? `${d} 分後` : `${Math.floor(d / 60)} 小時 ${d % 60} 分後`;
    return { cls: d <= 15 ? "soon" : "", badge: txt, sort: d, min: d };
  }
  const k = nextServiceDay(today, p);
  return { cls: "done", badge: `${dayWord(k, (today + k) % 7)} ${p.arrive}`, sort: 9999 + a, min: null, next: dayWord(k, (today + k) % 7) };
}

// ---------- 距離與方位 ----------
function dist(a, b) {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b[0] - a[0]) * r, dLng = (b[1] - a[1]) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a[0] * r) * Math.cos(b[0] * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
}
const bearing = (a, b) => (Math.atan2((b[1] - a[1]) * Math.cos(a[0] * Math.PI / 180), b[0] - a[0]) * 180) / Math.PI;
const fmtDist = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1)} km`);
const walk = (m) => Math.max(1, Math.round(m / 70));
const tripKey = (p) => `${p.route}|${p.trip}|${p.plate}`;

// 照時刻表推算卡車位置：停站時在站上，兩站之間依時間內插
function truckAt(visits, n) {
  const v = visits, last = v.length - 1;
  const ll = (i) => [v[i].lat, v[i].lng];
  const head = (i) => (i > 0 ? bearing(ll(i - 1), ll(i)) : v.length > 1 ? bearing(ll(0), ll(1)) : 0);
  if (n < v[0].a) return { pos: ll(0), heading: head(0), idx: 0, state: "wait" };
  if (n > v[last].l) return { pos: ll(last), heading: head(last), idx: last, state: "end" };
  for (let i = 0; i <= last; i++) {
    if (n >= v[i].a && n <= v[i].l) return { pos: ll(i), heading: head(i), idx: i, state: "parked" };
    if (i < last && n > v[i].l && n < v[i + 1].a) {
      const f = (n - v[i].l) / (v[i + 1].a - v[i].l);
      return {
        pos: [v[i].lat + (v[i + 1].lat - v[i].lat) * f, v[i].lng + (v[i + 1].lng - v[i].lng) * f],
        heading: bearing(ll(i), ll(i + 1)), idx: i + f, state: "moving",
      };
    }
  }
  return { pos: ll(last), heading: head(last), idx: last, state: "end" };
}

// ---------- 地圖 ----------
const day = QS.get("period") ? QS.get("period") === "day" : (() => { const h = NOW().getHours(); return h >= 6 && h < 17; })();
document.documentElement.classList.toggle("day", day);
const map = L.map("map", { zoomControl: false, attributionControl: true }).setView(DEFAULT, 16);
// OpenStreetMap 圖磚；深色模式用 CSS 濾鏡把它調暗（CARTO 的免費圖磚現在要 API 金鑰）
L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 19, className: "basemap", attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);
map.createPane("route").style.zIndex = 410;
map.createPane("crowd").style.zIndex = 615;
map.createPane("truck").style.zIndex = 660;
map.createPane("mine").style.zIndex = 650;
const storeLayer = L.layerGroup().addTo(map);
const routeLayer = L.layerGroup().addTo(map);
const pillLayer = L.layerGroup().addTo(map);
const crowdLayer = L.layerGroup().addTo(map);
const truckLayer = L.layerGroup().addTo(map);
let meMarker = null, mineMarker = null, mainTruck = null, otherTrucks = [];

const icon = (html, cls = "") => L.divIcon({ className: cls, html, iconSize: [0, 0] });

// 俯視的垃圾車（車頭朝上，再依行進方向旋轉）
// 立體感來自漸層：車斗是圓弧頂（左右暗、中間亮），車頭有擋風玻璃反光，輪胎露在車身外
const TRUCK_SVG = `<svg viewBox="0 0 36 60" xmlns="http://www.w3.org/2000/svg">
  <defs>
    <linearGradient id="tkBody" x1="0" x2="1"><stop offset="0" stop-color="#b98200"/><stop offset=".22" stop-color="#f6be1a"/><stop offset=".5" stop-color="#ffe27a"/><stop offset=".78" stop-color="#f6be1a"/><stop offset="1" stop-color="#a87400"/></linearGradient>
    <linearGradient id="tkCab" x1="0" x2="1"><stop offset="0" stop-color="#c98f00"/><stop offset=".5" stop-color="#ffd84a"/><stop offset="1" stop-color="#b88300"/></linearGradient>
    <linearGradient id="tkGlass" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#9fd3ff"/><stop offset=".45" stop-color="#2a3a4c"/><stop offset="1" stop-color="#141c26"/></linearGradient>
    <linearGradient id="tkRear" y1="0" y2="1"><stop offset="0" stop-color="#6b5a3a"/><stop offset="1" stop-color="#2b241a"/></linearGradient>
  </defs>
  <ellipse cx="19.5" cy="33" rx="15" ry="27" fill="rgba(0,0,0,.35)"/>
  <g fill="#15181c"><rect x="2" y="9" width="4" height="8" rx="1.5"/><rect x="30" y="9" width="4" height="8" rx="1.5"/><rect x="2" y="36" width="4" height="9" rx="1.5"/><rect x="30" y="36" width="4" height="9" rx="1.5"/><rect x="2" y="46" width="4" height="9" rx="1.5"/><rect x="30" y="46" width="4" height="9" rx="1.5"/></g>
  <rect x="5" y="19" width="26" height="34" rx="6" fill="url(#tkBody)" stroke="#5c4200" stroke-width="1"/>
  <g stroke="#a87400" stroke-opacity=".55" stroke-width="1.2" fill="none"><path d="M6 25 Q18 22.5 30 25"/><path d="M6 31 Q18 28.5 30 31"/><path d="M6 37 Q18 34.5 30 37"/><path d="M6 43 Q18 40.5 30 43"/></g>
  <rect x="15" y="20" width="6" height="31" rx="3" fill="#fff6c8" opacity=".35"/>
  <rect x="6" y="51" width="24" height="7" rx="2.5" fill="url(#tkRear)" stroke="#1d1d1d" stroke-width=".8"/>
  <rect x="8" y="52.5" width="20" height="2" rx="1" fill="#000" opacity=".45"/>
  <rect x="5" y="2" width="26" height="17" rx="5" fill="url(#tkCab)" stroke="#5c4200" stroke-width="1"/>
  <path d="M8 4.5 Q18 2.5 28 4.5 L27 10 Q18 9 9 10 Z" fill="url(#tkGlass)"/>
  <path d="M10 5 L14 5 L11.5 9 L9.5 9.2 Z" fill="#fff" opacity=".55"/>
  <rect x="9" y="12" width="18" height="5" rx="2" fill="#ffe680" opacity=".6"/>
  <rect class="lamp" x="13" y="14" width="10" height="2.6" rx="1.3" fill="#ff8a1f" stroke="#7a3500" stroke-width=".5"/>
  <circle cx="8" cy="2.6" r="1.8" fill="#fffbe0"/><circle cx="28" cy="2.6" r="1.8" fill="#fffbe0"/>
  <rect x="1.5" y="11" width="3" height="2" rx="1" fill="#2b2b2b"/><rect x="31.5" y="11" width="3" height="2" rx="1" fill="#2b2b2b"/>
  <circle cx="9" cy="56.5" r="1.2" fill="#ff3b30"/><circle cx="27" cy="56.5" r="1.2" fill="#ff3b30"/>
</svg>`;
const BAR_TRUCK = `<img src="icons/truck-iso.png" alt="" style="transform:scaleX(-1)">`;

// 等角立體的垃圾車（icons/truck-iso.png，車頭朝左下）；往東開時左右翻轉成車頭朝右
function truckIcon(heading, parked, small) {
  const right = heading > 0 && heading < 180;
  return icon(`<div class="truck iso ${right ? "flip" : ""} ${parked ? "parked" : ""} ${small ? "small" : ""}"><img src="icons/truck-iso.png" alt=""><span class="beacon"></span></div>`);
}

// ---------- 畫面：列表 ----------
let shown = [];
// 今天這一站收什麼：一般垃圾、資源回收、廚餘
function renderToday() {
  const d = NOW().getDay(), box = $("today");
  if (!sel) { box.textContent = ""; return; }
  if (isOff()) {
    const k = nextServiceDay(d);
    box.className = "today off";
    box.textContent = `今天週${WEEK[d]}這裡停收，${dayWord(k, (d + k) % 7)}恢復`;
    return;
  }
  box.className = "today";
  const kinds = [["一般", sel.days, "#ff5a4f"], ["回收", sel.recycle, "#4ade6b"], ["廚餘", sel.food, "#3d8bff"]];
  box.innerHTML = `今天週${WEEK[d]}收：` + kinds.map(([n, s, c]) =>
    `<span class="kind ${(s || "0000000")[d] === "1" ? "" : "no"}"><i style="background:${c}"></i>${n}</span>`).join("")
    + (sel.city === "臺北市" ? `<span class="muted">・臺北市週三、週日停收</span>` : "");
}

function render() {
  if (!here || !index) return;
  shown = points
    .map((p) => ({ p, d: dist(here, [p.lat, p.lng]) }))
    .sort((a, b) => a.d - b.d)
    .slice(0, SHOW)
    .map((x) => ({ ...x, s: status(x.p) }));
  const list = $("list");
  if (!shown.length || shown[0].d > 2000) {
    list.innerHTML = `<li class="empty">這附近沒有清運點<br>目前有臺北市、新北市的資料</li>`;
    sel = null;
    renderToday();
    drawAll();
    return;
  }
  const order = [...shown].sort((a, b) => a.s.sort - b.s.sort || a.d - b.d);
  if (!userSel || !sel) sel = (order.find((x) => x.s.cls !== "done") || order[0]).p;
  renderToday();
  list.innerHTML = order.map((x) => `
    <li class="row ${x.s.cls} ${x.p === sel ? "sel" : ""}" data-i="${shown.indexOf(x)}">
      <span class="time">${x.p.arrive}</span>
      <span class="info"><b>${esc(x.p.addr)}</b><small>${fmtDist(x.d)}・步行 ${walk(x.d)} 分・${esc(x.p.route)} ${esc(x.p.trip)}</small></span>
      <span class="chip">${esc(x.s.badge)}</span>
    </li>`).join("");
  list.querySelectorAll(".row").forEach((el) => el.addEventListener("click", () => {
    choosePoint(shown[+el.dataset.i].p);
    if (innerWidth < 900) $("sheet").classList.remove("open");
  }));
  drawAll();
}

function choosePoint(p, fit = true) {
  sel = p; userSel = true;
  render();
  if (fit) fitView();
}

// ---------- 畫面：地圖上的路線、卡車、人潮 ----------
let tripView = null;   // { visits, selIdx }
function drawAll() {
  routeLayer.clearLayers(); pillLayer.clearLayers(); crowdLayer.clearLayers(); truckLayer.clearLayers();
  mineMarker = mainTruck = null; otherTrucks = [];
  tripView = null;
  if (!sel) { renderEta(); return; }
  const visits = trips.get(tripKey(sel));
  const selIdx = visits.indexOf(sel);
  tripView = { visits, selIdx };

  // 你等車的那一站
  mineMarker = L.marker([sel.lat, sel.lng], { pane: "mine", icon: icon(""), interactive: false }).addTo(routeLayer);
  // 主角卡車
  mainTruck = L.marker([sel.lat, sel.lng], { pane: "truck", icon: icon(""), interactive: false }).addTo(truckLayer);
  // 附近其他正在跑的車（小一點、淡一點）
  const n = nowMin();
  {
    const seen = new Set([tripKey(sel)]);
    for (const x of shown) {
      const k = tripKey(x.p);
      if (seen.has(k)) continue;
      seen.add(k);
      const v = trips.get(k);
      if (isOff(v[0]) || n < v[0].a - 5 || n > v.at(-1).l) continue;
      otherTrucks.push({ v, m: L.marker([x.p.lat, x.p.lng], { pane: "truck", icon: icon(""), interactive: false }).addTo(truckLayer) });
    }
  }
  tick(true);
}

// 每秒更新：卡車位置、走過的路線變灰、時間膠囊、人潮
let lastIdx = null, lastMin = null;
function tick(force = false) {
  if (!tripView) { renderEta(); return; }
  const { visits, selIdx } = tripView, n = isOff() ? -1 : nowMin();
  const t = isOff() ? { pos: [visits[0].lat, visits[0].lng], heading: 0, idx: 0, state: "wait" } : truckAt(visits, n);
  mainTruck.setLatLng(t.pos);
  if (curLine) { const end = curLine.getLatLngs()[1]; curLine.setLatLngs([t.pos, end]); curGlow.setLatLngs([t.pos, end]); }
  mainTruck.setIcon(truckIcon(t.heading, t.state === "parked", false));
  for (const o of otherTrucks) {
    const u = truckAt(o.v, n);
    o.m.setLatLng(u.pos); o.m.setIcon(truckIcon(u.heading, u.state === "parked", true));
  }
  const step = `${nextIdx(t, visits.length - 1)}|${t.state}`;   // 換站時才重畫路線與人潮
  if (force || step !== lastIdx) { lastIdx = step; drawRoute(t); }
  if (force || Math.floor(n) !== lastMin) { lastMin = Math.floor(n); drawCrowds(n); }   // 人潮每分鐘更新
  renderEta(t);
}

// 綠線上每隔一段放一個箭頭，亮度依序往前傳，看起來像往前流動（縮放時重算間距）
function drawArrows(lls) {
  const pts = lls.map((p) => map.latLngToLayerPoint(p)), GAP = 30, MAX = 160;
  let carry = GAP / 2, k = 0;
  for (let i = 1; i < pts.length && k < MAX; i++) {
    const a = pts[i - 1], b = pts[i], len = a.distanceTo(b);
    const ang = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
    for (let d = carry; d < len && k < MAX; d += GAP, k++) {
      const ll = map.layerPointToLatLng([a.x + (b.x - a.x) * d / len, a.y + (b.y - a.y) * d / len]);
      L.marker(ll, { pane: "route", interactive: false, keyboard: false,
        icon: icon(`<div class="arrow" style="transform:rotate(${ang.toFixed(1)}deg)"><i style="animation-delay:${(k * 0.12).toFixed(2)}s"></i></div>`) }).addTo(routeLayer);
    }
    carry = (carry - len) % GAP; if (carry < 0) carry += GAP;
  }
}

// 路線分三段：開過的不畫；卡車到下一站＝行進中（流動虛線，每秒跟著卡車更新）；
// 下一站到你這站＝發光綠線；你這站之後＝淡綠線
let curLine = null, curGlow = null;
function nextIdx(t, last) { return t.state === "wait" ? 0 : t.state === "end" ? last + 1 : Math.floor(t.idx) + 1; }
function drawRoute(t) {
  const { visits, selIdx } = tripView;
  routeLayer.eachLayer((l) => { if (l !== mineMarker) routeLayer.removeLayer(l); });
  pillLayer.clearLayers();
  curLine = curGlow = null;
  const ll = visits.map((v) => [v.lat, v.lng]), last = ll.length - 1, nxt = nextIdx(t, last);
  const opt = { pane: "route", lineJoin: "round", lineCap: "round", interactive: false };
  const green = getComputedStyle(document.documentElement).getPropertyValue("--green").trim();
  const after = ll.slice(Math.max(nxt, selIdx));
  if (after.length > 1) L.polyline(after, { ...opt, color: green, weight: 5, opacity: 0.28 }).addTo(routeLayer);
  const ahead = ll.slice(nxt, selIdx + 1);
  if (ahead.length > 1) {
    L.polyline(ahead, { ...opt, color: green, weight: 20, opacity: 0.2, className: "breath" }).addTo(routeLayer);
    L.polyline(ahead, { ...opt, color: green, weight: 7, opacity: 1, className: "glow" }).addTo(routeLayer);
    drawArrows(ahead);
  }
  if (t.state !== "wait" && nxt <= last) {
    const seg = [t.pos, ll[nxt]];
    curGlow = L.polyline(seg, { ...opt, color: "#ffcb3d", weight: 16, opacity: 0.22 }).addTo(routeLayer);
    curLine = L.polyline(seg, { ...opt, color: "#ffe27a", weight: 6, opacity: 1, className: "flow" }).addTo(routeLayer);
  }
  // 沿線的站點與時間膠囊：畫面上太擠的就省略
  const placed = [];
  const mineP = map.latLngToLayerPoint([sel.lat, sel.lng]);
  visits.forEach((v, i) => {
    if (i === selIdx || i < nxt) return;   // 開過的站不畫
    const isPast = false;
    L.marker([v.lat, v.lng], { pane: "route", icon: icon(`<div class="stopdot ${isPast ? "past" : ""}"></div>`), interactive: false }).addTo(pillLayer);
    const pt = map.latLngToLayerPoint([v.lat, v.lng]);
    if (pt.distanceTo(mineP) < 70 || placed.some((q) => q.distanceTo(pt) < 64)) return;
    placed.push(pt);
    const side = i % 2 ? 1 : -1;
    const m = L.marker([v.lat, v.lng], {
      icon: icon(`<span class="pill ${isPast ? "past" : ""}" style="margin-left:${side * 44}px">${v.arrive}</span>`),
      keyboard: false,
    }).addTo(pillLayer);
    m.on("click", () => choosePoint(v, false));
  });
  // 我的站：綠色圓圈＋黃色泡泡
  mineMarker.setIcon(icon(`<div class="mine"><div class="ring">🗑️</div><div class="bubble">🔔 ${sel.arrive}</div></div>`));
}

// 正在收的站：一般垃圾袋（今天收一般垃圾）、藍色回收桶（今天收回收）、綠色廚餘桶（今天收廚餘）、排隊的人
// 位置是相對站點的像素，圖片底部中央對齊；卡車停在站上，所以東西擺在外圈
function collectScene(v) {
  const d = NOW().getDay(), has = (s) => (s || "0000000")[d] === "1";
  const items = [];
  if (has(v.days)) items.push(["bag-black", -44, 22, 18], ["bag-beige", -30, 30, 17], ["person-bag", -58, 6, 28], ["person-bag", 6, 40, 27]);
  if (has(v.recycle)) items.push(["bin-recycle", 40, 18, 24]);
  if (has(v.food)) items.push(["bin-food", 56, 28, 23], ["person-bucket", 66, 2, 27]);
  return `<div class="scene">${items.map(([n, x, y, h], i) =>
    `<img src="icons/props/${n}.png" alt="" style="left:${x}px;top:${y}px;height:${h}px;animation-delay:${i * 0.08}s">`).join("")}</div>`;
}

// 人潮：卡車 15 分鐘內會到的站，開始有人拿垃圾出來等；車越近人越多，車在時最多
function drawCrowds(n) {
  crowdLayer.clearLayers();
  if (!tripView || isOff()) return;
  const { visits } = tripView;
  visits.forEach((v, i) => {
    let k = 0;
    if (n >= v.a && n <= v.l) {   // 車正在這站收：擺出今天收的垃圾和拿著垃圾的人
      L.marker([v.lat, v.lng], { pane: "crowd", icon: icon(collectScene(v)), interactive: false }).addTo(crowdLayer);
      return;
    }
    else if (n < v.a && v.a - n <= 15) k = Math.max(1, Math.round(8 * (1 - (v.a - n) / 15)));
    else if (n > v.l && n - v.l < 2) k = 2;
    if (!k) return;
    let seed = Math.round(v.lat * 1e5) ^ Math.round(v.lng * 1e5);
    const rnd = () => ((seed = (seed * 16807) % 2147483647) & 0xffff) / 0xffff;
    let html = "";
    for (let j = 0; j < k; j++) {
      const a = rnd() * Math.PI * 2, r = (v === sel ? 32 : 14) + rnd() * 16;
      html += `<i style="left:${Math.cos(a) * r}px;top:${Math.sin(a) * r}px;background:${CROWD_COLORS[Math.floor(rnd() * CROWD_COLORS.length)]};animation-delay:${(rnd() * 1.6).toFixed(2)}s"></i>`;
    }
    L.marker([v.lat, v.lng], { pane: "crowd", icon: icon(`<div class="crowd">${html}</div>`), interactive: false }).addTo(crowdLayer);
  });
}

// ---------- 底部卡片 ----------
function renderEta(t) {
  const eta = $("eta");
  if (!sel) {
    eta.className = "eta done";
    $("etaBig").textContent = "—";
    $("etaUnit").textContent = here ? "附近沒有資料" : "定位中…";
    $("etaSub").textContent = placeName ? `${placeName} 附近沒有資料，目前有臺北市、新北市` : "";
    $("bar").style.visibility = "hidden";
    return;
  }
  $("bar").style.visibility = "";
  const s = status(sel), d = dist(here, [sel.lat, sel.lng]);
  eta.className = `eta ${s.cls}`;
  if (s.cls === "here") { $("etaBig").textContent = "到了"; $("etaUnit").textContent = "車在這裡，快出門"; }
  else if (s.cls === "done") { $("etaBig").textContent = sel.arrive; $("etaUnit").textContent = `${s.next}再來・今天收完了`; }
  else if (s.min < 60) { $("etaBig").textContent = s.min; $("etaUnit").textContent = "分後抵達"; }
  else { $("etaBig").textContent = `${Math.floor(s.min / 60)}:${String(s.min % 60).padStart(2, "0")}`; $("etaUnit").textContent = `後抵達（${sel.arrive}）`; }
  $("etaSub").innerHTML = `<b>${esc(sel.addr)}</b>・步行 ${walk(d)} 分・${esc(sel.district)} ${esc(sel.route)} ${esc(sel.trip)}`;
  // 進度條：卡車從出車到你這站
  let f = 0;
  if (t && tripView) f = t.state === "wait" ? 0 : Math.min(1, t.idx / Math.max(1, tripView.selIdx));
  if (s.cls === "here" || s.cls === "done") f = 1;
  const pct = `calc(${(f * 100).toFixed(1)}% - ${f * 28}px)`;
  $("barFill").style.width = pct;
  $("barTruck").style.left = pct;
}
$("barTruck").innerHTML = BAR_TRUCK;

// 鏡頭：把你、你的站和卡車都框進畫面（底部留給卡片）
function fitView() {
  if (!here) return;
  const pts = [here];
  if (sel) {
    pts.push([sel.lat, sel.lng]);
    if (mainTruck && dist([sel.lat, sel.lng], [mainTruck.getLatLng().lat, mainTruck.getLatLng().lng]) < 1500) pts.push(mainTruck.getLatLng());
  }
  const wide = innerWidth >= 900;
  const pb = wide ? 40 : $("sheet").offsetHeight + 30;
  map.fitBounds(L.latLngBounds(pts), { paddingTopLeft: [40, 90], paddingBottomRight: [wide ? 440 : 40, pb], maxZoom: 17, animate: false });
}

// ---------- 超商 ----------
function drawStores() {
  storeLayer.clearLayers();
  if (map.getZoom() < 16 || !stores.length) return;
  // 只畫畫面中心附近的幾家，當作認路的地標，不要蓋過垃圾車
  const b = map.getBounds(), c = map.getCenter(), max = map.getZoom() >= 18 ? 30 : map.getZoom() >= 17 ? 18 : 10;
  const near = stores.filter(([lat, lng]) => b.contains([lat, lng]))
    .sort((x, y) => dist([c.lat, c.lng], x) - dist([c.lat, c.lng], y)).slice(0, max);
  for (const [lat, lng, br, name] of near) {
    const inner = logos[br] ? `<img src="${logos[br]}" alt="">` : BRAND_CHAR[br];
    L.marker([lat, lng], { icon: icon(`<div class="store b${br} ${logos[br] ? "logo" : ""}" title="${esc(BRAND_NAME[br])} ${esc(name)}">${inner}</div>`), keyboard: false })
      .bindTooltip(`${BRAND_NAME[br]} ${esc(name)}`, { direction: "top", offset: [0, -12] })
      .addTo(storeLayer);
  }
}
map.on("moveend zoomend", drawStores);
map.on("zoomend", () => { if (tripView) { lastIdx = null; tick(true); } });

// ---------- 位置 ----------
async function setHere(latlng, name = "") {
  here = latlng; placeName = name;
  await ensureTiles(here);
  if (here !== latlng) return;   // 載入期間又換了位置
  if (meMarker) meMarker.setLatLng(here);
  else meMarker = L.marker(here, { icon: icon('<div class="me"></div>'), zIndexOffset: 1000, interactive: false }).addTo(map);
  userSel = false;
  map.setView(here, 17, { animate: false });
  render();
  fitView();
}
function locate() {
  if (!navigator.geolocation) { setHere(DEFAULT); return; }
  $("etaUnit").textContent = "定位中…";
  navigator.geolocation.getCurrentPosition(
    (pos) => setHere([pos.coords.latitude, pos.coords.longitude]),
    () => setHere(DEFAULT, ""),
    { enableHighAccuracy: true, timeout: 10000, maximumAge: 60000 },
  );
}
// 長按（或右鍵）地圖：把那裡當成你的位置
map.on("contextmenu", (e) => { localStorage.removeItem("pupu-place"); setHere([e.latlng.lat, e.latlng.lng]); });
$("locate").addEventListener("click", () => { localStorage.removeItem("pupu-place"); $("q").value = ""; locate(); });
$("zin").addEventListener("click", () => map.zoomIn());
$("zout").addEventListener("click", () => map.zoomOut());
$("grip").addEventListener("click", () => $("sheet").classList.toggle("open"));
setInterval(() => tick(), 1000);
setInterval(render, 30000);

// ---------- 輸入地點 ----------
// 先找台北市清運點的地址（本機資料），再用 OpenStreetMap 的地名搜尋（Nominatim）
const results = $("results");
function closeResults() { results.hidden = true; }
function showResults(items, note) {
  results.hidden = false;
  results.innerHTML = items.map((it, i) => `<li tabindex="0" data-i="${i}">${esc(it.name)}<small>${esc(it.sub)}</small></li>`).join("")
    + (note ? `<li class="note">${esc(note)}</li>` : "");
  results.querySelectorAll("li[data-i]").forEach((el) => {
    const pick = () => choosePlace(items[+el.dataset.i]);
    el.addEventListener("click", pick);
    el.addEventListener("keydown", (e) => { if (e.key === "Enter") pick(); });
  });
}
function choosePlace(it) {
  closeResults();
  $("q").value = it.name; $("q").blur();
  localStorage.setItem("pupu-place", JSON.stringify(it));
  setHere([it.lat, it.lng], it.name);
}
function localMatches(q) {
  const seen = new Set(), out = [];
  for (const p of points) {
    if (!`${p.district}${p.addr}`.includes(q) || seen.has(p.addr)) continue;
    seen.add(p.addr);
    out.push({ name: p.addr, sub: `${p.city}${p.district}・清運點 ${p.arrive}`, lat: p.lat, lng: p.lng });
    if (out.length >= 5) break;
  }
  return out;
}
let searchSeq = 0;
$("search").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("q").value.trim();
  if (!q) { closeResults(); return; }
  const seq = ++searchSeq, local = localMatches(q);
  showResults(local, "搜尋中…");
  try {
    const url = "https://nominatim.openstreetmap.org/search?format=jsonv2&limit=6&countrycodes=tw&accept-language=zh-TW&q=" + encodeURIComponent(q);
    const j = await (await fetch(url, { headers: { Accept: "application/json" } })).json();
    if (seq !== searchSeq) return;
    const osm = j.map((x) => {
      const parts = x.display_name.split(",").map((s) => s.trim());
      return { name: x.name || parts[0], sub: parts.slice(1, 4).reverse().join(" "), lat: +x.lat, lng: +x.lon };
    });
    const all = [...osm, ...local];
    showResults(all, all.length ? "" : "找不到這個地點，換個說法試試，例如加上區名");
  } catch {
    if (seq === searchSeq) showResults(local, "地名搜尋連不上，只顯示清運點地址");
  }
});
$("q").addEventListener("input", () => { if (!$("q").value.trim()) closeResults(); });

// ---------- 載入資料 ----------
// ---------- 載入資料：清運點依地圖切成約 4 公里的格子，只載入你附近的幾格 ----------
let index = null;
const loadedTiles = new Map();   // 格子名稱 → Promise
function addPoints(j) {
  const f = j.fields, fresh = new Map();
  for (const row of j.points) {
    const p = Object.fromEntries(f.map((k, i) => [k, row[i]]));
    if (!p.arrive) continue;
    const k = tripKey(p);
    if (trips.has(k)) continue;              // 同一趟車可能出現在好幾格，只收一次
    if (!fresh.has(k)) fresh.set(k, []);
    p.a = toMin(p.arrive); p.l = toMin(p.leave || p.arrive);
    fresh.get(k).push(p);
  }
  for (const [k, v] of fresh) { v.sort((a, b) => a.a - b.a); trips.set(k, v); points.push(...v); }
}
function ensureTiles([lat, lng], pad = 0.018) {   // 約 2 公里內的格子
  const T = index.tile, need = [];
  for (let a = Math.floor((lat - pad) / T); a <= Math.floor((lat + pad) / T); a++)
    for (let b = Math.floor((lng - pad) / T); b <= Math.floor((lng + pad) / T); b++) {
      const k = `${a}_${b}`;
      if (!index.set.has(k)) continue;
      if (!loadedTiles.has(k)) loadedTiles.set(k, fetch(`data/tiles/${k}.json`).then((r) => r.json()).then(addPoints).catch((e) => { loadedTiles.delete(k); console.error(e); }));
      need.push(loadedTiles.get(k));
    }
  return Promise.all(need);
}

fetch("data/index.json")
  .then((r) => r.json())
  .then((j) => {
    index = { ...j, set: new Set(j.tiles) };
    $("updated").textContent = `資料日期 ${j.updated}`;
    const saved = JSON.parse(localStorage.getItem("pupu-place") || "null");
    const q = QS.get("q");
    if (q) { $("q").value = q; $("search").requestSubmit(); setHere(DEFAULT); }
    else if (saved) { $("q").value = saved.name; setHere([saved.lat, saved.lng], saved.name); }
    else locate();
  })
  .catch((e) => { console.error(e); $("etaUnit").textContent = "資料載入失敗，請稍後再試"; });

fetch("data/stores.json").then((r) => r.json()).then((j) => { stores = j.stores; drawStores(); }).catch(() => {});
// 商標圖檔（icons/brands/*.svg）有放才用，沒有就用品牌色＋字
for (const b of Object.keys(BRAND_NAME)) {
  const img = new Image();
  img.onload = () => { logos[b] = img.src; drawStores(); };
  img.src = `icons/brands/${b}.svg`;
}

if ("serviceWorker" in navigator) navigator.serviceWorker.register("sw.js");
