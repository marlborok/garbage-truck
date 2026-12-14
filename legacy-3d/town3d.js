// 附近小鎮（3D，台股小鎮風格）：用 stocktown 素材包（vendor/town-kit.js，CC0）蓋出住處附近的街景
// 清運點＝站牌、路線＝道路、卡車照時刻表在路上開、站牌旁有人排隊
// 台北沒有公開的即時 GPS，卡車位置是「照排定時間推算」的預估位置
import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";
import * as KIT from "./vendor/town-kit.js";

// ---------- 現在時間（測試用：網址加 ?t=17:05 假裝現在是那個時間） ----------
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

const RADIUS = 380;       // 公尺：小鎮範圍
const PITCH = 64, STREET = 12; // 示意街廓：每 64 公尺一條 12 公尺寬的街（不是真實街道）
// 街廓內的建築配置（街廓座標，內部約 48×48 公尺）：[x, z, 寬, 深, 基準高度]；高度 0＝綠地
const LAYOUTS = [
  [[-12, -12, 22, 22, 18], [12, -12, 22, 22, 18], [-12, 12, 22, 22, 18], [12, 12, 22, 22, 18]], // 四棟
  [[-12, 0, 22, 46, 20], [12, 0, 22, 46, 14]],                                                  // 兩排長樓
  [[-9, 0, 28, 46, 24], [15, -12, 16, 22, 12], [15, 12, 16, 22, 10]],                           // 一大兩小
  [[0, -14, 46, 18, 16], [-14, 10, 18, 26, 22], [12, 12, 20, 20, 0]],                           // L 形＋小綠地
  [[0, 0, 24, 24, 42], [-17, -17, 10, 10, 0], [17, 17, 10, 10, 0], [17, -17, 10, 10, 0]],       // 中間一棟高樓
  [[-16, 0, 14, 44, 9], [0, 0, 14, 44, 11], [16, 0, 14, 44, 8]],                                // 透天排屋
  [[-12, -12, 20, 20, 0], [12, 12, 20, 20, 0], [-12, 12, 22, 22, 0], [12, -12, 22, 22, 14]],    // 公園＋一棟
  [[-15, -15, 16, 16, 12], [8, -15, 30, 16, 26], [-15, 8, 16, 30, 16], [10, 10, 22, 22, 30]],   // 高低錯落
];
const MERGE = 14;         // 公尺內的清運點併成同一站
const BIG = 2.2;          // 卡車與人放大倍數（真實比例在這個範圍會小到看不見）
const NO_SERVICE_DAYS = [0, 3];
const COLORS = ["#5ED3EF", "#FFC857", "#B98CFF", "#FF8A5C", "#7CE38B", "#FF7EB6", "#4DA3FF", "#E6E06A"];
const toMin = (t) => { const [h, m] = t.split(":").map(Number); return h * 60 + m; };
const nowMinF = () => { const d = NOW(); return d.getHours() * 60 + d.getMinutes() + d.getSeconds() / 60; };

let opt, trips, center, view;
// 真實地圖圖層（OpenStreetMap）：a 地標、b 真實街道、c 真實建築
let osm = null;
const layers = { a: false, b: false, c: false };
let renderer, scene, camera, controls, composer, bloom, hemi, sun;
let townGroup = null, people = null, truckPool = [], stopMeshes = [];
const raycaster = new THREE.Raycaster();

// ---------- 座標：經緯度 → 公尺（x 東、z 南），北方朝畫面裡面 ----------
function toWorld(lat, lng) {
  const n = (lat - center[0]) * 111320;
  const e = (lng - center[1]) * 111320 * Math.cos(center[0] * Math.PI / 180);
  return [e, -n];
}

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

function prepare() {
  const near = opt.points.filter((p) => Math.abs(p.lat - center[0]) < 0.005 && Math.abs(p.lng - center[1]) < 0.006)
    .map((p) => ({ p, w: toWorld(p.lat, p.lng) }))
    .filter(({ w }) => Math.hypot(w[0], w[1]) <= RADIUS);
  const stops = [];
  for (const { p, w } of near) {
    let s = stops.find((t) => Math.hypot(t.w[0] - w[0], t.w[1] - w[1]) < MERGE);
    if (!s) { s = { w, visits: [], key: `${p.lat},${p.lng}` }; stops.push(s); }
    s.visits.push(p);
  }
  for (const s of stops) s.visits.sort((a, b) => toMin(a.arrive) - toMin(b.arrive));
  const keys = [...new Set(near.map(({ p }) => `${p.route}|${p.trip}|${p.plate}`))];
  const colorOf = new Map();
  const routes = keys.map((k) => {
    const name = k.split("|")[0];
    if (!colorOf.has(name)) colorOf.set(name, COLORS[colorOf.size % COLORS.length]);
    const list = trips.get(k);
    return { key: k, name, color: colorOf.get(name), list, pts: list.map((p) => toWorld(p.lat, p.lng)) };
  });
  for (const s of stops) s.color = colorOf.get(s.visits[0].route) || COLORS[0];
  return { stops, routes };
}

// ---------- 場景 ----------
function setupRenderer(canvasHost) {
  renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: "high-performance" });
  const coarse = matchMedia("(pointer: coarse)").matches;
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, coarse ? 1.25 : 1.75));
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  canvasHost.appendChild(renderer.domElement);

  scene = new THREE.Scene();
  scene.background = new THREE.Color("#0b111b");
  scene.fog = new THREE.Fog("#0b111b", 900, 2200);
  camera = new THREE.PerspectiveCamera(30, 1, 1, 4000);
  controls = new OrbitControls(camera, renderer.domElement);
  Object.assign(controls, {
    enableDamping: true, dampingFactor: 0.08, screenSpacePanning: false,
    minDistance: 60, maxDistance: 1600, minPolarAngle: 0.25, maxPolarAngle: 1.15, rotateSpeed: 0.6,
  });
  // 手機：單指平移看附近、雙指旋轉縮放；電腦：左鍵平移、右鍵旋轉
  controls.mouseButtons = { LEFT: THREE.MOUSE.PAN, MIDDLE: THREE.MOUSE.DOLLY, RIGHT: THREE.MOUSE.ROTATE };
  controls.touches = { ONE: THREE.TOUCH.PAN, TWO: THREE.TOUCH.DOLLY_ROTATE };

  hemi = new THREE.HemisphereLight("#4a5f94", "#2b2119", 2.2);
  sun = new THREE.DirectionalLight("#aab9ff", 0.9);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -180, right: 180, top: 180, bottom: -180, near: 1, far: 700 });
  sun.shadow.bias = -0.0004;
  sun.shadow.normalBias = 0.05;
  scene.add(hemi, sun, sun.target);

  composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));
  bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.6, 0.55, 0.82);
  composer.addPass(bloom);

  const resize = () => {
    const w = canvasHost.clientWidth, h = canvasHost.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h);
    composer.setSize(w, h);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
  };
  new ResizeObserver(resize).observe(canvasHost);
  resize();
}

// 日夜：沿用台股小鎮的色票（h＝小時，可帶小數）
const TIME = {
  bgN: new THREE.Color("#0b111b"), bgD: new THREE.Color("#a9c9e6"), bgT: new THREE.Color("#3d2e40"),
  skyN: new THREE.Color("#4a5f94"), skyD: new THREE.Color("#d6e8ff"), skyT: new THREE.Color("#eaa27c"),
  gndN: new THREE.Color("#2b2119"), gndD: new THREE.Color("#8a7a62"), gndT: new THREE.Color("#4d372a"),
  sunD: new THREE.Color("#fff1dc"), sunT: new THREE.Color("#ffae70"), moon: new THREE.Color("#aab9ff"),
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));
const smooth01 = (e0, e1, x) => { const t = clamp01((x - e0) / (e1 - e0)); return t * t * (3 - 2 * t); };
let nightK = 1;
function applyTime(h) {
  const elev = Math.sin(((h - 6) / 12) * Math.PI);
  const n = smooth01(0.22, -0.12, elev), tw = clamp01(1 - Math.abs(elev) / 0.32) * 0.75;
  nightK = n;
  scene.background.copy(TIME.bgD).lerp(TIME.bgN, n).lerp(TIME.bgT, tw);
  scene.fog.color.copy(scene.background);
  hemi.color.copy(TIME.skyD).lerp(TIME.skyN, n).lerp(TIME.skyT, tw * 0.6);
  hemi.groundColor.copy(TIME.gndD).lerp(TIME.gndN, n).lerp(TIME.gndT, tw * 0.5);
  hemi.intensity = 2.5 + 0.6 * n;
  const az = ((h - 6) / 12) * Math.PI;
  const sunOff = new THREE.Vector3(Math.cos(az) * 200, 80 + 260 * Math.max(elev, 0), 160);
  sun.position.copy(sunOff.lerp(new THREE.Vector3(-130, 280, 180), n));
  sun.color.copy(TIME.sunD).lerp(TIME.sunT, tw).lerp(TIME.moon, n);
  sun.intensity = 3.0 * smooth01(-0.06, 0.2, elev) * (1 - n) + 0.9 * n;
  renderer.toneMappingExposure = 0.95 + 0.1 * n;
  bloom.strength = 0.3 + 0.35 * n;
  bloom.threshold = 1.05 - 0.23 * n;
  KIT.setDayNight(n);
  for (const t of truckPool) t.userData.lights.forEach((m) => (m.visible = n > 0.3));
}

// ---------- 小東西 ----------
function labelTexture(text, bg, fg = "#0b111b") {
  return KIT.canvasTex(256, 96, (g, w, h) => {
    g.fillStyle = bg;
    g.beginPath(); g.roundRect(8, 8, w - 16, h - 16, 40); g.fill();
    g.lineWidth = 6; g.strokeStyle = "rgba(11,17,27,.85)"; g.stroke();
    g.fillStyle = fg;
    g.font = `800 52px ${KIT.MONO}`;
    g.textAlign = "center"; g.textBaseline = "middle";
    g.fillText(text, w / 2, h / 2 + 3);
  });
}
function sprite(tex, h = 0.02) {
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true }));
  s.scale.set(h * 256 / 96, h, 1);
  s.renderOrder = 10;
  return s;
}

// 道路：沿著路線的一條平面帶子
function ribbon(pts, width, y) {
  const pos = [], idx = [];
  for (let i = 0; i < pts.length; i++) {
    const a = pts[Math.max(0, i - 1)], b = pts[Math.min(pts.length - 1, i + 1)];
    let dx = b[0] - a[0], dz = b[1] - a[1];
    const L = Math.hypot(dx, dz) || 1; dx /= L; dz /= L;
    const nx = -dz * width / 2, nz = dx * width / 2;
    pos.push(pts[i][0] + nx, y, pts[i][1] + nz, pts[i][0] - nx, y, pts[i][1] - nz);
    if (i) { const k = (i - 1) * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}
// 兩站之間補成「先橫再直」的折線，比較像在街上轉彎
function streetPath(pts) {
  const out = [];
  pts.forEach((p, i) => {
    if (i) {
      const a = pts[i - 1];
      if (Math.abs(p[0] - a[0]) > 6 && Math.abs(p[1] - a[1]) > 6) out.push([p[0], a[1]]);
    }
    out.push(p);
  });
  return out;
}
const segDist = (p, a, b) => {
  const dx = b[0] - a[0], dy = b[1] - a[1], L = dx * dx + dy * dy;
  const t = L ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / L)) : 0;
  return Math.hypot(p[0] - a[0] - t * dx, p[1] - a[1] - t * dy);
};
function rng(seed) { let s = seed >>> 0 || 1; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296); }

// 垃圾車（方塊風）：黃色車頭、白色壓縮車斗、藍色腰線
function makeTruck() {
  const g = new THREE.Group();
  const S = KIT.std;
  KIT.B(g, 2.3, 0.5, 6.6, S("#2a3038", 0.7, 0.3), 0, 0.75, 0);                    // 底盤
  KIT.B(g, 2.4, 2.3, 4.4, S("#e9eef2", 0.6, 0.1), 0, 2.15, -0.9);                  // 車斗
  KIT.B(g, 2.42, 0.35, 4.42, S("#2f7bd9", 0.5, 0.1), 0, 1.55, -0.9, false);        // 腰線
  KIT.B(g, 2.3, 2.5, 0.6, S("#c9d1d8", 0.6, 0.2), 0, 2.25, -3.35);                 // 後方壓縮口
  KIT.B(g, 2.4, 2.0, 1.9, S("#f2c230", 0.5, 0.1), 0, 1.95, 2.3);                   // 車頭
  KIT.B(g, 2.2, 0.8, 0.05, KIT.glassMat(), 0, 2.45, 3.26, false);                  // 擋風玻璃
  const wheel = new THREE.CylinderGeometry(0.5, 0.5, 0.4, 12).rotateZ(Math.PI / 2);
  const wm = S("#14181d", 0.9);
  for (const [x, z] of [[-1.15, 2.2], [1.15, 2.2], [-1.15, -1.6], [1.15, -1.6], [-1.15, -2.7], [1.15, -2.7]]) {
    const w = new THREE.Mesh(wheel, wm); w.position.set(x, 0.5, z); w.castShadow = true; g.add(w);
  }
  const head = KIT.glow("#fff1c9", 3, 0.2);
  const lights = [];
  for (const x of [-0.8, 0.8]) lights.push(KIT.B(g, 0.45, 0.25, 0.05, head, x, 1.25, 3.27, false));
  // 車燈打在地上的光
  const beam = new THREE.Mesh(new THREE.PlaneGeometry(3.2, 7).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ color: "#ffe9b0", transparent: true, opacity: 0.22, depthWrite: false, blending: THREE.AdditiveBlending }));
  beam.position.set(0, 0.06, 6.8); g.add(beam); lights.push(beam);
  // 車頂警示燈：停站時閃
  const beacon = KIT.B(g, 0.5, 0.3, 0.5, KIT.glow("#ffb020", 3.5, 0.6), 0, 3.1, 2.3, false);
  g.userData = { lights, beacon };
  g.scale.setScalar(BIG);
  return g;
}

// ---------- 蓋小鎮 ----------
function build() {
  if (townGroup) { scene.remove(townGroup); townGroup.traverse((o) => { o.geometry?.dispose?.(); }); }
  KIT.resetScene();
  townGroup = new THREE.Group();
  scene.add(townGroup);
  const { stops, routes } = view;
  const R = RADIUS + 40;

  // 地面與一圈圓形底座
  const ground = new THREE.Mesh(new THREE.CircleGeometry(R, 64).rotateX(-Math.PI / 2), KIT.std("#1b1f26", 0.95));
  ground.receiveShadow = true; townGroup.add(ground);
  const base = new THREE.Mesh(new THREE.CylinderGeometry(R, R, 4, 64, 1, true).translate(0, -2, 0), KIT.std("#20262e", 0.9));
  townGroup.add(base);

  // 道路（所有路線共用一層路面）＋各路線一條發光色線
  const paths = routes.map((r) => streetPath(r.pts));
  routes.forEach((r, i) => (r.path = paths[i]));
  if (paths.length) {
    const road = new THREE.Mesh(mergeGeometries(paths.map((p) => ribbon(p, 6, 0.24))), KIT.std("#2a2f36", 0.92));
    road.receiveShadow = true; townGroup.add(road);
    routes.forEach((r, i) => {
      const line = new THREE.Mesh(ribbon(r.path, 1.2, 0.3 + i * 0.01), KIT.glow(r.color, 2.2, 1));
      townGroup.add(line);
    });
  }

  // 路燈：沿路每 32 公尺一盞
  const lampSpots = [];
  for (const p of paths) for (let i = 1; i < p.length; i++) {
    const a = p[i - 1], b = p[i], L = Math.hypot(b[0] - a[0], b[1] - a[1]);
    const nx = -(b[1] - a[1]) / (L || 1), nz = (b[0] - a[0]) / (L || 1);
    for (let d = 10; d < L; d += 32) {
      const x = a[0] + (b[0] - a[0]) * d / L + nx * 5.5, z = a[1] + (b[1] - a[1]) * d / L + nz * 5.5;
      if (Math.hypot(x, z) > R - 6 || lampSpots.some(([u, v]) => Math.hypot(u - x, v - z) < 14)) continue;
      lampSpots.push([x, z]);
    }
  }
  for (const [x, z] of lampSpots) { KIT.addProp(townGroup, "lamp", x, z); KIT.addPool(townGroup, x, z, 10, 1); }

  // 站牌：柱子＋發光牌子＋垃圾桶
  stopMeshes = [];
  const poleGeo = new THREE.CylinderGeometry(0.12, 0.14, 4.4, 8).translate(0, 2.2, 0);
  for (const s of stops) {
    const g = new THREE.Group();
    g.position.set(s.w[0], 0, s.w[1]);
    const pole = new THREE.Mesh(poleGeo, KIT.std("#2a3038", 0.6, 0.4)); pole.castShadow = true; g.add(pole);
    KIT.B(g, 1.8, 1.0, 0.18, KIT.glow(s.color, 1.8, 0.7), 0, 4.6, 0, false);
    KIT.addProp(g, "bin", 1.4, 0.8);
    const tag = sprite(labelTexture("--:--", "#EDF2F5"));
    tag.position.set(0, 9, 0);
    g.add(tag);
    // 點擊用的透明大圓柱
    const hit = new THREE.Mesh(new THREE.CylinderGeometry(5, 5, 12, 8).translate(0, 6, 0), new THREE.MeshBasicMaterial({ visible: false }));
    hit.userData.key = s.key; tag.userData.key = s.key;
    g.add(hit);
    s.group = g; s.tag = tag; s.tagText = "";
    stopMeshes.push(hit, tag);
    townGroup.add(g);
  }

  // 你家：中間一棟發光的小樓＋標籤
  const home = new THREE.Group();
  KIT.B(home, 10, 9, 10, KIT.std("#e6dccb", 0.8), 0, 4.5, 0);
  KIT.B(home, 10.6, 0.6, 10.6, KIT.glow("#5ED3EF", 2.2, 0.8), 0, 9.3, 0, false);
  const ht = sprite(labelTexture("你在這", "#5ED3EF"), 0.026);
  ht.position.set(0, 16, 0); home.add(ht);
  townGroup.add(home);

  const rand = rng(Math.round(center[0] * 1e4) * 31 + Math.round(center[1] * 1e4));
  const real = osm && Math.hypot(...toWorld(osm.center[0], osm.center[1])) < osm.radius - 150;
  const L = { a: real && layers.a, b: real && layers.b, c: real && layers.c };
  const realRoads = L.b ? osmRoads(R) : [];
  if (L.b) drawRealRoads(realRoads, R);
  if (L.c) townGroup.add(realBuildings(R));
  if (L.a) drawLandmarks(R);
  const fill = [], trees = [];
  if (!L.b) {
  // 示意街廓：棋盤狀街道＋街廓裡的大樓（你家在一個街廓正中央）
  const lines = [];
  for (let k = -Math.ceil(R / PITCH); k <= Math.ceil(R / PITCH); k++) {
    const c = k * PITCH + PITCH / 2;
    if (Math.abs(c) > R) continue;
    const half = Math.sqrt(R * R - c * c);
    lines.push([[c, -half], [c, half]], [[-half, c], [half, c]]);
  }
  // 街廓：台股小鎮的人行道石板（地面本身就是柏油路）
  const blocks = [];
  for (let i = -7; i <= 7; i++) for (let j = -7; j <= 7; j++) if (Math.hypot(i * PITCH, j * PITCH) < R - 24) blocks.push([i * PITCH, j * PITCH]);
  const slab = new THREE.InstancedMesh(new THREE.BoxGeometry(PITCH - STREET, 0.2, PITCH - STREET).translate(0, 0.1, 0), KIT.std("#686e76", 0.9), blocks.length);
  const lot = new THREE.InstancedMesh(new THREE.PlaneGeometry(PITCH - STREET - 4, PITCH - STREET - 4).rotateX(-Math.PI / 2), KIT.std("#5e636a", 0.95), blocks.length);
  const mtx = new THREE.Matrix4();
  blocks.forEach(([x, z], i) => { slab.setMatrixAt(i, mtx.makeTranslation(x, 0, z)); lot.setMatrixAt(i, mtx.makeTranslation(x, 0.21, z)); });
  slab.receiveShadow = lot.receiveShadow = true;
  townGroup.add(slab, lot);
  // 車道標線
  const marks = [];
  for (const [[x0, z0], [x1, z1]] of lines) {
    const L = Math.hypot(x1 - x0, z1 - z0), n = Math.floor(L / 6);
    for (let k = 0; k < n; k++) { const f = (k + 0.5) / n; marks.push([x0 + (x1 - x0) * f, z0 + (z1 - z0) * f, x0 === x1]); }
  }
  const mk = new THREE.InstancedMesh(new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2), KIT.std("#aeb3b9", 0.8), marks.length);
  marks.forEach(([x, z, vert], i) => mk.setMatrixAt(i, mtx.makeScale(vert ? 0.18 : 2.4, 1, vert ? 2.4 : 0.18).setPosition(x, 0.015, z)));
  townGroup.add(mk);
  // 街口路燈
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const x = i * PITCH + PITCH / 2 + STREET / 2 + 1, z = j * PITCH + PITCH / 2 + STREET / 2 + 1;
    if (Math.hypot(x, z) < R - 8) { KIT.addProp(townGroup, "lamp", x, z, Math.PI * 1.25); KIT.addPool(townGroup, x - 1, z - 1, 11, 1); }
  }
  }
  const near = (x, z, r) => Math.hypot(x, z) < 12 + r ||
    stops.some((s) => Math.hypot(s.w[0] - x, s.w[1] - z) < 9 + r) ||
    paths.some((p) => p.some((b, i) => i && segDist([x, z], p[i - 1], b) < 5.5 + r)) ||
    realRoads.some((rd) => rd.pts.some((b, i) => i && segDist([x, z], rd.pts[i - 1], b) < rd.w / 2 + 1.5 + r));
  if (!L.c && !L.b) {
  const inner = PITCH - STREET - 4, cell = inner / 2;
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const bx = i * PITCH, bz = j * PITCH;
    if (Math.hypot(bx, bz) > R - 20) continue;
    // 每個街廓隨機挑一種配置，再隨機轉 90 度；每棟再各自縮一點、可能加一層退縮的樓頂
    const kind = Math.floor(rand() * LAYOUTS.length), rot = rand() < 0.5;
    for (const [lx, lz, lw, ld, hk] of LAYOUTS[kind]) {
      const [ox, oz, w0, d0] = rot ? [lz, lx, ld, lw] : [lx, lz, lw, ld];
      const w = w0 - rand() * 4, d = d0 - rand() * 4;
      const cx = bx + ox + (rand() - 0.5) * 2, cz = bz + oz + (rand() - 0.5) * 2;
      if (hk === 0) { trees.push([cx, cz, 1 + rand() * 0.6]); continue; }   // 綠地
      if (near(cx, cz, Math.max(w, d) / 2)) { if (!near(cx, cz, 2) && rand() < 0.7) trees.push([cx, cz, 1 + rand() * 0.5]); continue; }
      const h = hk * (0.7 + rand() * 0.6) * (0.8 + Math.pow(rand(), 2) * 1.2);
      const tint = KIT.TINTS[Math.floor(rand() * KIT.TINTS.length)], u = rand(), v = rand();
      fill.push({ x: cx, z: cz, w, d, h, tint, u, v });
      if (h > 16 && rand() < 0.45) {   // 退縮樓頂
        const k = 0.55 + rand() * 0.25, h2 = h * (0.25 + rand() * 0.45);
        fill.push({ x: cx + (rand() - 0.5) * w * (1 - k), z: cz + (rand() - 0.5) * d * (1 - k), w: w * k, d: d * k, h: h2, y: h, tint, u, v });
      }
    }
    // 行道樹
    for (const k of [-1, 1]) if (rand() < 0.6) trees.push([bx + k * (inner / 2 + 1), bz + PITCH / 2 - STREET / 2 - 1.5, 0.8]);
  }
  } else if (!L.c) {
    // 真實街道但建築是示意的：在道路之間的空地隨機放大樓
    for (let x = -R + 10; x < R - 10; x += 15) for (let z = -R + 10; z < R - 10; z += 15) {
      const w = 7 + rand() * 6, d = 7 + rand() * 6, cx = x + (rand() - 0.5) * 3, cz = z + (rand() - 0.5) * 3;
      if (Math.hypot(cx, cz) > R - 12) continue;
      if (near(cx, cz, Math.max(w, d) / 2)) continue;
      if (rand() < 0.12) { trees.push([cx, cz, 1 + rand() * 0.5]); continue; }
      fill.push({ x: cx, z: cz, w, d, h: 8 + Math.pow(rand(), 1.8) * 24, tint: KIT.TINTS[Math.floor(rand() * KIT.TINTS.length)], u: rand(), v: rand() });
    }
  }
  if (fill.length) townGroup.add(buildings(fill));
  if (trees.length) townGroup.add(treeMeshes(trees, rand));

  // 方塊小人（排隊用）
  people = KIT.createVoxelPeople(Math.max(1, stops.length * 4));
  people.group.scale.setScalar(1);
  townGroup.add(people.group);
  const pr = rng(7);
  for (let i = 0; i < stops.length * 4; i++) people.setLook(i, KIT.randomLook(pr));

  KIT.finalize(townGroup);
  applyTime(hourNow());
}

// ---------- 真實地圖圖層（OpenStreetMap） ----------
const ROAD_W = { motorway: 18, trunk: 18, primary: 16, secondary: 13, tertiary: 11, unclassified: 8, residential: 7, living_street: 6, service: 4, pedestrian: 5 };

// 道路：只保留在小鎮範圍內的路段
function osmRoads(R) {
  const out = [];
  for (const rd of osm.roads) {
    let cur = [];
    const flush = () => { if (cur.length > 1) out.push({ pts: cur, w: ROAD_W[rd.t] || 6, t: rd.t }); cur = []; };
    for (const [la, ln] of rd.g) {
      const w = toWorld(la, ln);
      if (Math.hypot(w[0], w[1]) < R - 4) cur.push(w); else flush();
    }
    flush();
  }
  return out;
}

function drawRealRoads(roads, R) {
  // 有真實街道時，地面改成人行道的灰，道路是深色柏油
  townGroup.children[0].material = KIT.std("#5e636a", 0.95);
  const big = roads.filter((r) => r.w >= 11), small = roads.filter((r) => r.w < 11);
  if (small.length) {
    const m = new THREE.Mesh(mergeGeometries(small.map((r) => ribbon(r.pts, r.w, 0.03))), KIT.std(small.some((r) => r.t === "pedestrian") ? "#2a2f36" : "#2a2f36", 0.92));
    m.receiveShadow = true; townGroup.add(m);
  }
  if (big.length) {
    const m = new THREE.Mesh(mergeGeometries(big.map((r) => ribbon(r.pts, r.w, 0.05))), KIT.std("#23272d", 0.92));
    m.receiveShadow = true; townGroup.add(m);
    // 大路中間的虛線
    const marks = [], mtx = new THREE.Matrix4(), q = new THREE.Quaternion(), up = new THREE.Vector3(0, 1, 0), v = new THREE.Vector3(), s = new THREE.Vector3();
    for (const r of big) for (let i = 1; i < r.pts.length; i++) {
      const a = r.pts[i - 1], b = r.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]), ang = Math.atan2(b[0] - a[0], b[1] - a[1]);
      for (let d = 3; d < len; d += 7) marks.push([a[0] + (b[0] - a[0]) * d / len, a[1] + (b[1] - a[1]) * d / len, ang]);
    }
    const mk = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.22, 2.6).rotateX(-Math.PI / 2), KIT.std("#aeb3b9", 0.8), Math.max(1, marks.length));
    marks.forEach(([x, z, ang], i) => mk.setMatrixAt(i, mtx.compose(v.set(x, 0.07, z), q.setFromAxisAngle(up, ang), s.set(1, 1, 1))));
    townGroup.add(mk);
  }
  // 路燈：沿路每 34 公尺
  const spots = [];
  for (const r of roads) for (let i = 1; i < r.pts.length; i++) {
    const a = r.pts[i - 1], b = r.pts[i], len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    const nx = -(b[1] - a[1]) / len, nz = (b[0] - a[0]) / len, off = r.w / 2 + 1;
    for (let d = 8; d < len; d += 34) {
      const x = a[0] + (b[0] - a[0]) * d / len + nx * off, z = a[1] + (b[1] - a[1]) * d / len + nz * off;
      if (Math.hypot(x, z) > R - 6 || spots.some(([u, w]) => Math.hypot(u - x, w - z) < 18)) continue;
      spots.push([x, z]);
    }
  }
  for (const [x, z] of spots) { KIT.addProp(townGroup, "lamp", x, z); KIT.addPool(townGroup, x, z, 10, 1); }
}

// 建築：用 OSM 的輪廓擠出；有樓層或高度就用，沒有就依面積估
function realBuildings(R) {
  const { map, emissive } = KIT.windowTextures(), geos = [], col = new THREE.Color();
  const rand = rng(99);
  for (const b of osm.buildings) {
    const pts = b.g.map(([la, ln]) => toWorld(la, ln));
    if (pts.length > 2 && pts[0][0] === pts.at(-1)[0] && pts[0][1] === pts.at(-1)[1]) pts.pop();
    if (pts.length < 3) continue;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length, cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    if (Math.hypot(cx, cz) > R - 8) continue;
    let area = 0;
    for (let i = 0; i < pts.length; i++) { const p = pts[i], q = pts[(i + 1) % pts.length]; area += p[0] * q[1] - q[0] * p[1]; }
    area = Math.abs(area) / 2;
    if (area < 12) continue;
    const h = b.h || (area < 60 ? 4 + rand() * 4 : area < 400 ? 9 + rand() * 12 : 14 + rand() * 22);
    const shape = new THREE.Shape(pts.map(([x, z]) => new THREE.Vector2(x, -z)));
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false });
    g.rotateX(-Math.PI / 2);
    // 牆面 UV 換成公尺：窗戶貼圖每 24×25.6 公尺一輪（與素材包一致）；屋頂用貼圖角落的素色
    const uv = g.attributes.uv, nrm = g.attributes.normal, n = uv.count;
    const ou = Math.floor(rand() * 8) / 8, ov = Math.floor(rand() * 8) / 8;
    for (let i = 0; i < n; i++) {
      if (Math.abs(nrm.getY(i)) > 0.5) uv.setXY(i, 4 / 512, 1 - 4 / 512);
      else uv.setXY(i, ou + uv.getX(i) / 24, ov + (1 - uv.getY(i)) / 25.6);
    }
    col.set(KIT.TINTS[Math.floor(rand() * KIT.TINTS.length)]);
    const c3 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = nrm.getY(i) > 0.5 ? 0.55 : 1; c3[i * 3] = col.r * k; c3[i * 3 + 1] = col.g * k; c3[i * 3 + 2] = col.b * k; }
    g.setAttribute("color", new THREE.BufferAttribute(c3, 3));
    geos.push(g.toNonIndexed ? g : g);
  }
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.05, vertexColors: true, roughness: 0.85 });
  KIT.REG?.fillers?.push(mat);
  const mesh = new THREE.Mesh(mergeGeometries(geos.map((g) => (g.index ? g.toNonIndexed() : g))), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  return mesh;
}

// 地標：有名字的地點插上名牌（重要的優先，最多 26 個）
const MARK = {
  station: ["#5ED3EF", "捷運"], sight: ["#FF8A5C", "景點"], park: ["#7CE38B", "公園"], school: ["#B98CFF", "學校"],
  hospital: ["#FF7EB6", "醫院"], temple: ["#FFC857", "宮廟"], public: ["#9fb3c8", "公共"], shop: ["#E6E06A", "商店"], hotel: ["#8B99A5", "旅館"],
};
const RANK = ["station", "sight", "park", "school", "hospital", "temple", "public", "shop", "hotel"];
function markTexture(name, color) {
  const fs = 44, pad = 26;
  const ctx = document.createElement("canvas").getContext("2d");
  ctx.font = `700 ${fs}px ${KIT.FONT}`;
  const w = Math.ceil(ctx.measureText(name).width) + pad * 2 + 34, h = 84;
  const tex = KIT.canvasTex(w, h, (g) => {
    g.fillStyle = "rgba(13,18,24,.86)";
    g.beginPath(); g.roundRect(4, 4, w - 8, h - 8, 18); g.fill();
    g.lineWidth = 3; g.strokeStyle = color; g.stroke();
    g.fillStyle = color; g.beginPath(); g.arc(pad + 8, h / 2, 9, 0, 7); g.fill();
    g.fillStyle = "#EDF2F5"; g.font = `700 ${fs}px ${KIT.FONT}`; g.textBaseline = "middle";
    g.fillText(name, pad + 30, h / 2 + 2);
  });
  return { tex, aspect: w / h };
}
function drawLandmarks(R) {
  const seen = new Set();
  const list = osm.landmarks
    .map((m) => ({ ...m, w: toWorld(m.p[0], m.p[1]) }))
    .filter((m) => Math.hypot(m.w[0], m.w[1]) < R - 10 && !seen.has(m.n) && seen.add(m.n))
    .sort((a, b) => RANK.indexOf(a.k) - RANK.indexOf(b.k) || Math.hypot(...a.w) - Math.hypot(...b.w))
    .filter((m, i, arr) => !arr.slice(0, i).some((o) => Math.hypot(o.w[0] - m.w[0], o.w[1] - m.w[1]) < 25))
    .slice(0, 26);
  for (const m of list) {
    const [color] = MARK[m.k] || MARK.public;
    const g = new THREE.Group();
    g.position.set(m.w[0], 0, m.w[1]);
    KIT.B(g, 0.35, 14, 0.35, KIT.glow(color, 2, 0.8), 0, 7, 0, false);
    const { tex, aspect } = markTexture(m.n, color);
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, sizeAttenuation: false, depthTest: false, transparent: true }));
    const hh = m.k === "station" || m.k === "sight" ? 0.022 : 0.017;
    s.scale.set(hh * aspect, hh, 1);
    s.position.set(0, 16, 0);
    s.renderOrder = 9;
    g.add(s);
    townGroup.add(g);
  }
}

function buildings(fill) {
  const { map, emissive } = KIT.windowTextures(), RU = 4 / 512, RV = 1 - 4 / 512, geos = [], col = new THREE.Color();
  for (const f of fill) {
    const gg = new THREE.BoxGeometry(f.w, f.h, f.d), uv = gg.attributes.uv;
    const ou = Math.floor(f.u * 8) / 8, ov = Math.floor(f.v * 8) / 8, fw = [f.d, f.d, f.w, f.w, f.w, f.w], fh = [f.h, f.h, f.d, f.d, f.h, f.h];
    for (let face = 0; face < 6; face++) for (let k = 0; k < 4; k++) {
      const i = face * 4 + k;
      if (face === 2 || face === 3) uv.setXY(i, RU, RV);
      else uv.setXY(i, ou + (uv.getX(i) * fw[face]) / 24, ov + (uv.getY(i) * fh[face]) / 25.6);
    }
    col.set(f.tint);
    const n = gg.attributes.position.count, c3 = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) { const k = i >= 8 && i < 16 ? 0.5 : 1; c3[i * 3] = col.r * k; c3[i * 3 + 1] = col.g * k; c3[i * 3 + 2] = col.b * k; }
    gg.setAttribute("color", new THREE.BufferAttribute(c3, 3));
    gg.translate(f.x, (f.y || 0) + f.h / 2, f.z);
    geos.push(gg);
  }
  const mat = new THREE.MeshStandardMaterial({ map, emissiveMap: emissive, emissive: 0xffffff, emissiveIntensity: 1.05, vertexColors: true, roughness: 0.85 });
  KIT.REG?.fillers?.push(mat);
  const mesh = new THREE.Mesh(mergeGeometries(geos), mat);
  mesh.castShadow = mesh.receiveShadow = true;
  mesh.userData.windowMat = mat;
  return mesh;
}
function treeMeshes(list, rand) {
  const g = new THREE.Group(), m = new THREE.Matrix4(), q = new THREE.Quaternion(), p = new THREE.Vector3(), s = new THREE.Vector3(), up = new THREE.Vector3(0, 1, 0), col = new THREE.Color();
  const trunks = new THREE.InstancedMesh(new THREE.CylinderGeometry(0.2, 0.3, 4, 5).translate(0, 2, 0), KIT.std("#4a3a2e", 0.9), list.length);
  const leaves = new THREE.InstancedMesh(new THREE.IcosahedronGeometry(2.6, 0).translate(0, 5.6, 0), new THREE.MeshStandardMaterial({ color: "#ffffff", roughness: 0.85, flatShading: true }), list.length);
  const greens = ["#2f5d3a", "#3b6b3f", "#2a5232", "#46704a", "#355e45"];
  list.forEach(([x, z, k], i) => {
    m.compose(p.set(x, 0, z), q.setFromAxisAngle(up, rand() * 6.3), s.set(k, k, k));
    trunks.setMatrixAt(i, m); leaves.setMatrixAt(i, m); leaves.setColorAt(i, col.set(greens[i % greens.length]));
  });
  trunks.castShadow = leaves.castShadow = true;
  g.add(trunks, leaves);
  return g;
}

// ---------- 每幀：卡車、排隊、標籤 ----------
function truckAt(r, t) {
  const L = r.list, W = r.pts;
  for (let i = 0; i < L.length; i++) {
    const a = toMin(L[i].arrive), l = toMin(L[i].leave || L[i].arrive) + 0.999;
    if (t >= a && t <= l) {
      const nx = W[i + 1] || W[i], px = W[i - 1] || W[i];
      return { w: W[i], parked: true, dir: [nx[0] - px[0], nx[1] - px[1]] };
    }
    const n = L[i + 1];
    if (n && t > l && t < toMin(n.arrive)) {
      // 沿「先橫再直」的折線走
      const a0 = W[i], b0 = W[i + 1];
      const legs = Math.abs(b0[0] - a0[0]) > 6 && Math.abs(b0[1] - a0[1]) > 6 ? [a0, [b0[0], a0[1]], b0] : [a0, b0];
      const lens = legs.slice(1).map((p, k) => Math.hypot(p[0] - legs[k][0], p[1] - legs[k][1]));
      let d = ((t - l) / (toMin(n.arrive) - l)) * lens.reduce((x, y) => x + y, 0);
      for (let k = 0; k < lens.length; k++) {
        if (d <= lens[k] || k === lens.length - 1) {
          const f = lens[k] ? Math.min(1, d / lens[k]) : 1, A = legs[k], B = legs[k + 1];
          return { w: [A[0] + (B[0] - A[0]) * f, A[1] + (B[1] - A[1]) * f], parked: false, dir: [B[0] - A[0], B[1] - A[1]] };
        }
        d -= lens[k];
      }
    }
  }
  return null;
}

function stopState(s) {
  return s.visits.map((v) => ({ v, st: opt.status(v) })).sort((a, b) => a.st.sort - b.st.sort)[0];
}
const TAG_BG = { here: "#5ED3EF", soon: "#FFC857", done: "#56606b", "": "#EDF2F5" };

function refreshStops() {
  if (!view) return;
  for (const s of view.stops) {
    const { v, st } = stopState(s);
    s.state = st;
    const text = st.cls === "done" ? "收完" : v.arrive;
    const key = text + st.cls;
    if (s.tagText !== key) {
      s.tagText = key;
      s.tag.material.map?.dispose();
      s.tag.material.map = labelTexture(text, TAG_BG[st.cls] ?? "#EDF2F5", st.cls === "done" ? "#c4cdd4" : "#0b111b");
      s.tag.material.needsUpdate = true;
    }
  }
}

let trucksShown = -1, lastNote = "";
function frame(t) {
  if (!view) return;
  const off = NO_SERVICE_DAYS.includes(NOW().getDay());
  const tm = nowMinF();
  let used = 0;
  if (!off) for (const r of view.routes) {
    const at = truckAt(r, tm);
    if (!at || Math.hypot(at.w[0], at.w[1]) > RADIUS + 30) continue;
    if (!truckPool[used]) { const tr = makeTruck(); truckPool.push(tr); townGroup.add(tr); tr.userData.lights.forEach((m) => (m.visible = nightK > 0.3)); }
    const tr = truckPool[used++];
    if (tr.parent !== townGroup) townGroup.add(tr);
    tr.visible = true;
    // 靠右行駛：往路的右側偏 2 公尺
    const L = Math.hypot(at.dir[0], at.dir[1]) || 1;
    tr.position.set(at.w[0] - (at.dir[1] / L) * 2, 0, at.w[1] + (at.dir[0] / L) * 2);
    if (L > 0.5) tr.rotation.y = Math.atan2(at.dir[0], at.dir[1]);
    tr.userData.beacon.visible = at.parked ? (t % 0.8) < 0.4 : false;
    tr.position.y = at.parked ? 0 : Math.abs(Math.sin(t * 18)) * 0.04;
  }
  for (let i = used; i < truckPool.length; i++) truckPool[i].visible = false;
  if (used !== trucksShown) { trucksShown = used; opt.onTrucks && opt.onTrucks(used, off); }

  // 排隊：快來了 2 人、車在 4 人，站在站牌旁邊面向馬路
  let k = 0;
  for (const s of view.stops) {
    const n = s.state ? (s.state.cls === "here" ? 4 : s.state.cls === "soon" ? 2 : 0) : 0;
    for (let i = 0; i < 4; i++, k++) {
      if (i >= n) { people.setPose(k, { hidden: true }); continue; }
      const pose = KIT.walkPose(0, false, t + k * 0.7, k);
      people.setPose(k, { x: s.w[0] + 2.2 + i * 1.6 * BIG * 0.6, y: 0, z: s.w[1] + 1.5, yaw: Math.PI, scale: BIG, ...pose });
    }
  }
  people.commit();
}

// ---------- 迴圈 ----------
let last = 0;
function loop(ms) {
  requestAnimationFrame(loop);
  if (document.hidden || !view) return;
  if (ms - last < 30) return; // 約 30 fps，省電
  last = ms;
  const t = ms / 1000;
  controls.update();
  frame(t);
  KIT.animate(t);
  composer.render();
}

function hourNow() {
  const q = new URLSearchParams(location.search).get("period");
  if (q) return { day: 12, dusk: 17.6, night: 21 }[q] ?? 12;
  const d = NOW(); return d.getHours() + d.getMinutes() / 60;
}

// 讓畫面寬度大約看得到 width 公尺（手機直立時寬度是限制）
function frameCamera(width = 200) {
  const vf = THREE.MathUtils.degToRad(camera.fov);
  const hf = 2 * Math.atan(Math.tan(vf / 2) * camera.aspect);
  const dist = Math.min(controls.maxDistance, Math.max((width / 2) / Math.tan(Math.min(hf, vf) / 2), 160));
  controls.target.set(0, 0, dist * 0.16);
  camera.position.set(0, dist * 0.78, dist * 0.82);
  controls.update();
}

function pick(clientX, clientY) {
  const r = renderer.domElement.getBoundingClientRect();
  raycaster.setFromCamera(new THREE.Vector2(((clientX - r.left) / r.width) * 2 - 1, -((clientY - r.top) / r.height) * 2 + 1), camera);
  const hit = raycaster.intersectObjects(stopMeshes, false)[0];
  if (hit) opt.onStop && opt.onStop(hit.object.userData.key);
}

// ---------- 對外（與舊版 town.js 相同的介面） ----------
window.TOWN = {
  init(host, options) {
    opt = options;
    trips = buildTrips(opt.points);
    setupRenderer(host);
    let down = null;
    renderer.domElement.addEventListener("pointerdown", (e) => (down = [e.clientX, e.clientY]));
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 6) pick(e.clientX, e.clientY);
      down = null;
    });
    setInterval(() => applyTime(hourNow()), 60000);
    requestAnimationFrame(loop);
  },
  setCenter(latlng) {
    center = latlng;
    view = prepare();
    build();
    refreshStops();
    frameCamera();
    trucksShown = -1;
    return view;
  },
  refresh() { refreshStops(); },
  zoom(k) {
    const off = camera.position.clone().sub(controls.target).multiplyScalar(k);
    if (off.length() < controls.minDistance || off.length() > controls.maxDistance) return;
    camera.position.copy(controls.target).add(off);
  },
  focus(key) {
    const s = view && (view.stops.find((t) => t.key === key) || view.stops.find((t) => t.visits.some((v) => `${v.lat},${v.lng}` === key)));
    if (!s) return;
    const off = camera.position.clone().sub(controls.target);
    controls.target.set(s.w[0], 0, s.w[1]);
    camera.position.copy(controls.target).add(off.setLength(Math.min(off.length(), 320)));
  },
  stopOf(key) { return view && view.stops.find((s) => s.key === key); },
  setHour(h) { applyTime(h); },
  setOSM(data) { osm = data; if (view) { build(); refreshStops(); } },
  setLayers(l) { Object.assign(layers, l); if (view) { build(); refreshStops(); } },
  hasOSM() { return !!osm && !!center && Math.hypot(...toWorld(osm.center[0], osm.center[1])) < osm.radius - 150; },
  _debug() { return { stops: view?.stops.length, routes: view?.routes.length, cam: camera.position.toArray().map(Math.round), target: controls.target.toArray(), kids: townGroup?.children.length }; },
};
window.dispatchEvent(new Event("town-ready"));
