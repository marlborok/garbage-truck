"""抓台北市的四大超商（7-ELEVEN、全家、萊爾富、OK）位置，存成 data/stores.json。

資料：© OpenStreetMap contributors（ODbL）
    python scripts/fetch_stores.py
"""
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

APIS = ["https://overpass-api.de/api/interpreter", "https://overpass.kumi.systems/api/interpreter",
        "https://maps.mail.ru/osm/tools/overpass/api/interpreter"]
OUT = Path(__file__).resolve().parent.parent / "data" / "stores.json"

QUERY = """[out:json][timeout:120];
area["name"="臺北市"]["admin_level"="4"]->.tp;
( nwr["shop"="convenience"](area.tp); );
out tags center;"""

# 依 brand / name 判斷品牌
BRANDS = [
    ("711", ("7-eleven", "7-11", "統一超商", "7eleven")),
    ("fami", ("familymart", "family mart", "全家")),
    ("hilife", ("hi-life", "hilife", "萊爾富")),
    ("ok", ("okmart", "ok mart", "ok超商", "ok便利")),
]


def brand_of(t):
    s = " ".join(t.get(k, "") for k in ("brand", "brand:en", "brand:zh", "name", "name:en", "name:zh", "operator")).lower()
    for code, keys in BRANDS:
        if any(k in s for k in keys):
            return code
    return None


def main():
    body = urllib.parse.urlencode({"data": QUERY}).encode()
    els = None
    for api in APIS:
        try:
            req = urllib.request.Request(api, data=body, headers={"User-Agent": "garbage-truck-pwa/0.1"})
            with urllib.request.urlopen(req, timeout=180) as r:
                els = json.load(r)["elements"]
            break
        except Exception as e:
            print(f"{api}：{e}", file=sys.stderr)
    if els is None:
        sys.exit("所有 Overpass 伺服器都失敗，稍後再試")
    out, count = [], {}
    for e in els:
        t = e.get("tags", {})
        b = brand_of(t)
        if not b:
            continue
        lat = e.get("lat") or e.get("center", {}).get("lat")
        lng = e.get("lon") or e.get("center", {}).get("lon")
        if lat is None:
            continue
        name = t.get("branch") or t.get("name", "")
        out.append([round(lat, 6), round(lng, 6), b, name])
        count[b] = count.get(b, 0) + 1
    if len(out) < 300:
        sys.exit(f"只抓到 {len(out)} 家，不覆蓋舊檔")
    OUT.write_text(json.dumps({"license": "© OpenStreetMap contributors (ODbL)", "fields": ["lat", "lng", "brand", "name"],
                               "stores": out}, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"{len(out)} 家 {count} → {OUT}（{OUT.stat().st_size // 1024} KB）")


if __name__ == "__main__":
    main()
