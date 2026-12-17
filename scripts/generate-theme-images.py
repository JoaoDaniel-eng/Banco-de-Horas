#!/usr/bin/env python3
"""Gera as ilustrações próprias dos temas da Personalização.

Arte vetorial desenhada por código (sem imagens de terceiros, sem pessoas e
sem texto), renderizada em 1600x640, codificada em WebP e embutida em SVG
(texto, para o push pelo conector do GitHub) em public/themes/. Requer Pillow:  python3 scripts/generate-theme-images.py
"""
import base64
import io
import math
import random
from pathlib import Path

from PIL import Image, ImageChops, ImageDraw, ImageFilter

W, H, S = 1600, 640, 2  # supersampling 2x para bordas suaves
OUT = Path(__file__).resolve().parent.parent / "public" / "themes"


def lerp(a, b, t):
    return tuple(int(a[i] + (b[i] - a[i]) * t) for i in range(3))


def canvas(top, mid, bottom):
    img = Image.new("RGB", (W * S, H * S))
    d = ImageDraw.Draw(img, "RGBA")
    for y in range(H * S):
        t = y / (H * S - 1)
        color = lerp(top, mid, t * 2) if t < 0.5 else lerp(mid, bottom, (t - 0.5) * 2)
        d.line([(0, y), (W * S, y)], fill=color)
    return img, d


def xy(points):
    return [(x * S, y * S) for x, y in points]


def ellipse(d, box, fill):
    d.ellipse([box[0] * S, box[1] * S, box[2] * S, box[3] * S], fill=fill)


def circle(d, cx, cy, r, fill):
    ellipse(d, (cx - r, cy - r, cx + r, cy + r), fill)


def glow(base, cx, cy, r, color, alpha=110):
    layer = Image.new("RGBA", base.size, (0, 0, 0, 0))
    ld = ImageDraw.Draw(layer)
    ld.ellipse([(cx - r) * S, (cy - r) * S, (cx + r) * S, (cy + r) * S], fill=color + (alpha,))
    base.alpha_composite(layer.filter(ImageFilter.GaussianBlur(60 * S)))


def hills(d, layers):
    for base_y, amp, phase, color in layers:
        pts = [(x, base_y + math.sin(x / 260 + phase) * amp + math.sin(x / 97 + phase * 2) * amp * 0.35)
               for x in range(0, W + 40, 40)]
        d.polygon(xy(pts + [(W, H), (0, H)]), fill=color)


def stars(d, rng, n, ymax=420, alpha=200):
    for _ in range(n):
        x, y, r = rng.uniform(0, W), rng.uniform(0, ymax), rng.uniform(1.2, 3.4)
        circle(d, x, y, r, (255, 255, 255, rng.randint(70, alpha)))


def pine(d, cx, base, h, color, trunk=(90, 60, 40, 255)):
    w = h * 0.54
    d.rectangle([ (cx - h * 0.035) * S, (base - h * 0.12) * S, (cx + h * 0.035) * S, base * S], fill=trunk)
    for frac, top_frac, wf in [(0.04, 0.46, 1.0), (0.32, 0.74, 0.76), (0.58, 1.0, 0.52)]:
        top = base - h * top_frac
        bot = base - h * frac
        d.polygon(xy([(cx - w * wf / 2, bot), (cx + w * wf / 2, bot), (cx, top)]), fill=color)


def heart(d, cx, cy, size, color):
    pts = []
    for i in range(80):
        t = i / 80 * 2 * math.pi
        x = 16 * math.sin(t) ** 3
        y = 13 * math.cos(t) - 5 * math.cos(2 * t) - 2 * math.cos(3 * t) - math.cos(4 * t)
        pts.append((cx + x * size / 16, cy - y * size / 16))
    d.polygon(xy(pts), fill=color)


def finish(img, name):
    img = img.convert("RGB").resize((W, H), Image.LANCZOS)
    OUT.mkdir(parents=True, exist_ok=True)
    buf = io.BytesIO()
    img.save(buf, "WEBP", quality=82, method=6)
    data = base64.b64encode(buf.getvalue()).decode()
    svg = (f'<svg xmlns="http://www.w3.org/2000/svg" width="{W}" height="{H}" '
           f'viewBox="0 0 {W} {H}"><image width="{W}" height="{H}" '
           f'href="data:image/webp;base64,{data}"/></svg>\n')
    path = OUT / name
    path.write_text(svg)
    print(name, path.stat().st_size)


def default():
    rng = random.Random(7)
    img, d = canvas((196, 232, 228), (140, 205, 198), (74, 150, 148))
    img = img.convert("RGBA"); d = ImageDraw.Draw(img, "RGBA")
    glow(img, 1240, 150, 260, (255, 240, 190), 150); d = ImageDraw.Draw(img, "RGBA")
    circle(d, 1240, 150, 74, (255, 244, 200, 235))
    circle(d, 1240, 150, 96, (255, 244, 200, 70))
    # arcos de relógio discretos
    for r, a in [(150, 90), (205, 55), (262, 32)]:
        d.arc([(1240 - r) * S, (150 - r) * S, (1240 + r) * S, (150 + r) * S], 110, 335,
              fill=(255, 255, 255, a), width=5 * S)
    for ang in range(0, 360, 30):
        x = 1240 + 150 * math.cos(math.radians(ang)); y = 150 + 150 * math.sin(math.radians(ang))
        circle(d, x, y, 5, (255, 255, 255, 150))
    hills(d, [(430, 34, 0.4, (92, 168, 158, 160)), (500, 30, 2.1, (52, 128, 124, 200)), (565, 24, 4.0, (30, 96, 96, 255))])
    for _ in range(46):  # folhinhas / pontos de luz
        x, y = rng.uniform(0, W), rng.uniform(470, 625)
        circle(d, x, y, rng.uniform(2, 5), (210, 245, 225, rng.randint(60, 170)))
    for x in range(60, W, 190):  # brotos
        d.arc([(x - 26) * S, 545 * S, (x + 26) * S, 625 * S], 200, 330, fill=(180, 235, 205, 190), width=5 * S)
    finish(img, "padrao.svg")


def christmas():
    rng = random.Random(25)
    img, d = canvas((10, 38, 52), (16, 74, 72), (24, 96, 66))
    img = img.convert("RGBA")
    glow(img, 1330, 120, 210, (255, 236, 180), 120); d = ImageDraw.Draw(img, "RGBA")
    circle(d, 1330, 120, 56, (255, 244, 205, 255)); circle(d, 1308, 104, 48, (14, 52, 62, 255))
    stars(d, rng, 130, 380)
    hills(d, [(470, 26, 1.0, (225, 240, 238, 255)), (545, 22, 3.2, (245, 250, 249, 255))])
    for cx, h, c in [(120, 300, (26, 128, 88, 255)), (300, 210, (34, 146, 100, 255)), (1080, 240, (30, 138, 94, 255)), (1470, 330, (22, 118, 80, 255))]:
        pine(d, cx, 585, h, c)
    # árvore principal decorada
    pine(d, 760, 610, 470, (24, 146, 92, 255))
    colors = [(224, 62, 78, 255), (246, 196, 84, 255), (96, 190, 230, 255), (250, 240, 220, 255)]
    for i in range(42):
        t = rng.random(); y = 205 + t * 355; spread = 14 + t * 104
        x = 760 + rng.uniform(-spread, spread)
        circle(d, x, y, rng.uniform(6, 10), colors[i % 4])
        circle(d, x - 3, y - 3, 2.6, (255, 255, 255, 200))
    # estrela no topo
    pts = []
    for i in range(10):
        r = 34 if i % 2 == 0 else 15; a = -math.pi / 2 + i * math.pi / 5
        pts.append((760 + r * math.cos(a), 138 + r * math.sin(a)))
    d.polygon(xy(pts), fill=(250, 205, 92, 255))
    # cordão de luzes
    for row, sag in [(70, 46), (128, 54)]:
        prev = None
        for x in range(-20, W + 21, 40):
            y = row + sag * math.sin((x % 400) / 400 * math.pi)
            if prev: d.line(xy([prev, (x, y)]), fill=(10, 30, 34, 200), width=3 * S)
            prev = (x, y)
            if x % 80 == 0:
                c = colors[(x // 80 + row) % 4]
                circle(d, x, y + 12, 17, c[:3] + (70,)); circle(d, x, y + 12, 8, c)
    # presentes
    for x, y, w, c in [(560, 560, 74, (196, 48, 64, 255)), (880, 568, 62, (36, 116, 150, 255)), (640, 582, 52, (232, 168, 64, 255))]:
        d.rounded_rectangle([x * S, y * S, (x + w) * S, (y + w * 0.72) * S], 8 * S, fill=c)
        d.rectangle([(x + w / 2 - 6) * S, y * S, (x + w / 2 + 6) * S, (y + w * 0.72) * S], fill=(250, 240, 214, 255))
    stars(d, rng, 90, 640, 170)  # neve
    finish(img, "natal.svg")


def halloween():
    rng = random.Random(31)
    img, d = canvas((26, 16, 54), (58, 28, 88), (96, 42, 92))
    img = img.convert("RGBA")
    glow(img, 1210, 150, 280, (255, 176, 92), 130); d = ImageDraw.Draw(img, "RGBA")
    circle(d, 1210, 150, 92, (250, 214, 150, 255))
    for cx, cy, r in [(1175, 120, 16), (1245, 185, 12), (1218, 105, 9)]:
        circle(d, cx, cy, r, (238, 192, 128, 255))
    stars(d, rng, 90, 360, 160)
    # morcegos
    for cx, cy, s in [(300, 120, 34), (470, 180, 26), (820, 95, 30), (980, 210, 22), (140, 230, 24)]:
        for sign in (-1, 1):
            pts = [(cx, cy), (cx + sign * s * 0.55, cy - s * 0.42), (cx + sign * s, cy - s * 0.1),
                   (cx + sign * s * 0.72, cy + s * 0.16), (cx + sign * s * 0.38, cy + s * 0.05)]
            d.polygon(xy(pts), fill=(18, 10, 34, 255))
        ellipse(d, (cx - 7, cy - 9, cx + 7, cy + 12), (18, 10, 34, 255))
    hills(d, [(500, 24, 0.8, (38, 22, 62, 255)), (565, 18, 2.6, (24, 14, 42, 255))])
    # casa mal-assombrada
    hx, hy = 180, 560
    d.rectangle([hx * S, (hy - 210) * S, (hx + 250) * S, hy * S], fill=(30, 18, 52, 255))
    d.polygon(xy([(hx - 26, hy - 205), (hx + 276, hy - 205), (hx + 125, hy - 320)]), fill=(20, 12, 40, 255))
    d.rectangle([(hx + 168) * S, (hy - 330) * S, (hx + 228) * S, (hy - 205) * S], fill=(30, 18, 52, 255))
    d.polygon(xy([(hx + 158, hy - 328), (hx + 238, hy - 328), (hx + 198, hy - 405)]), fill=(20, 12, 40, 255))
    for wx, wy in [(hx + 42, hy - 168), (hx + 150, hy - 150), (hx + 182, hy - 300), (hx + 60, hy - 84)]:
        d.rounded_rectangle([wx * S, wy * S, (wx + 36) * S, (wy + 52) * S], 16 * S, fill=(250, 188, 84, 255))
        d.line(xy([(wx + 18, wy), (wx + 18, wy + 52)]), fill=(60, 34, 60, 255), width=4 * S)
    d.rounded_rectangle([(hx + 102) * S, (hy - 96) * S, (hx + 152) * S, hy * S], 22 * S, fill=(16, 9, 32, 255))
    # árvore seca
    def branch(x, y, ang, length, width):
        if length < 16 or width < 1: return
        x2, y2 = x + length * math.cos(ang), y + length * math.sin(ang)
        d.line(xy([(x, y), (x2, y2)]), fill=(16, 9, 32, 255), width=max(1, int(width)) * S)
        branch(x2, y2, ang - 0.42, length * 0.72, width * 0.68)
        branch(x2, y2, ang + 0.30, length * 0.76, width * 0.68)
    branch(1420, 600, -math.pi / 2, 150, 15)
    # abóboras
    def pumpkin(cx, cy, r):
        for off, shade in [(-0.55, 214), (-0.28, 232), (0, 244), (0.28, 232), (0.55, 214)]:
            ellipse(d, (cx + off * r - r * 0.52, cy - r * 0.78, cx + off * r + r * 0.52, cy + r * 0.78), (shade, 118, 34, 255))
        d.rectangle([(cx - 7) * S, (cy - r * 0.98) * S, (cx + 7) * S, (cy - r * 0.7) * S], fill=(74, 104, 48, 255))
        for ex in (-0.38, 0.38):
            d.polygon(xy([(cx + ex * r - r * 0.16, cy - r * 0.18), (cx + ex * r + r * 0.16, cy - r * 0.18), (cx + ex * r, cy - r * 0.42)]), fill=(40, 18, 30, 255))
        pts = [(cx - r * 0.5 + i * r * 0.125, cy + r * (0.28 if i % 2 else 0.44)) for i in range(9)]
        d.line(xy(pts), fill=(40, 18, 30, 255), width=max(3, int(r * 0.07)) * S)
    pumpkin(760, 540, 92); pumpkin(945, 568, 62); pumpkin(610, 580, 48)
    # cerca
    for x in range(1020, 1560, 54):
        d.polygon(xy([(x, 640), (x, 552), (x + 13, 536), (x + 26, 552), (x + 26, 640)]), fill=(20, 12, 40, 255))
    d.rectangle([1010 * S, 578 * S, 1570 * S, 592 * S], fill=(20, 12, 40, 255))
    finish(img, "halloween.svg")


def easter():
    rng = random.Random(12)
    img, d = canvas((255, 226, 232), (255, 240, 214), (196, 232, 200))
    img = img.convert("RGBA")
    glow(img, 300, 140, 260, (255, 214, 150), 150); d = ImageDraw.Draw(img, "RGBA")
    circle(d, 300, 140, 70, (255, 224, 150, 255))
    for cx, cy, s in [(620, 120, 1.0), (1080, 90, 0.8), (1380, 170, 1.15)]:
        for off, r in [(-70, 42), (0, 56), (72, 44), (20, 62)]:
            ellipse(d, (cx + (off - r) * s, cy - r * 0.62 * s, cx + (off + r) * s, cy + r * 0.62 * s), (255, 255, 255, 205))
    hills(d, [(420, 36, 0.6, (168, 218, 170, 255)), (505, 28, 2.4, (120, 196, 140, 255)), (575, 20, 4.2, (86, 168, 112, 255))])
    # ovos decorados
    def egg(cx, cy, w, h, base, deco):
        ellipse(d, (cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2), base)
        mask = Image.new("L", img.size, 0); md = ImageDraw.Draw(mask)
        md.ellipse([(cx - w / 2) * S, (cy - h / 2) * S, (cx + w / 2) * S, (cy + h / 2) * S], fill=255)
        layer = Image.new("RGBA", img.size, (0, 0, 0, 0)); ld = ImageDraw.Draw(layer)
        for i, yy in enumerate(range(int(cy - h / 2 + 26), int(cy + h / 2 - 10), 44)):
            pts = [(x, yy + 10 * math.sin((x - cx) / 26)) for x in range(int(cx - w / 2), int(cx + w / 2) + 1, 8)]
            ld.line(xy(pts), fill=deco, width=9 * S)
            for xx in range(int(cx - w / 2 + 22), int(cx + w / 2 - 8), 46):
                ld.ellipse([(xx - 7) * S, (yy + 18) * S, (xx + 7) * S, (yy + 32) * S], fill=deco)
        layer.putalpha(ImageChops.multiply(layer.split()[3], mask))
        img.alpha_composite(layer)
    egg(1050, 455, 190, 260, (250, 170, 196, 255), (255, 255, 255, 235))
    d = ImageDraw.Draw(img, "RGBA")
    egg(1265, 495, 150, 205, (150, 205, 240, 255), (255, 246, 200, 240)); d = ImageDraw.Draw(img, "RGBA")
    egg(875, 515, 120, 165, (255, 214, 130, 255), (240, 130, 160, 235)); d = ImageDraw.Draw(img, "RGBA")
    # coelhinho (silhueta fofa)
    bx, by = 480, 520
    for sign in (-1, 1):
        ellipse(d, (bx + sign * 44 - 26, by - 238, bx + sign * 44 + 26, by - 96), (255, 252, 250, 255))
        ellipse(d, (bx + sign * 44 - 13, by - 218, bx + sign * 44 + 13, by - 116), (250, 190, 205, 255))
    ellipse(d, (bx - 92, by - 60, bx + 92, by + 105), (255, 252, 250, 255))
    circle(d, bx, by - 88, 72, (255, 252, 250, 255))
    for ex in (-26, 26): circle(d, bx + ex, by - 98, 7, (70, 52, 60, 255))
    ellipse(d, (bx - 10, by - 78, bx + 10, by - 64), (244, 140, 165, 255))
    for cx in (-46, 46): ellipse(d, (bx + cx - 20, by - 72, bx + cx + 20, by - 48), (252, 205, 214, 220))
    # flores
    petal = [(250, 150, 185, 255), (255, 255, 255, 255), (252, 205, 92, 255), (190, 160, 235, 255)]
    for i in range(60):
        x, y = rng.uniform(0, W), rng.uniform(500, 628); r = rng.uniform(6, 11); c = petal[i % 4]
        for a in range(0, 360, 72):
            circle(d, x + r * math.cos(math.radians(a)), y + r * math.sin(math.radians(a)) * 0.7, r * 0.72, c)
        circle(d, x, y, r * 0.5, (250, 190, 70, 255))
    finish(img, "pascoa.svg")


def new_year():
    rng = random.Random(1)
    img, d = canvas((8, 14, 44), (22, 30, 78), (52, 40, 104))
    img = img.convert("RGBA")
    stars(d, rng, 150, 430)
    def firework(cx, cy, r, color):
        glow(img, cx, cy, r * 1.15, color, 70)
        dd = ImageDraw.Draw(img, "RGBA")
        for i in range(26):
            a = i / 26 * 2 * math.pi + rng.uniform(-0.05, 0.05)
            r1, r2 = r * rng.uniform(0.35, 0.55), r * rng.uniform(0.85, 1.05)
            dd.line(xy([(cx + r1 * math.cos(a), cy + r1 * math.sin(a)), (cx + r2 * math.cos(a), cy + r2 * math.sin(a))]),
                    fill=color + (235,), width=5 * S)
            circle(dd, cx + r2 * math.cos(a), cy + r2 * math.sin(a), 6, color + (255,))
        circle(dd, cx, cy, 10, (255, 250, 230, 255))
    firework(330, 180, 150, (250, 205, 92)); firework(800, 130, 185, (120, 205, 250))
    firework(1250, 200, 155, (250, 140, 180)); firework(1040, 330, 95, (160, 240, 200))
    firework(560, 330, 90, (200, 170, 250))
    d = ImageDraw.Draw(img, "RGBA")
    # skyline
    x = -10
    while x < W:
        w = rng.uniform(70, 140); h = rng.uniform(110, 260)
        d.rectangle([x * S, (640 - h) * S, (x + w) * S, 640 * S], fill=(10, 14, 38, 255))
        for wy in range(int(640 - h + 18), 620, 30):
            for wx in range(int(x + 14), int(x + w - 12), 28):
                if rng.random() < 0.55:
                    d.rectangle([wx * S, wy * S, (wx + 12) * S, (wy + 16) * S], fill=(252, 214, 120, rng.randint(140, 255)))
        x += w + rng.uniform(4, 18)
    # torre-relógio
    tx = 760
    d.rectangle([tx * S, 300 * S, (tx + 84) * S, 640 * S], fill=(14, 18, 48, 255))
    d.polygon(xy([(tx - 12, 302), (tx + 96, 302), (tx + 42, 238)]), fill=(14, 18, 48, 255))
    circle(d, tx + 42, 352, 34, (252, 240, 205, 255))
    d.line(xy([(tx + 42, 352), (tx + 42, 326)]), fill=(30, 34, 70, 255), width=6 * S)
    d.line(xy([(tx + 42, 352), (tx + 62, 360)]), fill=(30, 34, 70, 255), width=6 * S)
    # confete dourado
    for _ in range(90):
        x, y = rng.uniform(0, W), rng.uniform(0, 520)
        d.rectangle([x * S, y * S, (x + rng.uniform(5, 11)) * S, (y + 4) * S],
                    fill=rng.choice([(250, 205, 92, 230), (255, 255, 255, 200), (140, 215, 250, 220)]))
    finish(img, "ano-novo.svg")


def valentines():
    rng = random.Random(14)
    img, d = canvas((255, 214, 224), (252, 170, 192), (226, 104, 142))
    img = img.convert("RGBA")
    glow(img, 1180, 170, 300, (255, 240, 235), 140); d = ImageDraw.Draw(img, "RGBA")
    for _ in range(36):  # bokeh
        circle(d, rng.uniform(0, W), rng.uniform(0, 520), rng.uniform(10, 34), (255, 255, 255, rng.randint(18, 46)))
    hills(d, [(505, 30, 1.2, (238, 130, 162, 190)), (575, 22, 3.4, (214, 92, 128, 255))])
    # balões de coração
    balloons = [(330, 235, 105, (224, 62, 96, 255)), (545, 160, 78, (250, 120, 150, 255)),
                (1180, 215, 118, (214, 48, 88, 255)), (1395, 330, 72, (252, 150, 172, 255)),
                (860, 300, 62, (240, 96, 128, 255))]
    for cx, cy, s, c in balloons:
        pts = [(cx, cy + s * 0.95)]
        for i in range(1, 9):
            t = i / 8
            pts.append((cx + math.sin(t * 5 + cx) * 16, cy + s * 0.95 + t * 190))
        d.line(xy(pts), fill=(150, 52, 84, 200), width=3 * S)
        heart(d, cx, cy, s, c)
        ellipse(d, (cx - s * 0.52, cy - s * 0.52, cx - s * 0.14, cy - s * 0.16), (255, 255, 255, 110))
    for _ in range(34):
        heart(d, rng.uniform(30, W - 30), rng.uniform(40, 470), rng.uniform(11, 30),
              rng.choice([(255, 255, 255, 170), (224, 62, 96, 150), (252, 190, 205, 200)]))
    # rosas na base
    for i in range(46):
        x, y = rng.uniform(0, W), rng.uniform(545, 632); r = rng.uniform(10, 19)
        for rr, c in [(r, (196, 44, 80, 255)), (r * 0.7, (226, 80, 112, 255)), (r * 0.42, (248, 140, 165, 255))]:
            circle(d, x, y, rr, c)
        d.arc([(x - r * 0.5) * S, (y - r * 0.5) * S, (x + r * 0.5) * S, (y + r * 0.5) * S], 20, 300,
              fill=(160, 34, 66, 255), width=3 * S)
        ellipse(d, (x + r * 0.7, y + 2, x + r * 1.9, y + r * 0.75), (74, 150, 92, 255))
    finish(img, "namorados.svg")


def brazil():
    rng = random.Random(7)
    img, d = canvas((24, 110, 190), (36, 150, 170), (30, 150, 96))
    img = img.convert("RGBA")
    glow(img, 1280, 140, 270, (255, 226, 120), 145); d = ImageDraw.Draw(img, "RGBA")
    circle(d, 1280, 140, 72, (255, 222, 96, 255))
    for i in range(18):  # raios
        a = i / 18 * 2 * math.pi
        d.line(xy([(1280 + 92 * math.cos(a), 140 + 92 * math.sin(a)), (1280 + 128 * math.cos(a), 140 + 128 * math.sin(a))]),
               fill=(255, 226, 120, 190), width=7 * S)
    stars(d, rng, 60, 300, 150)
    # losango amarelo estilizado (inspirado na bandeira, sem reproduzi-la)
    d.polygon(xy([(420, 130), (760, 300), (420, 470), (80, 300)]), fill=(250, 205, 60, 235))
    circle(d, 420, 300, 96, (24, 96, 180, 255))
    d.arc([(420 - 118) * S, (300 - 52) * S, (420 + 118) * S, (300 + 78) * S], 205, 338, fill=(255, 255, 255, 245), width=17 * S)
    for _ in range(22):
        a, rr = rng.uniform(0, 2 * math.pi), rng.uniform(12, 78)
        circle(d, 420 + rr * math.cos(a), 300 + rr * math.sin(a) * 0.92, rng.uniform(2.5, 5), (255, 255, 255, 240))
    hills(d, [(475, 34, 0.9, (26, 140, 84, 220)), (555, 26, 2.8, (16, 110, 66, 255))])
    # folhas tropicais
    def leaf(cx, cy, length, ang, color):
        pts = []
        for i in range(21):
            t = i / 20
            wdt = math.sin(t * math.pi) * length * 0.20
            px, py = cx + length * t * math.cos(ang), cy + length * t * math.sin(ang)
            pts.append((px - wdt * math.sin(ang), py + wdt * math.cos(ang)))
        for i in range(20, -1, -1):
            t = i / 20
            wdt = math.sin(t * math.pi) * length * 0.20
            px, py = cx + length * t * math.cos(ang), cy + length * t * math.sin(ang)
            pts.append((px + wdt * math.sin(ang), py - wdt * math.cos(ang)))
        d.polygon(xy(pts), fill=color)
        d.line(xy([(cx, cy), (cx + length * math.cos(ang), cy + length * math.sin(ang))]),
               fill=(10, 80, 52, 200), width=4 * S)
    for cx, cy, ln, ang, c in [(60, 645, 330, -1.15, (20, 128, 76, 255)), (150, 650, 280, -0.72, (34, 156, 92, 255)),
                               (1540, 645, 340, -1.98, (18, 120, 72, 255)), (1440, 650, 290, -2.42, (36, 160, 94, 255)),
                               (830, 650, 230, -1.35, (24, 140, 82, 235)), (960, 652, 205, -1.85, (30, 150, 88, 235))]:
        leaf(cx, cy, ln, ang, c)
    # confete verde/amarelo/azul
    for _ in range(110):
        x, y = rng.uniform(0, W), rng.uniform(0, 540)
        c = rng.choice([(250, 215, 70, 235), (90, 220, 150, 230), (255, 255, 255, 215), (120, 200, 250, 225)])
        if rng.random() < 0.5:
            circle(d, x, y, rng.uniform(3, 6.5), c)
        else:
            d.rectangle([x * S, y * S, (x + rng.uniform(7, 13)) * S, (y + 4.5) * S], fill=c)
    finish(img, "independencia.svg")


if __name__ == "__main__":
    default(); christmas(); halloween(); easter(); new_year(); valentines(); brazil()
