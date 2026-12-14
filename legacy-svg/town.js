// 附近小鎮：把住處附近的清運點畫成 2.5D 小鎮，卡車照時刻表在路線上開
// 台北沒有公開的即時 GPS，卡車位置是「照排定時間推算」的預估位置
(() => {
  const { INK, P, poly, box, truckBody, person } = ICONS.iso;
  const RADIUS = 320;      // 公尺，小鎮範圍
  const M = 10;            // 1 個世界單位 = 10 公尺
  const RW = RADIUS / M;   // 世界座標半徑
  const MERGE = 14;        // 公尺內的清運點併成同一站
  const COLORS = ["#FF6B78", "#4DA3FF", "#B07CFF", "#FF9F43", "#2BB673", "#E056B5", "#1FB5C4", "#C9A227"];
  const NO_SERVICE_DAYS = [0, 3];

  let svg, trips = null, view = null, center = null, opt = {};
  let vb = { x: 0, y: 0, w: 0, h: 0 }, base = null;

  // ---------- 座標：經緯度 → 公尺（東、北）→ 世界（等角，北朝畫面上方） ----------
  function toWorld(lat, lng) {
    const n = (lat - center[0]) * 111320;
    const e = (lng - center[1]) * 111320 * Math.cos(center[0] * Math.PI / 180);
    const s = Math.SQRT1_2 / M;
    return [(e - n) * s, (-e - n) * s];
  }
  const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
  const nowMinF = () => { const d = NOW(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };

  // 同一條路線、同一車次＝一台車今天依序經過的點
  function buildTrips(points) {
    const map = new Map();
    for (const p of points) {
      const k = `${p.route}|${p.trip}|${p.plate}`;
      if (!map.has(k)) map.set(k, []);
      map.get(k).push(p);
    }
    for (const v of map.values()) v.sort((a, b) => toMin(a.arrive) - toMin(b.arrive));
    return map;
  }

  // 簡單的可重現亂數，讓同一個地方每次長得一樣
  function rng(seed) {
    let s = seed >>> 0 || 1;
    return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
  }

  // ---------- 建立附近的資料 ----------
  function prepare() {
    const near = opt.points.filter((p) => Math.abs(p.lat - center[0]) < 0.006 && Math.abs(p.lng - center[1]) < 0.007)
      .map((p) => ({ p, w: toWorld(p.lat, p.lng) }))
      .filter(({ w }) => Math.hypot(w[0], w[1]) <= RW);

    // 合併成站牌
    const stops = [];
    for (const { p, w } of near) {
      let s = stops.find((t) => Math.hypot(t.w[0] - w[0], t.w[1] - w[1]) * M < MERGE);
      if (!s) { s = { w, visits: [], key: `${p.lat},${p.lng}` }; stops.push(s); }
      s.visits.push(p);
    }
    for (const s of stops) s.visits.sort((a, b) => toMin(a.arrive) - toMin(b.arrive));

    // 經過附近的車次與其路線
    const keys = [...new Set(near.map(({ p }) => `${p.route}|${p.trip}|${p.plate}`))];
    const routeColor = new Map();
    const routes = keys.map((k) => {
      const r = k.split("|")[0];
      if (!routeColor.has(r)) routeColor.set(r, COLORS[routeColor.size % COLORS.length]);
      const list = trips.get(k);
      return { key: k, name: r, color: routeColor.get(r), list, pts: list.map((p) => toWorld(p.lat, p.lng)) };
    });
    return { stops, routes };
  }

  // ---------- 畫小鎮 ----------
  const segDist = (p, a, b) => {
    const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
    const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
    return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
  };

  // 站牌的狀態＝這一站最近要來的那一班
  function stopState(s) {
    return s.visits.map((v) => ({ v, st: opt.status(v) })).sort((a, b) => a.st.sort - b.st.sort)[0];
  }

  function scaled(x, y, k, inner) {
    const [px, py] = P(x, y, 0);
    return `<g transform="translate(${px} ${py}) scale(${k}) translate(${-px} ${-py})">${inner}</g>`;
  }

  function draw() {
    const { stops, routes } = view;
    const items = []; // { d: 深度, s: svg }
    let g = "";

    // 地面（圓角草地）
    const ground = [P(-RW, -RW, 0), P(RW, -RW, 0), P(RW, RW, 0), P(-RW, RW, 0)];
    g += `<defs><clipPath id="town-clip"><polygon points="${ground.map((p) => p.join(",")).join(" ")}"/></clipPath></defs>`;
    g += poly("#BFE8B0", ...ground);
    g += `<polygon points="${[P(-RW, RW, 0), P(RW, RW, 0), P(RW, RW, -1.2), P(-RW, RW, -1.2)].map((p) => p.join(",")).join(" ")}" fill="#C98C6B" stroke="${INK}" stroke-width="2"/>`;
    g += `<polygon points="${[P(RW, -RW, 0), P(RW, RW, 0), P(RW, RW, -1.2), P(RW, -RW, -1.2)].map((p) => p.join(",")).join(" ")}" fill="#B37A5B" stroke="${INK}" stroke-width="2"/>`;

    // 路線：先畫一層路面，再畫彩色虛線
    let roads = "", lines = "";
    for (const r of routes) {
      const d = "M" + r.pts.map((w) => P(w[0], w[1], 0).map((n) => n.toFixed(1)).join(" ")).join("L");
      roads += `<path d="${d}" fill="none" stroke="#F4E9CF" stroke-width="16" stroke-linecap="round" stroke-linejoin="round"/>`;
      lines += `<path d="${d}" fill="none" stroke="${r.color}" stroke-width="3.5" stroke-dasharray="7 6" stroke-linecap="round" stroke-linejoin="round" opacity=".85"/>`;
    }
    g += `<g clip-path="url(#town-clip)"><g>${roads}</g><g>${lines}</g></g>`;

    // 你家（正中間）
    items.push({ d: 0, s: home() });

    // 站牌
    for (const s of stops) {
      const { v: nextVisit, st } = stopState(s);
      s.state = st;
      const [x, y] = s.w;
      const color = routes.find((r) => r.name === s.visits[0].route)?.color || "#7BD389";
      let o = "";
      // 排隊的人：快來了 2 人、車在 4 人
      const n = st.cls === "here" ? 4 : st.cls === "soon" ? 2 : 0;
      for (let i = n - 1; i >= 0; i--) o += scaled(x + 0.6 + i * 0.9, y - 0.9, 0.42, person(x + 0.6 + i * 0.9, y - 0.9, i + Math.abs(Math.round(x * 7))));
      o += box(x - 0.15, y - 0.15, 0, 0.3, 0.3, 3.2, ["#5B6770", "#4A555D", "#3D474E"]);
      const [fx, fy] = P(x, y, 3.2);
      const next = st.cls === "done" ? "收完" : nextVisit.arrive;
      const tagBg = { here: "#FF9AA2", soon: "#FFD84D", done: "#E5E0D8" }[st.cls] || "#fff";
      o += `<g class="stop ${st.cls}" data-key="${s.key}">` +
        `<circle cx="${fx}" cy="${fy - 4}" r="6" fill="${color}" stroke="${INK}" stroke-width="2"/>` +
        `<rect x="${fx - 19}" y="${fy - 27}" width="38" height="15" rx="7.5" fill="${tagBg}" stroke="${INK}" stroke-width="2"/>` +
        `<text x="${fx}" y="${fy - 16}" text-anchor="middle" font-size="10" font-weight="700" fill="${INK}">${next}</text>` +
        `<circle class="hit" cx="${fx}" cy="${fy - 10}" r="18" fill="transparent"/></g>`;
      items.push({ d: x + y, s: o });
    }

    // 裝飾：避開路線與站牌的空地，放房子與樹
    const avoid = (w, r) => Math.hypot(w[0], w[1]) < 4 ||
      stops.some((s) => Math.hypot(s.w[0] - w[0], s.w[1] - w[1]) < r) ||
      routes.some((rt) => rt.pts.some((a, i) => i && segDist(w, rt.pts[i - 1], a) < r));
    const rand = rng(Math.round(center[0] * 1e4) * 31 + Math.round(center[1] * 1e4));
    const ROOF = ["#FF9AA2", "#4DA3FF", "#FFB38A", "#B07CFF", "#7BD389"];
    for (let gx = -RW + 2; gx < RW - 1; gx += 5) {
      for (let gy = -RW + 2; gy < RW - 1; gy += 5) {
        const w = [gx + (rand() - 0.5) * 1.5, gy + (rand() - 0.5) * 1.5];
        const roll = rand();
        if (avoid(w, 3.2) || roll > 0.42) continue;
        if (roll < 0.22) {
          const h = 1.6 + rand() * 1.8, roof = ROOF[Math.floor(rand() * ROOF.length)];
          items.push({ d: w[0] + w[1], s: house(w[0] - 1.2, w[1] - 1.2, 2.4, 2.4, h, roof) });
        } else {
          items.push({ d: w[0] + w[1], s: tree(w[0], w[1], 0.8 + rand() * 0.5) });
        }
      }
    }

    items.sort((a, b) => a.d - b.d);
    g += items.map((i) => i.s).join("");
    g += `<g id="town-trucks"></g>`;
    svg.innerHTML = g;

    svg.querySelectorAll(".stop").forEach((el) => el.addEventListener("click", (e) => {
      e.stopPropagation();
      opt.onStop && opt.onStop(el.dataset.key);
    }));
  }

  function house(x, y, w, d, h, roof) {
    let s = box(x, y, 0, w, d, h, ["#FFF8E7", "#FFE9DC", "#F7D3C4"]);
    s += box(x - 0.15, y - 0.15, h, w + 0.3, d + 0.3, 0.5, [roof, roof, roof]);
    const [a, b] = P(x + w * 0.5, y + d, h * 0.55);
    s += `<rect class="win" x="${a - 3}" y="${b - 3}" width="6" height="5" rx="1" fill="#BDE7FF" stroke="${INK}" stroke-width="1.5"/>`;
    return s;
  }
  function tree(x, y, k) {
    let s = box(x - 0.1, y - 0.1, 0, 0.2, 0.2, 1.2 * k, ["#C98C6B", "#B37A5B", "#9C6A4E"]);
    const [tx, ty] = P(x, y, 2 * k);
    s += `<circle cx="${tx}" cy="${ty}" r="${7 * k}" fill="#7BD389" stroke="${INK}" stroke-width="2"/><circle cx="${tx - 2}" cy="${ty - 2}" r="${2 * k}" fill="#A6E8B0"/>`;
    return s;
  }
  function home() {
    let s = box(-1.6, -1.6, 0, 3.2, 3.2, 3, ["#FFF8E7", "#FFE3D6", "#F7CDBE"]);
    s += poly("#FF6B78", P(-1.8, -1.8, 3), P(1.8, -1.8, 3), P(1.8, 0, 4.6), P(-1.8, 0, 4.6));
    s += poly("#E8565F", P(-1.8, 0, 4.6), P(1.8, 0, 4.6), P(1.8, 1.8, 3), P(-1.8, 1.8, 3));
    const [hx, hy] = P(0, 0, 6.2);
    s += `<g class="home-tag"><rect x="${hx - 22}" y="${hy - 16}" width="44" height="18" rx="9" fill="#4DA3FF" stroke="${INK}" stroke-width="2"/>` +
      `<text x="${hx}" y="${hy - 3}" text-anchor="middle" font-size="11" font-weight="700" fill="#fff">你在這</text></g>`;
    return s;
  }

  // ---------- 卡車：照時刻表推算現在的位置 ----------
  function truckAt(r, t) {
    const L = r.list, W = r.pts;
    for (let i = 0; i < L.length; i++) {
      const a = toMin(L[i].arrive), l = toMin(L[i].leave || L[i].arrive);
      if (t >= a && t <= l + 0.999) return { w: W[i], parked: true, dir: W[i + 1] ? [W[i + 1][0] - W[i][0], W[i + 1][1] - W[i][1]] : null };
      const n = L[i + 1];
      if (n && t > l && t < toMin(n.arrive)) {
        const k = (t - l) / (toMin(n.arrive) - l);
        const w = [W[i][0] + (W[i + 1][0] - W[i][0]) * k, W[i][1] + (W[i + 1][1] - W[i][1]) * k];
        return { w, parked: false, dir: [W[i + 1][0] - W[i][0], W[i + 1][1] - W[i][1]] };
      }
    }
    return null;
  }

  function tick() {
    if (!view || !svg) return;
    const layer = svg.querySelector("#town-trucks");
    if (!layer) return;
    const off = NO_SERVICE_DAYS.includes(NOW().getDay());
    const t = nowMinF();
    let s = "", count = 0;
    if (!off) {
      for (const r of view.routes) {
        const at = truckAt(r, t);
        if (!at || Math.hypot(at.w[0], at.w[1]) > RW + 1) continue;
        count++;
        const [px, py] = P(at.w[0], at.w[1], 0);
        // 卡車原本朝世界 +x；往畫面左邊開就左右翻轉
        const flip = at.dir && (at.dir[0] - at.dir[1]) < 0 ? -1 : 1;
        const lights = opt.period && opt.period() !== "day";
        const body = truckBody(at.parked ? "here" : "ok", lights);
        // 車身原點在車斗左後下角，先移到車身中心
        const [cx, cy] = P(8, 3, 0);
        s += `<g class="town-truck${at.parked ? " parked" : ""}" transform="translate(${px.toFixed(1)} ${py.toFixed(1)}) scale(${0.3 * flip} .3) translate(${-cx} ${-cy})">` +
          `<ellipse cx="${cx}" cy="${cy + 6}" rx="50" ry="18" fill="${INK}" opacity=".15"/>${body}</g>`;
      }
    }
    layer.innerHTML = s;
    opt.onTrucks && opt.onTrucks(count, off);
  }

  // ---------- 平移與縮放 ----------
  function setVB() { svg.setAttribute("viewBox", `${vb.x} ${vb.y} ${vb.w} ${vb.h}`); }
  function zoom(k) {
    const cx = vb.x + vb.w / 2, cy = vb.y + vb.h / 2;
    const w = Math.max(base.w * 0.35, Math.min(base.w * 1.2, vb.w * k));
    const h = w * base.h / base.w;
    vb = { x: cx - w / 2, y: cy - h / 2, w, h };
    setVB();
  }
  function reset() {
    const [l] = P(-RW, RW, 0), [r] = P(RW, -RW, 0), [, t] = P(-RW, -RW, 0), [, b] = P(RW, RW, 0);
    const w = r - l + 30, h = b - t + 60;
    base = { x: l - 15, y: t - 45, w, h };
    vb = { ...base };
    zoom(0.62); // 一開始靠近一點，看得到人和車
  }
  function enablePan() {
    let start = null, pts = new Map(), pinch = null;
    svg.addEventListener("pointerdown", (e) => {
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 1) start = { x: e.clientX, y: e.clientY, vx: vb.x, vy: vb.y, moved: false };
      if (pts.size === 2) { const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), w: vb.w }; }
    });
    svg.addEventListener("pointermove", (e) => {
      if (!pts.has(e.pointerId)) return;
      pts.set(e.pointerId, [e.clientX, e.clientY]);
      if (pts.size === 2 && pinch) {
        const [a, b] = [...pts.values()];
        const d = Math.hypot(a[0] - b[0], a[1] - b[1]);
        zoom((pinch.w * pinch.d / d) / vb.w);
        return;
      }
      if (!start) return;
      const k = vb.w / svg.clientWidth;
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (Math.abs(dx) + Math.abs(dy) > 4) { start.moved = true; svg.setPointerCapture(e.pointerId); }
      vb.x = start.vx - dx * k; vb.y = start.vy - dy * k;
      setVB();
    });
    const end = (e) => { pts.delete(e.pointerId); if (pts.size < 2) pinch = null; if (!pts.size) start = null; };
    svg.addEventListener("pointerup", end);
    svg.addEventListener("pointercancel", end);
    svg.addEventListener("wheel", (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.15 : 0.87); }, { passive: false });
  }

  // ---------- 對外 ----------
  window.TOWN = {
    init(el, options) {
      svg = el; opt = options;
      trips = buildTrips(opt.points);
      enablePan();
      setInterval(tick, 1000);
    },
    setCenter(latlng) {
      center = latlng;
      view = prepare();
      reset();
      draw();
      tick();
      return view;
    },
    refresh() { if (view) { draw(); tick(); } },
    zoom,
    focus(key) {
      svg.querySelectorAll(".stop.focus").forEach((e) => e.classList.remove("focus"));
      const el = svg.querySelector(`.stop[data-key="${key}"]`) ||
        [...svg.querySelectorAll(".stop")].find((s) => view.stops.find((t) => t.key === s.dataset.key)?.visits.some((v) => `${v.lat},${v.lng}` === key));
      if (!el) return;
      el.classList.add("focus");
      const c = el.querySelector("circle").getBBox();
      vb.x = c.x - vb.w / 2; vb.y = c.y - vb.h / 2;
      setVB();
    },
    stopOf(key) { return view && view.stops.find((s) => s.key === key); },
  };
})();
