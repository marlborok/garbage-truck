"""抓臺北市（data.taipei）與新北市（data.ntpc.gov.tw）的垃圾車清運點，轉成精簡的 data/points.json。

兩市格式不同，統一成同一組欄位；days／recycle／food 是週日到週六 7 個字元，1＝那天有收。
臺北市：週三、週日停收，一般垃圾與資源回收同一天收。
新北市：每個點各自列出收一般垃圾、資源回收、廚餘的星期；只有抵達時間，離開時間以抵達後 2 分鐘估計。

只用標準函式庫，GitHub Actions 與本機都能直接跑：
    python scripts/fetch_data.py
"""
import json
import sys
import urllib.request
from pathlib import Path

DATASET = "a6e90031-7ec4-4089-afb5-361a4efe7202"
URL = "https://data.taipei/api/v1/dataset/{id}?scope=resourceAquire&limit={limit}&offset={offset}"
PAGE = 1000
OUT = Path(__file__).resolve().parent.parent / "data" / "points.json"


def get(offset):
    url = URL.format(id=DATASET, limit=PAGE, offset=offset)
    req = urllib.request.Request(url, headers={"User-Agent": "garbage-truck-pwa"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["result"]


NTPC = "https://data.ntpc.gov.tw/api/datasets/EDC3AD26-8AE7-4916-A00B-BC6048D19BF8/json?page={page}&size={size}"
WEEK = ["sunday", "monday", "tuesday", "wednesday", "thursday", "friday", "saturday"]
TPE_DAYS = "0110111"


def ntpc_rows():
    rows, page = [], 0
    while True:
        req = urllib.request.Request(NTPC.format(page=page, size=1000), headers={"User-Agent": "garbage-truck-pwa"})
        with urllib.request.urlopen(req, timeout=60) as r:
            got = json.load(r)
        rows += got
        if len(got) < 1000:
            return rows
        page += 1


def plus(hm, k):
    h, m = map(int, hm.split(":"))
    t = min(h * 60 + m + k, 23 * 60 + 59)
    return f"{t // 60:02d}:{t % 60:02d}"


def hhmm(s):
    s = (s or "").strip().zfill(4)
    return f"{s[:2]}:{s[2:]}" if s.isdigit() and len(s) == 4 else ""


def main():
    rows, offset = [], 0
    while True:
        res = get(offset)
        rows += res["results"]
        offset += PAGE
        if offset >= res["count"]:
            break

    points, updated = [], ""
    for r in rows:
        try:
            lat, lng = float(r["緯度"]), float(r["經度"])
        except (TypeError, ValueError):
            continue
        updated = max(updated, (r.get("_importdate") or {}).get("date", "")[:10])
        points.append([
            round(lat, 6), round(lng, 6),
            hhmm(r.get("抵達時間")), hhmm(r.get("離開時間")),
            (r.get("地點") or "").replace("臺北市", "", 1).strip(),
            r.get("行政區", ""), r.get("里別", ""),
            r.get("路線", ""), r.get("車次", ""), r.get("車號", ""),
            "臺北市", TPE_DAYS, TPE_DAYS, TPE_DAYS,
        ])
    n_tpe = len(points)

    for r in ntpc_rows():
        try:
            lat, lng = float(r["latitude"]), float(r["longitude"])
        except (TypeError, ValueError, KeyError):
            continue
        t = (r.get("time") or "").strip()
        if not (25.35 > lat > 24.6 and 122.1 > lng > 121.2) or len(t) != 5:
            continue
        days = lambda kind: "".join("1" if r.get(kind + d) == "Y" else "0" for d in WEEK)
        points.append([
            round(lat, 6), round(lng, 6), t, plus(t, 2),
            (r.get("name") or "").strip(), r.get("city", ""), r.get("village", ""),
            (r.get("linename") or "").strip(), "", r.get("lineid", ""),
            "新北市", days("garbage"), days("recycling"), days("foodscraps"),
        ])

    if n_tpe < 1000 or len(points) - n_tpe < 1000:  # 資料異常時不要覆蓋好的檔案
        sys.exit(f"只拿到 {len(points)} 筆，疑似異常，不寫檔")

    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(json.dumps(
        {"updated": updated, "fields": ["lat", "lng", "arrive", "leave", "addr",
                                        "district", "village", "route", "trip", "plate",
                                        "city", "days", "recycle", "food"],
         "points": points},
        ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"臺北市 {n_tpe}、新北市 {len(points) - n_tpe} 筆 → {OUT}（{OUT.stat().st_size // 1024} KB，臺北資料日期 {updated}）")
    write_tiles()


# ---------- 分格：網頁只載入附近幾格 ----------
TILE = 0.04          # 約 4 公里一格
TILES = OUT.parent / "tiles"


def tile_of(lat, lng):
    return f"{int(lat // TILE)}_{int(lng // TILE)}"


def write_tiles():
    """依格子切檔。一條路線（同一趟車）整條放進它經過的每一格，畫路線時才不會斷掉。"""
    j = json.loads(OUT.read_text(encoding="utf-8"))
    f = j["fields"]
    ri, ti, pi, ci = f.index("route"), f.index("trip"), f.index("plate"), f.index("city")
    trips = {}
    for p in j["points"]:
        trips.setdefault((p[ci], p[ri], p[ti], p[pi]), []).append(p)
    tiles = {}
    for pts in trips.values():
        for k in {tile_of(p[0], p[1]) for p in pts}:
            tiles.setdefault(k, []).extend(pts)
    if TILES.exists():
        for old in TILES.glob("*.json"):
            old.unlink()
    TILES.mkdir(exist_ok=True)
    sizes = []
    for k, pts in tiles.items():
        path = TILES / f"{k}.json"
        path.write_text(json.dumps({"fields": f, "points": pts}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
        sizes.append(path.stat().st_size)
    (OUT.parent / "index.json").write_text(json.dumps(
        {"updated": j["updated"], "tile": TILE, "tiles": sorted(tiles)}, separators=(",", ":")), encoding="utf-8")
    print(f"{len(tiles)} 格，最大 {max(sizes) // 1024} KB、平均 {sum(sizes) // len(sizes) // 1024} KB → {TILES}")


if __name__ == "__main__":
    if "--split" in sys.argv:   # 只重新切格，不重抓
        write_tiles()
    else:
        main()
