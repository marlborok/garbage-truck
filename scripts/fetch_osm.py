"""從 OpenStreetMap（Overpass API）抓一塊區域的地標、道路、建築，存成小鎮用的精簡 JSON。

試驗用：先抓一個樣本區（預設台北車站附近），比較三種效果。
正式上線時改成把台北市切塊、由 GitHub Actions 定期產生，網頁只載入附近那一塊。

    python scripts/fetch_osm.py                      # 台北車站附近 500 公尺
    python scripts/fetch_osm.py 25.0418 121.5654 sample_101

資料授權：© OpenStreetMap contributors（ODbL）
"""
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

LAT, LNG, NAME = 25.0478, 121.5170, "sample"
RADIUS = 500
APIS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
OUT_DIR = Path(__file__).resolve().parent.parent / "data" / "osm"

ROADS = "motorway|trunk|primary|secondary|tertiary|unclassified|residential|living_street|service|pedestrian"


def query(lat, lng, r):
    a = f"(around:{r},{lat},{lng})"
    return f"""[out:json][timeout:90];
(
  way["building"]{a};
  way["highway"~"^({ROADS})$"]{a};
  node["name"]["railway"="station"]{a};
  node["name"]["station"="subway"]{a};
  node["name"]["amenity"~"^(school|hospital|clinic|police|post_office|library|place_of_worship|marketplace|bank|townhall)$"]{a};
  way["name"]["amenity"~"^(school|hospital|place_of_worship|marketplace|university|college)$"]{a};
  node["name"]["shop"~"^(convenience|supermarket|department_store|mall)$"]{a};
  way["name"]["shop"~"^(department_store|mall|supermarket)$"]{a};
  way["name"]["leisure"~"^(park|playground)$"]{a};
  node["name"]["tourism"~"^(attraction|museum|hotel)$"]{a};
  way["name"]["tourism"~"^(attraction|museum)$"]{a};
);
out tags geom;"""


def kind_of(t):
    if t.get("railway") == "station" or t.get("station") == "subway":
        return "station"
    if "shop" in t:
        return "shop"
    if t.get("leisure"):
        return "park"
    if t.get("amenity") in ("school", "university", "college", "library"):
        return "school"
    if t.get("amenity") in ("hospital", "clinic"):
        return "hospital"
    if t.get("amenity") == "place_of_worship":
        return "temple"
    if t.get("tourism") == "hotel":
        return "hotel"
    if t.get("tourism"):
        return "sight"
    return "public"


def height_of(t):
    for k in ("height", "building:height"):
        try:
            return round(float(str(t[k]).replace("m", "").strip()), 1)
        except (KeyError, ValueError):
            pass
    try:
        return round(float(t["building:levels"]) * 3.2, 1)
    except (KeyError, ValueError):
        return None


def main():
    lat, lng, name = LAT, LNG, NAME
    if len(sys.argv) >= 3:
        lat, lng = float(sys.argv[1]), float(sys.argv[2])
        name = sys.argv[3] if len(sys.argv) > 3 else f"{lat:.4f}_{lng:.4f}"
    body = urllib.parse.urlencode({"data": query(lat, lng, RADIUS)}).encode()
    els = None
    for api in APIS:  # 公用伺服器常忙，輪流試
        try:
            req = urllib.request.Request(api, data=body, headers={"User-Agent": "garbage-truck-pwa/0.1"})
            with urllib.request.urlopen(req, timeout=120) as r:
                els = json.load(r)["elements"]
            break
        except Exception as e:
            print(f"{api}：{e}", file=sys.stderr)
    if els is None:
        sys.exit("所有 Overpass 伺服器都失敗，稍後再試")

    rnd = lambda v: round(v, 6)
    buildings, roads, marks = [], [], []
    for e in els:
        t = e.get("tags", {})
        geom = [[rnd(p["lat"]), rnd(p["lon"])] for p in e.get("geometry", [])]
        if e["type"] == "way" and "building" in t and len(geom) >= 4:
            buildings.append({"g": geom, "h": height_of(t)})
        elif e["type"] == "way" and "highway" in t and len(geom) >= 2:
            roads.append({"g": geom, "t": t["highway"]})
        if "name" in t and not ("highway" in t):
            if e["type"] == "node":
                pos = [rnd(e["lat"]), rnd(e["lon"])]
            elif geom:
                pos = [rnd(sum(p[0] for p in geom) / len(geom)), rnd(sum(p[1] for p in geom) / len(geom))]
            else:
                continue
            if "building" in t and not any(k in t for k in ("amenity", "shop", "tourism", "leisure", "railway")):
                continue
            marks.append({"n": t["name"], "k": kind_of(t), "p": pos})

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    out = OUT_DIR / f"{name}.json"
    out.write_text(json.dumps({"center": [lat, lng], "radius": RADIUS, "license": "© OpenStreetMap contributors (ODbL)",
                               "buildings": buildings, "roads": roads, "landmarks": marks},
                              ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    with_h = sum(1 for b in buildings if b["h"])
    print(f"建築 {len(buildings)}（有高度 {with_h}）、道路 {len(roads)}、地標 {len(marks)} → {out}（{out.stat().st_size // 1024} KB）")


if __name__ == "__main__":
    main()
