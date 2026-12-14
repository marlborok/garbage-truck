"""產生等角（isometric）垃圾車 SVG：icons/truck-iso.svg

用簡單的 3D 方塊組出車子，再投影成等角圖；車頭朝左下。往右開時前端用 CSS 左右翻轉。
座標：L＝車長方向（往車尾、畫面右上），W＝車寬方向（畫面右下），Z＝高度。
    python scripts/make_truck.py
"""
import math
from pathlib import Path

OUT = Path(__file__).resolve().parent.parent / "icons" / "truck-iso.svg"
C, S = math.cos(math.radians(30)), 0.5
OX, OY = 30, 64   # 原點在畫面上的位置


def P(l, w, z):
    return (OX + (l + w) * C, OY + (w - l) * S - z)


def poly(pts, fill, stroke="#2b2418", sw=0.6, extra=""):
    d = " ".join(f"{x:.1f},{y:.1f}" for x, y in pts)
    return f'<polygon points="{d}" fill="{fill}" stroke="{stroke}" stroke-width="{sw}" stroke-linejoin="round"{extra}/>'


def shade(hexc, k):
    r, g, b = (int(hexc[i:i + 2], 16) for i in (1, 3, 5))
    f = lambda v: max(0, min(255, round(v * k)))
    return f"#{f(r):02x}{f(g):02x}{f(b):02x}"


def box(l0, w0, z0, dl, dw, dz, col, top=1.12, front=1.0, side=0.78):
    """畫看得到的三個面：頂面、前面（L=l0，朝左下）、側面（W=w0+dw，朝右下）"""
    l1, w1, z1 = l0 + dl, w0 + dw, z0 + dz
    return [
        poly([P(l0, w0, z1), P(l1, w0, z1), P(l1, w1, z1), P(l0, w1, z1)], shade(col, top)),
        poly([P(l0, w0, z0), P(l0, w1, z0), P(l0, w1, z1), P(l0, w0, z1)], shade(col, front)),
        poly([P(l0, w1, z0), P(l1, w1, z0), P(l1, w1, z1), P(l0, w1, z1)], shade(col, side)),
    ]


def face_side(l0, l1, z0, z1, w, col, **kw):    # 側面上的一塊（貼在 W=w 平面）
    return poly([P(l0, w, z0), P(l1, w, z0), P(l1, w, z1), P(l0, w, z1)], col, **kw)


def face_front(w0, w1, z0, z1, l, col, **kw):   # 前面上的一塊（貼在 L=l 平面）
    return poly([P(l, w0, z0), P(l, w1, z0), P(l, w1, z1), P(l, w0, z1)], col, **kw)


def wheel(l, w, r=4.6):
    pts = [P(l + r * math.cos(a), w, 4.6 + r * math.sin(a)) for a in [i * math.pi / 10 for i in range(20)]]
    hub = [P(l + 1.9 * math.cos(a), w + 0.1, 4.6 + 1.9 * math.sin(a)) for a in [i * math.pi / 8 for i in range(16)]]
    return [poly(pts, "#1c1d20", "#0c0c0d", 0.8), poly(hub, "#a9adb3", "#55585e", 0.5)]


Y, G, K = "#f4b81c", "#3c9a4a", "#2a2c30"
parts = []
# 地面陰影
parts.append(poly([P(-3, -2, 0), P(70, -2, 0), P(70, 26, 0), P(-3, 26, 0)], "rgba(0,0,0,.32)", "none", 0))
# 底盤
parts += box(3, 2, 3, 62, 20, 4, K)
# 後方壓縮斗（最遠，先畫）
parts += box(58, 1, 5, 11, 22, 25, "#e9a912")
parts.append(face_side(60, 68, 6, 13, 23, "#2b2b2b"))
for i in range(4):
    parts.append(face_side(60 + i * 2, 61 + i * 2, 6, 13, 23.05, "#f2c94c" if i % 2 else "#2b2b2b", sw=0))
# 車斗：主體＋上方圓弧感（再疊一層窄一點的頂）
parts += box(21, 1, 8, 37, 22, 24, Y)
parts += box(23, 3, 32, 33, 18, 4, Y, top=1.2)
parts += box(25, 9, 36, 29, 6, 1.2, G, top=1.05)           # 頂部綠色飾條
for k in range(6):                                          # 側面肋條
    l = 25 + k * 6
    parts.append(f'<path d="M{P(l,23,9)[0]:.1f},{P(l,23,9)[1]:.1f} L{P(l,23,31)[0]:.1f},{P(l,23,31)[1]:.1f}" stroke="#b8860b" stroke-width="1.1"/>')
parts.append(face_side(21, 58, 8, 11, 23.02, G, sw=0))       # 綠色裙邊
for k in range(12):                                         # 紅白警示條
    parts.append(face_side(22 + k * 3, 25 + k * 3, 11, 15, 23.04, "#e23b2e" if k % 2 == 0 else "#ffffff", sw=0))
# 車頭
parts += box(0, 1, 4, 19, 22, 20, Y)
parts += box(1, 2, 24, 16, 20, 2.2, Y, top=1.18)
parts.append(face_front(3, 21, 13, 22, 0, "#2c4256", sw=0.5))                      # 擋風玻璃
parts.append(face_front(4, 9, 17, 21, -0.05, "#a8d4f5", sw=0, extra=' opacity=".7"'))  # 反光
parts.append(face_side(9, 17, 13, 21, 23, "#2c4256", sw=0.5))                       # 側窗
parts.append(face_front(6, 18, 6, 10, -0.02, "#3a3d42", sw=0.4))                    # 水箱罩
for w0 in (2.5, 18.5):                                                                # 大燈
    parts.append(face_front(w0, w0 + 3, 7, 10, -0.04, "#fff3c4", sw=0.4))
parts.append(face_front(10, 14, 4.5, 6, -0.04, "#f5f5f5", sw=0.3))                  # 車牌
# 輪胎（側面看得到的三顆）
for l in (9, 43, 52):
    parts += wheel(l, 23.2)
# 警示燈（class="lamp" 讓停車時閃爍）
for l, w, z in ((8, 11, 26.2), (62, 11, 30)):
    parts += [s.replace("<polygon", '<polygon class="lamp"') for s in box(l, w, z, 2.4, 2.4, 2.6, "#ff9a1f", top=1.25)]

xs = [float(v.split(",")[0]) for s in parts for v in __import__("re").findall(r"(-?[\d.]+,-?[\d.]+)", s)]
ys = [float(v.split(",")[1]) for s in parts for v in __import__("re").findall(r"(-?[\d.]+,-?[\d.]+)", s)]
x0, y0, x1, y1 = min(xs) - 1, min(ys) - 1, max(xs) + 1, max(ys) + 1
svg = (f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="{x0:.1f} {y0:.1f} {x1 - x0:.1f} {y1 - y0:.1f}">'
       + "".join(parts) + "</svg>\n")
OUT.write_text(svg, encoding="utf-8")
print(f"{OUT}  viewBox {x1 - x0:.0f}×{y1 - y0:.0f}  {len(svg) // 1024} KB")
