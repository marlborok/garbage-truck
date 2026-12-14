// 2.5D（等角）小卡車與頂部小街景，全部用 SVG 字串產生

// 現在時間。測試用：網址加 ?t=17:05 可以假裝現在是那個時間（日期不變）
window.NOW = (() => {
  const q = new URLSearchParams(location.search).get("t");
  let off = 0;
  if (q && /^\d{1,2}:\d{2}$/.test(q)) {
    const [h, m] = q.split(":").map(Number), d = new Date(), t = new Date(d);
    t.setHours(h, m, 0, 0);
    off = t - d;
  }
  return () => new Date(Date.now() + off);
})();
(() => {
  const INK = "#2E3A33";
  const U = 6, C = Math.cos(Math.PI / 6) * U, S = 0.5 * U;
  const P = (x, y, z) => [(x - y) * C, (x + y) * S - z * U];
  const pts = (...ps) => ps.map((p) => p.map((n) => n.toFixed(1)).join(",")).join(" ");
  const poly = (fill, ...ps) => `<polygon points="${pts(...ps)}" fill="${fill}" stroke="${INK}" stroke-width="2" stroke-linejoin="round"/>`;

  // 一個立方體：上、左前（y+d）、右前（x+w）三面
  function box(x, y, z, w, d, h, [top, left, right]) {
    return poly(top, P(x, y, z + h), P(x + w, y, z + h), P(x + w, y + d, z + h), P(x, y + d, z + h)) +
      poly(left, P(x, y + d, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x, y + d, z + h)) +
      poly(right, P(x + w, y, z), P(x + w, y + d, z), P(x + w, y + d, z + h), P(x + w, y, z + h));
  }
  // 在某個側面上用一般 2D 座標畫東西（u 沿著面往右、v 往下）
  const faceY = (y, x0, z0, inner) => { const [e, f] = P(x0, y, z0); return `<g transform="matrix(${C},${S},0,${U},${e},${f})">${inner}</g>`; };
  const faceX = (x, y0, z0, inner) => { const [e, f] = P(x, y0, z0); return `<g transform="matrix(${-C},${S},0,${U},${e},${f})">${inner}</g>`; };
  const NS = 'vector-effect="non-scaling-stroke"';

  const PALETTE = {
    day:  { body: ["#A6E8B0", "#7BD389", "#5DBB6C"], cab: ["#FFE68A", "#FFD84D", "#F2C230"] },
    done: { body: ["#E5E0D8", "#CFC8BD", "#B8B0A4"], cab: ["#EFE7D3", "#DDD2B8", "#C9BD9F"] },
  };

  // state: ok | soon | here | done
  function truckBody(state, lights = false) {
    const pal = state === "done" ? PALETTE.done : PALETTE.day;
    let s = "";
    s += box(0, 0, 1.6, 11, 6, 7, pal.body);   // 車斗
    s += box(11, 0, 1.6, 5, 6, 5.4, pal.cab);  // 車頭
    // 車斗側面的臉
    const eyes = state === "done"
      ? `<path d="M2.8 2.8q.8 .8 1.6 0M6.8 2.8q.8 .8 1.6 0" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" ${NS}/>`
      : `<ellipse cx="3.6" cy="2.6" rx=".6" ry=".75" fill="${INK}"/><ellipse cx="7.6" cy="2.6" rx=".6" ry=".75" fill="${INK}"/>` +
        `<circle cx="3.8" cy="2.35" r=".22" fill="#fff"/><circle cx="7.8" cy="2.35" r=".22" fill="#fff"/>`;
    const mouth = {
      ok:   `<path d="M4.8 3.7q.8 .9 1.6 0" fill="none" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" ${NS}/>`,
      soon: `<ellipse cx="5.6" cy="4" rx=".55" ry=".6" fill="${INK}"/>`,
      here: `<path d="M4.5 3.6h2.2q0 1.4-1.1 1.4t-1.1-1.4z" fill="#E8565F" stroke="${INK}" stroke-width="2" stroke-linejoin="round" ${NS}/>`,
      done: `<path d="M5 4h1.2" stroke="${INK}" stroke-width="2.4" stroke-linecap="round" ${NS}/>`,
    }[state];
    s += faceY(6, 0, 8.6,
      `<ellipse cx="2.4" cy="3.6" rx=".8" ry=".5" fill="#FF9AA2" opacity=".85"/><ellipse cx="8.8" cy="3.6" rx=".8" ry=".5" fill="#FF9AA2" opacity=".85"/>` +
      eyes + mouth +
      `<rect x="1" y="5.6" width="9" height=".7" rx=".35" fill="#fff" opacity=".7"/>`);
    // 車頭窗戶與車燈
    s += faceY(6, 11, 7, `<rect x=".8" y=".6" width="3.4" height="1.9" rx=".5" fill="#BDE7FF" stroke="${INK}" stroke-width="2" ${NS}/>`);
    s += faceX(16, 0, 7,
      `<rect x=".8" y=".6" width="4.4" height="1.9" rx=".5" fill="#BDE7FF" stroke="${INK}" stroke-width="2" ${NS}/>` +
      `<circle cx="1.4" cy="4.2" r=".55" fill="${state === "done" ? "#D8D2C6" : "#FFF6C2"}" stroke="${INK}" stroke-width="1.6" ${NS}/>` +
      `<circle cx="4.6" cy="4.2" r=".55" fill="${state === "done" ? "#D8D2C6" : "#FFF6C2"}" stroke="${INK}" stroke-width="1.6" ${NS}/>`);
    if (lights) s += poly("rgba(255,246,194,.55)", P(16, 1, 1.4), P(26, -1.5, 0), P(26, 7.5, 0), P(16, 5, 1.4)).replace('stroke="#2E3A33"', 'stroke="none"');
    // 輪子
    s += faceY(6, 0, 0,
      [3, 13.4].map((x) => `<circle cx="${x}" cy="-1.6" r="1.6" fill="${INK}"/><circle cx="${x}" cy="-1.6" r=".6" fill="#fff"/>`).join(""));
    // 各狀態的小道具
    if (state === "here") {
      s += box(12.8, 2.2, 7, 1.4, 1.4, 1.1, ["#FFC2C7", "#FF6B78", "#E8565F"]);
      const [lx, ly] = P(13.5, 2.9, 8.6);
      s += `<g class="blink"><path d="M${lx - 9} ${ly - 4}l-5-3M${lx + 9} ${ly - 4}l5-3M${lx} ${ly - 8}v-5" stroke="#FF6B78" stroke-width="2.4" stroke-linecap="round"/></g>`;
      const [nx, ny] = P(2, 0, 10);
      s += `<text x="${nx}" y="${ny}" font-size="13" font-weight="700" fill="${INK}" class="note">♪</text><text x="${nx + 13}" y="${ny - 7}" font-size="11" font-weight="700" fill="${INK}" class="note n2">♫</text>`;
    } else if (state === "soon") {
      s += [[3, 2], [5, 4.5], [4, 6.6]].map(([y, z]) => {
        const a = P(-1.2, y, z), b = P(-5 + (z % 2), y, z);
        return `<path class="speed" d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/>`;
      }).join("");
      const [dx, dy] = P(16, 6, 8.2);
      s += `<path d="M${dx + 2} ${dy - 6}q-3 4 0 5q3-1 0-5z" fill="#BDE7FF" stroke="${INK}" stroke-width="1.6"/>`;
    } else if (state === "done") {
      const [zx, zy] = P(1, 0, 11);
      s += `<g fill="${INK}" font-weight="700" class="zzz"><text x="${zx}" y="${zy}" font-size="10">z</text><text x="${zx + 9}" y="${zy - 7}" font-size="13">Z</text></g>`;
    }
    return s;
  }

  const shadow = () => { const [x, y] = P(8, 3, 0); return `<ellipse cx="${x}" cy="${y + 4}" rx="58" ry="20" fill="${INK}" opacity=".12"/>`; };

  function truck(state = "ok") {
    return `<svg viewBox="-36 -80 126 150" class="truck t-${state}" aria-hidden="true">${shadow()}${truckBody(state)}</svg>`;
  }

  // 頂部小街景。state：ok（還早）| soon（快來了）| here（車在）| done（收完）；period：day | dusk | night
  const SHIRTS = ["#BDE7FF", "#FF9AA2", "#C9B6FF", "#FFD84D", "#A6E8B0", "#FFB38A"];
  const HAIR = ["#2E3A33", "#6B4A3A", "#2E3A33", "#B0A8A0", "#2E3A33", "#8A5A3C"];
  function person(x, y, i) {
    const [px, py] = P(x, y, 0);
    const shirt = SHIRTS[i % SHIRTS.length], hair = HAIR[i % HAIR.length];
    const item = i % 3 === 2
      ? `<rect x="${px + 4}" y="${py - 19}" width="11" height="9" rx="1.5" fill="#D9A066" stroke="${INK}" stroke-width="2"/><path d="M${px + 4} ${py - 16}h11" stroke="#B5803F" stroke-width="1.5"/>`
      : `<path d="M${px + 5} ${py - 16}q7 -1 8 6q-1 7-8 6q-5-3 0-12z" fill="${i % 3 ? "#9AD0F5" : "#7BD389"}" stroke="${INK}" stroke-width="2"/>`;
    return `<g class="person" style="animation-delay:${(i * 0.18).toFixed(2)}s,${(i * 0.13).toFixed(2)}s">` +
      `<rect x="${px - 5}" y="${py - 24}" width="10" height="16" rx="5" fill="${shirt}" stroke="${INK}" stroke-width="2"/>` +
      `<circle cx="${px}" cy="${py - 30}" r="6.5" fill="#FFE3D6" stroke="${INK}" stroke-width="2"/>` +
      `<path d="M${px - 6.5} ${py - 31}a6.5 6.5 0 0 1 13 0q-6.5 -3 -13 0z" fill="${hair}"/>` +
      `<circle cx="${px - 2.5}" cy="${py - 29}" r="1" fill="${INK}"/>` + item +
      `<path d="M${px - 3} ${py - 8}v6M${px + 3} ${py - 8}v6" stroke="${INK}" stroke-width="2.4" stroke-linecap="round"/></g>`;
  }

  function scene(state = "ok", period = "day") {
    let s = "";
    // 天空小物：白天太陽、黃昏夕陽、晚上月亮與星星
    if (period === "night") {
      s += `<g class="stars">${[[-80, -110], [-40, -122], [-62, -84], [-10, -100], [150, -118], [190, -96], [120, -92]]
        .map(([x, y], i) => `<circle cx="${x}" cy="${y}" r="${i % 3 ? 1.6 : 2.4}" fill="#FFF6C2" style="animation-delay:${i * 0.3}s"/>`).join("")}</g>`;
      s += `<circle cx="-70" cy="-60" r="13" fill="#FFF6C2" stroke="${INK}" stroke-width="2"/><circle cx="-64" cy="-65" r="11" fill="var(--sky-bg)"/>`;
    } else if (period === "dusk") {
      s += `<circle cx="-70" cy="-50" r="16" fill="#FF8A5C" stroke="${INK}" stroke-width="2" opacity=".9"/>`;
    } else {
      s += `<g class="sun"><circle cx="-72" cy="-78" r="12" fill="#FFF3B0" stroke="${INK}" stroke-width="2"/></g>`;
    }
    // 地面
    s += poly("#F4E9CF", P(-6, -14, 0), P(30, -14, 0), P(30, 2, 0), P(-6, 2, 0));
    s += poly("#8E9AA0", P(-6, 2, 0), P(30, 2, 0), P(30, 14, 0), P(-6, 14, 0));
    for (let x = -4; x < 28; x += 6) {
      const a = P(x, 8, 0), b = P(x + 3, 8, 0);
      s += `<path d="M${a[0]} ${a[1]}L${b[0]} ${b[1]}" stroke="#fff" stroke-width="2.4" stroke-linecap="round"/>`;
    }
    // 房子（晚上窗戶亮燈）
    s += box(2, -13, 0, 10, 8, 9, ["#FFF8E7", "#FFE3D6", "#F7CDBE"]);
    s += poly("#FF9AA2", P(2, -13, 9), P(12, -13, 9), P(12, -9, 13), P(2, -9, 13));
    s += poly("#E8737E", P(2, -9, 13), P(12, -9, 13), P(12, -5, 9), P(2, -5, 9));
    s += faceY(-5, 2, 9, `<rect x="1.5" y="3.6" width="2.4" height="5.4" rx=".4" fill="#C98C6B" stroke="${INK}" stroke-width="2" ${NS}/>` +
      `<rect class="win" x="5.4" y="2.2" width="3" height="2.4" rx=".4" fill="#BDE7FF" stroke="${INK}" stroke-width="2" ${NS}/>`);
    // 小樹
    s += box(18, -11, 0, 1, 1, 4, ["#C98C6B", "#B37A5B", "#9C6A4E"]);
    const [tx, ty] = P(18.5, -10.5, 6.5);
    s += `<circle cx="${tx}" cy="${ty}" r="14" fill="#7BD389" stroke="${INK}" stroke-width="2"/><circle cx="${tx - 4}" cy="${ty - 4}" r="4" fill="#A6E8B0"/>`;
    // 路燈（黃昏起亮）
    s += box(28, -1, 0, .7, .7, 12, ["#5B6770", "#4A555D", "#3D474E"]);
    const [lx, ly] = P(28.3, -.7, 12.6);
    if (period !== "day") {
      const [gx, gy] = P(28.3, -.7, 0);
      s += `<ellipse cx="${gx}" cy="${gy}" rx="30" ry="12" fill="#FFF6C2" opacity=".35" class="glow"/>`;
    }
    s += `<circle cx="${lx}" cy="${ly}" r="5" fill="${period === "day" ? "#E5E0D8" : "#FFF6C2"}" stroke="${INK}" stroke-width="2"/>`;
    if (period !== "day") s += `<circle cx="${lx}" cy="${ly}" r="11" fill="#FFF6C2" opacity=".4" class="glow"/>`;

    // 排隊的人：還早 1 人、快來了 3 人、車在 5 人、收完沒人
    const n = { ok: 1, soon: 3, here: 5, done: 0 }[state] ?? 0;
    const spots = state === "here" ? [1, 5, 9, 13, 17] : [9, 13, 17, 21, 25];
    for (let i = n - 1; i >= 0; i--) s += person(spots[i], 0.2, i);

    // 卡車：快來了在遠處慢慢靠近；車在就停在隊伍旁；其他時候不出現
    const lights = period !== "day";
    if (state === "here" || state === "soon") {
      const [ox, oy] = P(state === "here" ? -2 : -9, 3.5, 0);
      s += `<g class="${state === "here" ? "parked" : "approach"}"><g transform="translate(${ox} ${oy}) scale(.8)">${truckBody(state, lights)}</g></g>`;
    } else if (state === "done") {
      const [zx, zy] = P(14, 6, 6);
      s += `<g fill="${period === "day" ? INK : "#FFF6C2"}" font-weight="700" class="zzz"><text x="${zx}" y="${zy}" font-size="13">今天收完囉</text></g>`;
    }
    return `<svg viewBox="-98 -128 322 252" class="scene" aria-hidden="true">${s}</svg>`;
  }

  window.ICONS = { truck, scene, iso: { INK, U, P, poly, box, faceY, faceX, truckBody, person } };
})();
