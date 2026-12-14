"""用 Pillow 畫 PWA 的 PNG 圖示（與 icons/icon.svg 同一隻小卡車）。"""
from pathlib import Path
from PIL import Image, ImageDraw

INK, SUN, MINT, PINK, SKY = "#2E3A33", "#FFD84D", "#7BD389", "#FF9AA2", "#BDE7FF"
OUT = Path(__file__).resolve().parent.parent / "icons"

def draw(size, maskable=False):
    S = 4 * size
    im = Image.new("RGBA", (S, S), SUN if maskable else (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    if not maskable:
        d.rounded_rectangle([0, 0, S, S], radius=S * 0.21, fill=SUN)
    k = S / 512 * (0.8 if maskable else 1)
    ox, oy = S / 2 - 256 * k + 46 * k, S / 2 - 256 * k + 120 * k
    u = 3.5 * k
    P = lambda x, y: (ox + x * u, oy + y * u)
    w = max(1, int(3 * u))
    d.rounded_rectangle([*P(6, 18), *P(76, 58)], radius=10 * u, fill=MINT, outline=INK, width=w)
    d.polygon([P(76, 30), P(98, 30), P(112, 46), P(112, 58), P(76, 58)], fill="#fff", outline=INK, width=w)
    d.rounded_rectangle([*P(84, 34), *P(98, 44)], radius=3 * u, fill=SKY, outline=INK, width=int(2.5 * u))
    for cx, cy, r, c in [(30, 36, 3.5, INK), (50, 36, 3.5, INK), (24, 44, 4, PINK), (56, 44, 4, PINK), (28, 62, 9, INK), (92, 62, 9, INK)]:
        d.ellipse([*P(cx - r, cy - r), *P(cx + r, cy + r)], fill=c)
    d.arc([*P(34, 38), *P(46, 50)], 20, 160, fill=INK, width=w)
    return im.resize((size, size), Image.LANCZOS)

for s in (192, 512):
    draw(s).save(OUT / f"icon-{s}.png")
draw(512, maskable=True).save(OUT / "icon-maskable.png")
print("ok")
