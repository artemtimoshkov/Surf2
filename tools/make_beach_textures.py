"""
Bakes every texture of the beach into src/assets/beach. Needs numpy and Pillow.

    python3 tools/make_beach_textures.py            all of them
    python3 tools/make_beach_textures.py sand palm  just these

Maps called *_bumps keep the normal in red and green and the roughness (or, for sand,
the hollows) in blue. Where everything sits in a sheet must match src/render/atlas.ts.
"""
import os
import sys
import numpy as np
from paint import (Sheet, blur, curve, hexa, lettering, mix, noise, pack, resize, save, slopes, smooth)

OUT = os.path.join(os.path.dirname(__file__), '..', 'src', 'assets', 'beach')


def out(name):
    return os.path.join(OUT, name)


# ------------------------------------------------------------------ sand

def print_shape(h, size, at, angle, deep, left):
    """Press one bare foot into the height map `h` (metres). Wraps round."""
    n = h.shape[0]
    r = int(size * 0.95)
    yy, xx = np.mgrid[-r:r + 1, -r:r + 1].astype(float)
    c, s = np.cos(angle), np.sin(angle)
    u, v = (xx * c + yy * s) / size, (-xx * s + yy * c) / size * (1 if left else -1)
    d = foot(u, v)
    ix = np.ix_((np.arange(-r, r + 1) + int(at[1])) % n, (np.arange(-r, r + 1) + int(at[0])) % n)
    old = h[ix]
    hole = smooth(0.045, -0.035, d)
    rim = np.exp(-((d - 0.055) / 0.04) ** 2)
    h[ix] = old * (1 - 0.7 * hole) - deep * hole + deep * 0.4 * rim


def foot(u, v):
    """Distance to the edge of a footprint, 1 long, toes at +u. Negative inside."""
    def ball(cu, cv, ru, rv):
        return (np.hypot((u - cu) / ru, (v - cv) / rv) - 1) * min(ru, rv)
    heel, ball_, arch = ball(-0.34, 0.0, 0.15, 0.12), ball(0.16, -0.01, 0.17, 0.175), ball(-0.1, 0.05, 0.26, 0.09)
    d = np.minimum(np.minimum(heel, ball_), arch)
    for cu, cv, r in ((0.42, -0.12, 0.072), (0.42, -0.02, 0.05), (0.395, 0.06, 0.046), (0.36, 0.125, 0.042), (0.31, 0.18, 0.038)):
        d = np.minimum(d, ball(cu, cv, r, r * 0.9))
    return d


def sand():
    # Trodden sand: 6 m of old footprints, scuffs and lumps.
    n, metres = 1024, 6.0
    r = np.random.default_rng(3)
    h = noise(n, n, 150, 1, 2.4) * 0.007 + noise(n, n, 40, 2, 2.2) * 0.003
    walks = 26
    for i in range(walks):  # people who crossed here. The last ones left the freshest prints
        at, angle = r.random(2) * n, r.random() * 6.3
        size, fresh = 0.30 * n / metres * r.uniform(0.85, 1.12), i / walks
        for step in range(r.integers(5, 13)):
            left = step % 2 == 0
            angle += r.normal(0, 0.10)
            side = 0.09 * n / metres * (1 if left else -1)
            foot_at = at + np.array([np.sin(angle), -np.cos(angle)]) * side
            print_shape(h, size, foot_at, angle + (0.12 if not left else -0.12) + r.normal(0, 0.06), mix(0.007, 0.024, fresh) * r.uniform(0.75, 1.1), left)
            at = at + np.array([np.cos(angle), np.sin(angle)]) * 0.72 * n / metres
        if i in (9, 17, 22):
            for x, y in r.random((90, 2)) * n:  # scuffs and dimples
                m = int(r.uniform(12, 30))
                yy, xx = np.mgrid[-m * 2:m * 2 + 1, -m * 2:m * 2 + 1] / m
                ix = np.ix_((np.arange(-m * 2, m * 2 + 1) + int(y)) % n, (np.arange(-m * 2, m * 2 + 1) + int(x)) % n)
                d2 = xx * xx * r.uniform(0.7, 1.3) + yy * yy
                h[ix] -= r.uniform(0.008, 0.02) * (np.exp(-d2 * 1.6) - 0.35 * np.exp(-((np.sqrt(d2) - 1.25) / 0.3) ** 2))
            h = blur(h, 4.2)  # the wind rounds off the old ones
    h = blur(h, 1.0) + noise(n, n, 14, 5, 1.3) * 0.0008
    nrm = slopes(h * n / metres)
    hollow = np.clip(0.5 + (h - blur(h, 22)) * 22, 0, 1)
    save(out('sand_trodden.jpg'), pack(nrm, hollow), 80)

    # Wind ripples, 4 m of them, 12 cm from one to the next.
    n, metres = 512, 4.0
    y, x = np.mgrid[0:n, 0:n] / n
    warp = noise(n, n, 200, 11, 2.6) * 2.6 + noise(n, n, 60, 12, 2.4) * 0.6
    phase = (y * 33 + x * 4) * 2 * np.pi + warp
    crest = np.sin(phase + 0.55 * np.sin(phase))  # steeper on the lee side
    strength = np.clip(0.75 + 0.35 * noise(n, n, 160, 13), 0.15, 1.2)
    h = crest * strength * 0.0062 + noise(n, n, 120, 14) * 0.006
    save(out('sand_ripples.jpg'), pack(slopes(h * n / metres), np.clip(0.5 + crest * strength * 0.32, 0, 1)), 80)

    # Grain: one metre, seen from close by.
    n = 512
    g = noise(n, n, 5, 21, 0.4)
    h = blur(g, 0.7) * 0.55 + noise(n, n, 30, 22, 1.4) * 0.8
    speck = np.random.default_rng(23).random((n, n))
    tone = 0.5 + 0.10 * g + 0.10 * noise(n, n, 40, 24, 1.2)
    tone += (blur((speck > 0.994) * 1.0, 0.75) * 2.0 - blur((speck < 0.008) * 1.0, 0.8) * 2.4)
    save(out('sand_grain.jpg'), pack(slopes(h), np.clip(tone, 0, 1)), 72)

    # Big soft patches, so that no two stretches of beach look the same.
    n = 256
    clouds = np.dstack([0.5 + 0.2 * noise(n, n, s, 30 + i, 2.0) for i, s in enumerate((120, 60, 200))])
    save(out('sand_patches.jpg'), clouds, 80)


# ------------------------------------------------------------------ palms

def palm():
    n = 1024
    sheet = Sheet(n, n)
    r = np.random.default_rng(5)

    def frond(y, half, dead):
        s0 = Sheet(n, half * 2)
        mid = half
        green, warm = hexa('#4f7230'), hexa('#8a9a3c')
        if dead:
            green, warm = hexa('#8a6a42'), hexa('#b08e5c')
        N = 74
        order = [(i, side) for i in range(N) for side in (-1, 1)]
        for i, side in reversed(order):  # the ones near the stem lie on top
            s = 0.05 + 0.93 * (i / (N - 1)) + r.normal(0, 0.002)
            long = half * 1.02 * (0.5 + 0.55 * np.sin(np.pi * min(1, s * 1.05 + 0.16)) ** 0.8) * (1 if s < 0.7 else mix(1, 0.62, (s - 0.7) / 0.3))
            if dead:
                long *= r.uniform(0.55, 1.05)
                if r.random() < 0.13:
                    continue
            a = np.radians(mix(74, 24, s ** 1.3) + r.normal(0, 2.5 if not dead else 8))
            x0, reach = s * n, min(long, (half - 5) / np.sin(a))
            x1 = min(n - 4, x0 + np.cos(a) * reach)
            y1 = mid + side * np.sin(a) * reach
            bend = (mix(x0, x1, 0.5) + side * 0 + np.cos(a) * reach * 0.16, mid + side * np.sin(a) * reach * 0.44)
            w = r.uniform(5.6, 7.0) * (1 if s < 0.8 else mix(1, 0.65, (s - 0.8) / 0.2)) * (0.8 if dead else 1)
            c = mix(green, warm, np.clip(r.normal(0.22, 0.16), 0, 1)) * r.uniform(0.82, 1.14)
            s0.leaf(curve((x0, mid), bend, (x1, y1), 7), lambda t: w * (0.45 + 0.55 * smooth(0, 0.18, t)) * (1 - smooth(0.45, 1.02, t) * 0.93),
                    c, fold=0.55, curl=0.2, rough=0.42 if not dead else 0.85, shade=0.3, shade_size=5,
                    tip=mix(c, hexa('#a89a58'), 0.6), mid=c * 1.5 + 0.02, rib=0.14, streaks=0.05, seed=i * 2 + side + 1)
        stem = hexa('#9aa04e') if not dead else hexa('#8f6c43')
        s0.leaf(curve((-20, mid), (n / 2, mid + 1), (n - 8, mid), 20), lambda t: mix(9, 1.6, t), stem, fold=0.8, curl=0, rough=0.5, shade=0.45, shade_size=6, rib=0.2)
        s0.bleed()
        for k in ('rgb', 'n'):
            getattr(sheet, k)[y:y + half * 2] = getattr(s0, k)
        sheet.a[y:y + half * 2] = s0.a
        sheet.rough[y:y + half * 2] = s0.rough

    frond(0, 192, False)
    frond(384, 128, True)

    # Bark: old leaf scars all the way up. 512 x 384, wraps round the trunk.
    h, w = 384, 512
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    wob = noise(h, w, 260, 41, 2.4) * 5 + noise(h, w, 60, 42) * 1.6
    rings = 8
    p = ((yy + wob) / h * rings) % 1.0
    lip = smooth(0.0, 0.10, p) * (1 - 0.55 * smooth(0.12, 1.0, p))  # each scar has a sharp upper edge
    fibre = noise(h, w, 90, 43, 1.1, stretch=(1.4, 0.16))
    crack = smooth(1.2, 2.4, noise(h, w, 120, 44, 1.2, stretch=(1.2, 0.14)))
    height = lip * 6.5 + fibre * 0.75 - crack * 4
    tone = 0.66 + 0.20 * lip + 0.09 * fibre - 0.34 * crack + 0.07 * noise(h, w, 170, 45)
    tone *= 1 - 0.45 * np.exp(-(p / 0.05) ** 2)
    grey, brown = hexa('#a3917a'), hexa('#7d6046')
    col = mix(brown, grey, np.clip(0.55 + 0.28 * noise(h, w, 130, 46), 0, 1)[..., None]) * tone[..., None]
    lichen = smooth(1.2, 2.0, noise(h, w, 60, 47, 1.7))
    col = mix(col, hexa('#aab09a') * tone[..., None], lichen[..., None] * 0.55)
    sheet.rgb[640:, :512], sheet.n[640:, :512], sheet.a[640:, :512], sheet.rough[640:, :512] = col, slopes(height), 1, 0.92

    # Husk and fibres for the heart of the crown (left) and a coconut skin (right). Tile badly, but nobody sees the seam.
    h, w = 384, 256
    f = noise(h, w, 60, 51, 1.0, stretch=(0.25, 3.2))
    sheet.rgb[640:, 512:768] = np.clip(hexa('#8a6a44') * (0.72 + 0.26 * f)[..., None], 0, 1)
    sheet.n[640:, 512:768], sheet.a[640:, 512:768], sheet.rough[640:, 512:768] = slopes(f * 2.4), 1, 0.95
    f = noise(h, w, 90, 52, 1.6, stretch=(0.5, 1.8))
    nut = mix(hexa('#6f7a34'), hexa('#8d6a35'), np.clip(0.5 + 0.5 * noise(h, w, 200, 53), 0, 1)[..., None])
    sheet.rgb[640:, 768:] = np.clip(nut * (0.86 + 0.10 * f)[..., None], 0, 1)
    sheet.n[640:, 768:], sheet.a[640:, 768:], sheet.rough[640:, 768:] = slopes(f * 0.8), 1, 0.45

    save(out('palm.webp'), sheet.rgba(), 84)
    save(out('palm_bumps.jpg'), resize(pack(sheet.n, sheet.rough), 512, 512), 82)


# ------------------------------------------------------------------ jungle

GREENS = [hexa(c) for c in ('#3f6428', '#4c722c', '#345a2a', '#5a7d30', '#2f5230', '#6a8636')]


class Garden:
    """Paints whole plants on a sheet. `light` dims the ones further back."""

    def __init__(self, sheet, seed):
        self.s, self.r = sheet, np.random.default_rng(seed)

    def green(self, light, warm=0.0):
        c = GREENS[self.r.integers(len(GREENS))] * self.r.uniform(0.85, 1.15)
        c = mix(c, hexa('#97a04a'), warm * self.r.random())
        cool = hexa('#1c3a30')
        return mix(cool * 0.55, c, light) * mix(0.45, 1.05, light)

    def ear(self, x, y, size, angle, light, seed=None):
        """Big heart-shaped leaf hanging from its stalk."""
        r, c = self.r, self.green(light)
        a = np.radians(angle)
        d = np.array([np.cos(a), np.sin(a)])
        tip = np.array([x, y]) + d * size
        bend = np.array([x, y]) + d * size * 0.5 + np.array([-d[1], d[0]]) * size * r.uniform(-0.12, 0.12)
        self.s.leaf(curve((x, y), bend, tip), lambda t: size * (0.41 * smooth(-0.10, 0.30, t) * (1 - smooth(0.30, 1.03, t)) ** 0.8 + 0.006),
                    c, veins=1.2, vein_count=6, fold=0.35, curl=0.5, rough=0.4, shade=0.5, shade_size=size * 0.11 + 3, rib=0.035)

    def paddle(self, x, y, size, angle, light, bow=1.0):
        """Banana leaf: long, with a pale rib, torn by the wind."""
        r, c = self.r, self.green(light, 0.4)
        a = np.radians(angle)
        d = np.array([np.cos(a), np.sin(a)])
        side = np.array([-d[1], d[0]]) * (1 if d[0] < 0 else -1)
        p0 = np.array([x, y])
        cuts = np.sort(r.random(9))
        depth = r.uniform(0.2, 0.75, 9)

        def edge(s, t, sd):
            k = np.ones_like(s)
            for i, cut in enumerate(cuts):
                if (i % 2 == 0):
                    k *= 1 - (np.abs(s - t * 0.07 - cut) < 0.006 + 0.012 * t) * (t > depth[i]) * (sd > 0)
                else:
                    k *= 1 - (np.abs(s - t * 0.07 - cut) < 0.006 + 0.012 * t) * (t > depth[i]) * (sd < 0)
            return k
        self.s.leaf(curve(p0, p0 + d * size * 0.55 + side * size * 0.10 * bow, p0 + d * size - side * size * 0.12 * bow, 14),
                    lambda t: size * 0.135 * smooth(-0.03, 0.14, t) * (1 - smooth(0.68, 1.03, t)) ** 0.7, c, veins=0.9, vein_count=30,
                    fold=0.5, curl=0.55, rough=0.42, shade=0.45, shade_size=size * 0.05 + 3, rib=0.05, edge=edge)

    def fern(self, x, y, size, angle, light, leaflets=26):
        r, c = self.r, self.green(light, 0.3)
        a = np.radians(angle)
        d = np.array([np.cos(a), np.sin(a)])
        droop = np.array([0, 1.0]) * size * 0.30
        spine = curve((x, y), np.array([x, y]) + d * size * 0.6 - droop * 0.25, np.array([x, y]) + d * size + droop, 24)
        for i in range(leaflets - 1, -1, -1):
            s = 0.10 + 0.88 * i / leaflets
            k = s * 23
            at = spine[int(k)] + (spine[min(23, int(k) + 1)] - spine[int(k)]) * (k % 1)
            t = spine[min(23, int(k) + 1)] - spine[int(k)]
            t = t / (np.hypot(*t) + 1e-9)
            long = size * 0.24 * np.sin(np.pi * min(1, (s * 0.86 + 0.14))) ** 0.8 + 2
            for side in (-1, 1):
                q = np.array([-t[1], t[0]]) * side * 0.93 + t * 0.42
                self.s.leaf(curve(at, at + q * long * 0.6, at + q * long + t * long * 0.12, 4), lambda v: max(0.8, size * 0.012) * (1 - v * 0.8),
                            c * r.uniform(0.9, 1.12), fold=0.2, curl=0.2, rough=0.6, shade=0.2, shade_size=3, rib=0.2)
        self.s.leaf(spine, lambda v: max(0.8, size * 0.007) * (1 - v * 0.7), c * 1.3, fold=0.3, curl=0, shade=0.0, shade_size=1)

    def spikes(self, x, y, size, light, blades=17, spread=165, width=0.028):
        """Pandanus: a fountain of long narrow blades."""
        r = self.r
        for a in r.permutation(np.linspace(-90 - spread / 2, -90 + spread / 2, blades)):
            a = np.radians(a + r.normal(0, 4))
            long = size * r.uniform(0.75, 1.08)
            d = np.array([np.cos(a), np.sin(a)])
            tip = np.array([x, y]) + d * long * 0.92 + np.array([0, 1]) * long * (0.12 + 0.34 * abs(d[0]))
            self.s.leaf(curve((x, y), np.array([x, y]) + d * long * 0.72, tip, 9), lambda t: size * width * (1 - smooth(0.35, 1.02, t) * 0.95),
                        self.green(light, 0.55), fold=0.8, curl=0.3, rough=0.45, shade=0.4, shade_size=size * 0.03 + 2, rib=0.12, tip=hexa('#8f8350') * light)

    def bush(self, x, y, size, light, leaves=60, leaf=0.2, flat=0.8, warm=0.3):
        """A ball of small shiny leaves, dark inside."""
        r = self.r
        for i in range(leaves):
            k = i / leaves
            a, rad = r.random() * 2 * np.pi, np.sqrt(r.random()) * size * mix(0.8, 1.0, k)
            px, py = x + np.cos(a) * rad, y + np.sin(a) * rad * flat
            up = smooth(size, -size, py - y)
            q = np.radians(np.degrees(np.arctan2(py - y - size * 0.4, px - x)) + r.normal(0, 35))
            long = size * leaf * r.uniform(0.7, 1.25)
            tone = self.green(light * mix(0.45, 1.0, k), warm) * mix(0.62, 1.2, up)
            self.s.leaf(curve((px, py), (px + np.cos(q) * long * 0.5, py + np.sin(q) * long * 0.5 - long * 0.08), (px + np.cos(q) * long, py + np.sin(q) * long), 5),
                        lambda t: long * 0.27 * np.sin(np.pi * min(1, t * 0.9 + 0.1)) ** 0.7, tone,
                        veins=0.3, vein_count=4, fold=0.4, curl=0.5, rough=0.42, shade=0.24, shade_size=long * 0.10 + 1.5, rib=0.07)


def wall(w, h):
    """The edge of the jungle, 1024 x 512, carries on left and right."""
    s = Sheet(w, h, wrap=True)
    g = Garden(s, 61)
    r = g.r
    top = 0.20 * h + noise(4, w, 330, 62, 1.6)[0] * h * 0.055
    yy = np.arange(h)[:, None]
    solid = smooth(-8, 8, yy - top[None, :] - h * 0.10)
    s.a[:] = solid
    s.rgb[:] = hexa('#0a120c')
    depth = lambda x: top[int(x) % w]
    # 1. Far inside: dim leaves, almost lost in the dark.
    for _ in range(330):
        x, y = r.random() * w, r.uniform(0.12, 1.0) * h
        if y > depth(x) + 14:
            g.ear(x, y, r.uniform(26, 60), r.uniform(20, 160), r.uniform(0.08, 0.3))
    for _ in range(24):  # stems
        x = r.random() * w
        s.leaf(curve((x, h * 1.02), (x + r.normal(0, 30), h * 0.6), (x + r.normal(0, 50), h * 0.2)), lambda t: 3.4 - 1.6 * t, hexa('#3b3222') * 0.55, fold=0.5, curl=0, shade=0.3, shade_size=5)
    # 2. The crown line: shrubs and torn banana leaves against the sky.
    for i in range(18):
        x = (i + r.random()) / 18 * w
        g.bush(x, depth(x) + r.uniform(22, 60), r.uniform(44, 70), r.uniform(0.6, 0.9), 110, 0.27)
    for i in range(9):
        x = (i + r.random() * 0.8) / 9 * w
        y = depth(x) + r.uniform(120, 190)
        for a in (-150, -30, -124, -58, -98, -78):
            g.paddle(x, y, r.uniform(120, 175), a + r.normal(0, 8), r.uniform(0.45, 0.8))
    # 3. Middle: big leaves.
    for i in range(130):
        x, y = r.random() * w, r.uniform(0.34, 0.86) * h
        if y > depth(x) + 60:
            light = mix(0.98, 0.5, (y / h - 0.3) / 0.6) * r.uniform(0.7, 1.1)
            g.ear(x, y, r.uniform(44, 92), r.uniform(35, 145), light)
    for i in range(7):
        g.spikes((i + r.random()) / 7 * w, r.uniform(0.5, 0.72) * h, r.uniform(80, 125), r.uniform(0.45, 0.8))
    # 4. At its feet: ferns, bushes, more dark.
    s.rgb *= mix(1.0, 0.55, smooth(0.66, 1.0, yy / h))[..., None]
    for i in range(26):
        x, y = (i + r.random()) / 26 * w, r.uniform(0.80, 0.97) * h
        for a in np.linspace(-168, -12, 7):
            g.fern(x, y, r.uniform(60, 95), a + r.normal(0, 8), r.uniform(0.5, 0.95), 18)
    return s


def jungle():
    W, H = 2048, 1024
    big = Sheet(W, H)

    def put(s, x, y):
        s.bleed()
        ys, xs = slice(y, y + s.h), slice(x, x + s.w)
        big.rgb[ys, xs], big.a[ys, xs], big.n[ys, xs], big.rough[ys, xs] = s.rgb, s.a, s.n, s.rough

    put(wall(1024, 512), 0, 0)

    # A tree seen from the side, for the hills.
    s = Sheet(512, 512)
    g = Garden(s, 71)
    r = g.r
    lumps = [(256 + np.cos(a) * d * 160, 270 + np.sin(a) * d * 145) for a, d in zip(r.random(30) * 6.3, np.sqrt(r.random(30)))]
    for i, (x, y) in enumerate(sorted(lumps, key=lambda p: -p[1])):
        g.bush(x, y, r.uniform(60, 88), mix(0.45, 1.0, i / 30), 150, 0.2, 0.78)
    put(s, 1024, 0)

    # Beach naupaka: a low dome of shiny leaf rosettes, thick all the way down to the sand.
    s = Sheet(512, 512)
    g = Garden(s, 78)
    r = g.r
    for i in range(46):
        k = i / 46
        x = 256 + r.uniform(-1, 1) * 205
        dome = np.sqrt(max(0.02, 1 - ((x - 256) / 235) ** 2))
        y = 505 - r.uniform(0.02, 1) ** 0.8 * 330 * dome
        g.bush(x, y, r.uniform(38, 60), mix(0.4, 1.0, k) * mix(0.6, 1.0, (505 - y) / 330), 60, 0.4, 0.8, 0.6)
    s.a[506:] = 0
    put(s, 1536, 0)

    # Single leaves for real leaf shapes. Stalk on the left, tip on the right.
    s = Sheet(640, 192)
    Garden(s, 73).paddle(0, 96, 632, 0, 0.95, bow=0.0)
    s.leaf(curve((-10, 96), (320, 92), (610, 98)), lambda t: 5 - 4 * t, hexa('#a5ad62'), fold=0.7, curl=0, shade=0.2, shade_size=5)
    put(s, 0, 512)

    s = Sheet(640, 192)
    g = Garden(s, 74)
    c = g.green(0.95, 0.3)
    for i in range(51, -1, -1):
        x = 14 + 612 * i / 52
        long = 92 * np.sin(np.pi * min(1, (i / 52 * 0.86 + 0.14))) ** 0.75
        for side in (-1, 1):
            q = np.array([0.40, side * 0.92])
            at = np.array([x, 96.0])
            # A toothed blade, with a second row of teeth in its light and dark.
            teeth = lambda t: (6.6 * (1 - t) ** 0.55 + 0.4) * (0.72 + 0.28 * np.sin(t * long * 0.9))
            s.leaf(curve(at, at + q * long * 0.6 + (2, 0), at + q * long + (long * 0.14, 0), 6), teeth, c * g.r.uniform(0.84, 1.16), veins=0.9, vein_count=9,
                   fold=0.35, curl=0.3, rough=0.6, shade=0.28, shade_size=3, rib=0.12)
    s.leaf(curve((-5, 96), (320, 96), (630, 96)), lambda t: 3.6 - 2.6 * t, hexa('#7d7a3a'), fold=0.6, curl=0, shade=0.2, shade_size=4)
    put(s, 0, 704)

    s = Sheet(640, 64)
    s.leaf(curve((-10, 32), (320, 32), (634, 32), 8), lambda t: 28 * (0.8 + 0.2 * smooth(0, 0.3, t)) * (1 - smooth(0.4, 1.0, t) * 0.97), hexa('#5c7a34'), fold=0.9, curl=0.1, streaks=0.10, seed=5, rough=0.42, shade=0, tip=hexa('#a08e55'), rib=0.10)
    put(s, 0, 896)

    s = Sheet(640, 64)  # stalks and prop roots
    f = noise(64, 640, 120, 75, 1.2, stretch=(0.1, 2.0))
    s.rgb[:] = np.clip(hexa('#7d7048') * (0.8 + 0.18 * f)[..., None], 0, 1)
    s.a[:], s.n[:], s.rough[:] = 1, slopes(f * 1.4), 0.8
    put(s, 0, 960)

    s = Sheet(384, 384)
    Garden(s, 76).ear(192, 100, 278, 90, 0.95)
    s.leaf(curve((192, 100), (192, 220), (192, 366)), lambda t: 5 - 4 * t, hexa('#94a35a'), fold=0.5, curl=0, shade=0.2, shade_size=4)
    put(s, 640, 512)

    # Dune grass, two tufts.
    for k, x in enumerate((1024, 1344)):
        s = Sheet(320, 384)
        r = np.random.default_rng(80 + k)
        for i in range(120):
            f = i / 120
            x0 = 160 + r.normal(0, 26)
            a = np.radians(-90 + r.normal(0, 27))
            long = r.uniform(130, 330) * (1 - 0.25 * abs(np.cos(a)))
            tip = (np.clip(x0 + np.cos(a) * long * 0.95, 6, 314), max(6, 384 + np.sin(a) * long + long * 0.22 * abs(np.cos(a))))
            c = mix(hexa('#68782f'), hexa('#b39c5a'), np.clip(r.normal(0.35, 0.28), 0, 1)) * mix(0.55, 1.08, f)
            s.leaf(curve((x0, 392), (x0 + np.cos(a) * long * 0.45, 384 + np.sin(a) * long * 0.8), tip, 8), lambda t: 3.2 * (1 - 0.85 * t), c,
                   fold=0.6, curl=0.3, rough=0.6, shade=0.3, shade_size=4, tip=hexa('#c4ad70'), rib=0.2)
        put(s, x, 512)

    # Beach morning glory, creeping over the sand. Seen from above.
    s = Sheet(384, 384)
    g = Garden(s, 77)
    r = g.r
    for v in range(15):
        a = v / 15 * 2 * np.pi + r.normal(0, 0.2)
        far = r.uniform(95, 178)
        end = np.array([192 + np.cos(a) * far, 192 + np.sin(a) * far])
        q = np.array([-np.sin(a), np.cos(a)]) * r.normal(0, 55)
        vine = curve((192, 192), (np.array([192, 192]) + end) / 2 + q, end, max(5, int(far / 13)))
        s.leaf(vine, lambda t: 1.6, hexa('#7b6a3c'), fold=0.4, curl=0, shade=0.3, shade_size=4)
        for i, p in enumerate(vine[1:]):
            b = a + (1 if i % 2 else -1) * r.uniform(0.6, 1.5)
            m = r.uniform(15, 25)
            q = np.clip(p + np.array([np.cos(b), np.sin(b)]) * m, 4, 380)
            s.leaf(curve(p, (p + q) / 2, q, 4), lambda t: m * 0.42 * np.sin(np.pi * min(1, t * 0.8 + 0.2)) ** 0.5, g.green(r.uniform(0.75, 1), 0.7), veins=0.5, vein_count=3, fold=0.4, curl=0.3, rough=0.45, shade=0.4, shade_size=4)
    for _ in range(6):
        x, y = 192 + r.normal(0, 85, 2)
        for k in range(5):
            a = k / 5 * 2 * np.pi + 0.3
            s.leaf(curve((x, y), (x + np.cos(a) * 6, y + np.sin(a) * 6), (x + np.cos(a) * 12, y + np.sin(a) * 12), 3), lambda t: 6.0 * (0.4 + 0.6 * t), hexa('#b86aa0'), fold=0.2, curl=0.4, rough=0.6, shade=0.15, shade_size=3, mid=hexa('#7a3f72'))
    put(s, 1664, 512)

    # Leaf litter for the ground under it all, 1024 x 128.
    s = Sheet(1024, 128, wrap=True)
    r = np.random.default_rng(90)
    s.rgb[:] = hexa('#1c1610')
    s.a[:] = 1
    for i in range(700):
        x, y, a, m = r.random() * 1024, r.random() * 128, r.random() * 6.3, r.uniform(10, 24)
        c = mix(hexa('#5a4227'), hexa('#8a7040'), r.random()) if r.random() < 0.75 else hexa('#4a5a2a')
        s.leaf(curve((x, y), (x + np.cos(a) * m / 2, y + np.sin(a) * m / 2 + 2), (x + np.cos(a) * m, y + np.sin(a) * m), 4), lambda t: m * 0.22 * np.sin(np.pi * min(1, t * 0.85 + 0.15)), c * mix(0.45, 0.95, i / 700), fold=0.4, curl=0.3, rough=0.9, shade=0.35, shade_size=4)
    put(s, 1024, 896)

    save(out('jungle.webp'), big.rgba(), 80)
    save(out('jungle_bumps.jpg'), resize(pack(big.n, big.rough), 1024, 512), 78)

    # The hills behind, seen from above and from far: a carpet of tree tops. 40 m, tiles.
    n = 512
    h = np.full((n, n), -1.0)
    tone = np.zeros((n, n))
    hue = np.zeros((n, n))
    r = np.random.default_rng(91)
    for i in range(420):
        x, y, rad = r.random() * n, r.random() * n, r.uniform(15, 38)
        m = int(rad * 1.3)
        yy, xx = np.mgrid[-m:m + 1, -m:m + 1].astype(float)
        a = np.arctan2(yy, xx)
        d = np.hypot(xx, yy) / rad / (1 + 0.09 * np.sin(a * 5 + i) + 0.06 * np.sin(a * 9 + i * 2))
        dome = np.sqrt(np.clip(1 - d * d, 0, 1)) * rad * 0.55 + r.uniform(0, 14)
        ix = np.ix_((np.arange(-m, m + 1) + int(y)) % n, (np.arange(-m, m + 1) + int(x)) % n)
        up = (d < 1) & (dome > h[ix])
        for img, v in ((h, dome), (tone, r.uniform(0.8, 1.2)), (hue, r.random())):
            part = img[ix]
            part[up] = v[up] if isinstance(v, np.ndarray) else v
            img[ix] = part
    h = np.maximum(h, 0) + noise(n, n, 16, 92, 1.3) * 1.7 + noise(n, n, 5, 93, 0.6) * 0.7
    deep = np.clip(0.5 + (h - blur(h, 9)) * 0.055, 0, 1)
    col = mix(hexa('#2f5226'), hexa('#6a8a38'), hue[..., None]) * tone[..., None] * mix(0.3, 1.25, deep)[..., None]
    save(out('canopy.jpg'), col, 80)
    save(out('canopy_bumps.jpg'), pack(slopes(blur(h, 1.2) * 0.55), np.full((n, n), 0.75)), 75)


# ------------------------------------------------------------------ wood, paint, straw and cloth

def boards(h, w, planks, seed, bare='#b89a74', dark='#7a5f45'):
    """Weathered boards, grain from left to right. -> colour, height, how deep the cracks are"""
    r = np.random.default_rng(seed)
    grain = noise(h, w, 260, seed, 1.15, stretch=(0.045, 1.0)) * 0.6 + noise(h, w, 60, seed + 1, 0.9, stretch=(0.03, 1.0)) * 0.4
    crack = smooth(1.5, 2.6, noise(h, w, 200, seed + 2, 1.0, stretch=(0.05, 1.2)))
    y, x = np.mgrid[0:h, 0:w].astype(float)
    ring = np.zeros((h, w))
    for _ in range(int(h * w / 24000)):  # knots
        kx, ky, kr = r.random() * w, r.random() * h, r.uniform(3, 6)
        d = np.hypot((x - kx) / 2.0, y - ky)
        ring += np.exp(-(d / kr) ** 2) * 1.2 + 0.35 * np.sin(d * 1.3) * np.exp(-d / (kr * 2.4))
    tone = 0.86 + 0.15 * grain - 0.55 * crack - 0.33 * ring
    col = mix(hexa(bare), hexa(dark), np.clip(0.32 + 0.22 * noise(h, w, 300, seed + 4, 1.5, stretch=(0.2, 1)) + ring * 0.4, 0, 1)[..., None])
    size = h / planks
    p = (y / size) % 1.0
    gap = np.exp(-(np.minimum(p, 1 - p) * size / 1.7) ** 2) if planks > 1 else np.zeros((h, w))
    which = np.floor(y / size).astype(int)
    col = col * (r.uniform(0.8, 1.15, planks + 1)[which])[..., None]
    height = grain * 0.7 - crack * 2.4 - gap * 3.5
    return np.clip(col * (tone * (1 - 0.75 * gap))[..., None], 0, 1), height, crack + gap


def painted(h, w, planks, paint, seed, left=0.7):
    """The same boards under old paint. `left` = how much of the paint is still on."""
    wood, height, crack = boards(h, w, planks, seed, '#b39a7c')
    n = noise(h, w, 110, seed + 7, 1.5, stretch=(0.3, 1.0)) + 0.22 * noise(h, w, 14, seed + 8, 0.9, stretch=(0.4, 1)) - crack * 1.6
    edge = np.quantile(n, 1 - left)
    on = smooth(edge - 0.05, edge + 0.05, n)
    dirt = np.clip(0.93 + 0.05 * noise(h, w, 90, seed + 9) + 0.03 * noise(h, w, 8, seed + 10, 0.8), 0.6, 1.08)
    col = mix(wood, hexa(paint) * dirt[..., None], on[..., None])
    rim = np.clip(blur(on, 1.6) - on, 0, 1)  # paint stands up a little: a thin shadow round every chip
    col *= (1 - 0.7 * rim)[..., None]
    return np.clip(col, 0, 1), height * (1 - 0.65 * on) + on * 1.6, mix(0.9, 0.5, on)


def props():
    W, H = 2048, 1024
    big = Sheet(W, H)

    def put(x, y, col, height, rough, alpha=1.0, normal=None):
        h, w = col.shape[:2]
        ys, xs = slice(y, y + h), slice(x, x + w)
        big.rgb[ys, xs], big.a[ys, xs], big.rough[ys, xs] = col, alpha, rough
        big.n[ys, xs] = slopes(height, wrap=False) if normal is None else normal

    # Column 1: boards.
    c, h, _ = boards(256, 512, 3, 101)
    put(0, 0, c, h, 0.88)
    for y, size, planks, paint, seed, left in ((256, 192, 2, '#ded8c8', 110, 0.80), (448, 192, 2, '#a8231a', 120, 0.80), (640, 96, 1, '#5b2f97', 130, 0.86),
                                               (736, 96, 1, '#c94f8d', 140, 0.86), (832, 96, 1, '#2b8f8c', 150, 0.84), (928, 96, 1, '#d99a26', 160, 0.84)):
        c, h, rough = painted(size, 512, planks, paint, seed, left)
        put(0, y, c, h, rough)

    # Column 2: straw. Hangs down; carries on left and right.
    r = np.random.default_rng(170)
    s = Sheet(512, 640, wrap=True)
    s.rgb[:448] = hexa('#4a371f')
    s.a[:440] = 1
    rows = [(row, y) for row, y in enumerate(np.linspace(520, -70, 12))]
    for row, y in rows:  # bundles laid like tiles, the lowest first
        for i in r.permutation(150):
            x = i / 150 * 512 + r.normal(0, 2)
            long = r.uniform(92, 134) * (0.8 if row == 0 else 1)
            c = mix(hexa('#a5824a'), hexa('#dcbb7c'), np.clip(r.normal(0.45, 0.28), 0, 1)) * r.uniform(0.72, 1.12)
            if r.random() < 0.12:
                c = hexa('#7d6240')
            s.leaf(curve((x, y), (x + r.normal(0, 5), y + long * 0.6), (x + r.normal(0, 11), y + long), 5), lambda t: 2.3 * (1 - 0.55 * t), c,
                   fold=0.7, curl=0.25, rough=0.95, shade=0.34, shade_size=3.5, tip=c * 1.18, rib=0.2)
    s.bleed()
    put(512, 0, s.rgb, None, s.rough, s.a, s.n)

    # Bamboo, along x.
    h, w = 80, 512
    y, x = np.mgrid[0:h, 0:w].astype(float)
    node = np.min([np.abs(x - k) for k in (64, 192, 320, 448)], 0)
    f = noise(h, w, 200, 180, 1.0, stretch=(0.05, 1))
    col = mix(hexa('#c9a766'), hexa('#a3844c'), np.clip(0.4 + 0.3 * noise(h, w, 200, 181), 0, 1)[..., None]) * (0.95 + 0.07 * f - 0.4 * np.exp(-(node / 2.5) ** 2) + 0.12 * np.exp(-((node - 7) / 4) ** 2))[..., None]
    put(512, 640, np.clip(col, 0, 1), 4 * np.exp(-(node / 6) ** 2) - 3 * np.exp(-(node / 1.6) ** 2) + f * 0.3, 0.5)

    # Rope, along x.
    h, w = 32, 512
    y, x = np.mgrid[0:h, 0:w].astype(float)
    tw = np.sin((x / 16 + y / h * 0.9) * 2 * np.pi)
    put(512, 720, np.clip(hexa('#a08a62') * (0.8 + 0.25 * tw + 0.06 * noise(h, w, 20, 182))[..., None], 0, 1), tw * 1.6, 0.95)

    # Canvas, with a seam down the left edge, for umbrellas and flags.
    h, w = 272, 288
    y, x = np.mgrid[0:h, 0:w].astype(float)
    weave = np.sin(x * np.pi / 1.5) * np.sin(y * np.pi / 1.5) * 0.5
    fold = noise(h, w, 170, 183, 2.6, stretch=(0.5, 1.2))
    seam = np.exp(-((x - 7) / 1.4) ** 2) + np.exp(-((x - w + 7) / 1.4) ** 2)
    sun = 0.93 + 0.025 * noise(h, w, 200, 184) + 0.025 * weave + 0.02 * noise(h, w, 9, 185, 0.8)
    put(512, 752, np.clip(np.ones((h, w, 3)) * (sun - 0.28 * seam)[..., None], 0, 1), fold * 2.6 + weave * 0.35 - seam * 2.2, 0.82)
    # Plain, matt and shiny. The colour comes from the corners of the shape.
    put(800, 752, np.clip(np.ones((128, 224, 3)) * (0.94 + 0.03 * noise(128, 224, 60, 186))[..., None], 0, 1), noise(128, 224, 40, 187) * 0.25, 0.75)
    put(800, 880, np.clip(np.ones((144, 224, 3)) * (0.95 + 0.015 * noise(144, 224, 60, 188))[..., None], 0, 1), noise(144, 224, 90, 189) * 0.25, 0.22)

    # Column 3: the sign, painted by hand on four boards.
    h, w = 256, 1024
    c, hgt, rough = painted(h, w, 4, '#4b2387', 200, 0.93)
    glow = lettering(h, w, 'MAGIC SHAKE', 512 + 7, 128 + 8, 150, 36, 5, squash=0.5, gap=0.115)
    face = lettering(h, w, 'MAGIC SHAKE', 512, 126, 150, 26, 5, squash=0.5, gap=0.115)
    shine = lettering(h, w, 'MAGIC SHAKE', 508, 122, 150, 7, 5, squash=0.5, gap=0.115)
    y, x = np.mgrid[0:h, 0:w].astype(float)
    frame = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y))
    band = smooth(7, 9, frame) * smooth(19, 17, frame)
    wear = smooth(-1.75, -1.35, noise(h, w, 50, 205, 1.1, stretch=(0.4, 1)))[..., None]
    c = mix(c, hexa('#e2a92c'), (band * 0.95)[..., None] * wear)
    c = mix(c, hexa('#1f0f42'), glow[..., None] * 0.85)
    c = mix(c, mix(hexa('#ff7fbe'), hexa('#ffe9c9'), smooth(210, 50, y)[..., None]), face[..., None] * wear)
    c = mix(c, hexa('#fff6e4'), (shine * smooth(150, 90, y) * 0.9)[..., None] * wear)
    put(1024, 0, np.clip(c, 0, 1), hgt + face * 1.2, rough)

    # Menu: chalk on a dark board.
    h, w = 512, 384
    r = np.random.default_rng(210)
    c = np.ones((h, w, 3)) * hexa('#20312c') * (1 + 0.12 * noise(h, w, 160, 211) + 0.05 * noise(h, w, 20, 212))[..., None]
    chalk = 0.75 + 0.18 * noise(h, w, 5, 213, 0.5)

    def write(text, x, y, size, thick, colour, seed):
        nonlocal c
        k = np.clip(lettering(h, w, text, x, y, size, thick, seed) * chalk, 0, 1)
        c = mix(c, hexa(colour), k[..., None])
    write('SHAKES', 192, 62, 50, 9, '#ffe3a0', 1)
    for i, (name, price, colour) in enumerate((('MANGO', '4', '#ffb347'), ('GUAVA', '4', '#ff8f9f'), ('COCO', '5', '#f4efe2'), ('PAPAYA', '5', '#ff9a5c'), ('MAGIC', '3', '#c79aff'))):
        y0 = 142 + i * 58
        write(name, 142, y0, 31, 6, colour, 10 + i)
        write(price, 332, y0, 33, 6, '#f4efe2', 20 + i)
        c = mix(c, hexa('#8fa39b'), (((np.mgrid[0:h, 0:w][0] - (y0 + 14)) ** 2 < 3) * (np.mgrid[0:h, 0:w][1] > 232) * (np.mgrid[0:h, 0:w][1] < 306) * ((np.mgrid[0:h, 0:w][1] // 6) % 2 == 0) * 0.7)[..., None])
    # A little palm at the bottom, because why not.
    s = Sheet(w, h)
    s.leaf(curve((180, 500), (186, 470), (204, 442)), lambda t: 3, hexa('#d8cfae'), shade=0)
    for a in (-170, -140, -100, -60, -25, 10):
        q = np.radians(a)
        s.leaf(curve((204, 442), (204 + np.cos(q) * 22, 442 + np.sin(q) * 22 - 6), (204 + np.cos(q) * 40, 446 + np.sin(q) * 26 + 10)), lambda t: 4 * (1 - t), hexa('#8fd08a'), shade=0)
    c = mix(c, s.rgb, (s.a * chalk)[..., None])
    y, x = np.mgrid[0:h, 0:w].astype(float)
    frame = np.minimum(np.minimum(x, w - 1 - x), np.minimum(y, h - 1 - y))
    wood, hw, _ = boards(h, w, 1, 214, '#a5814f', '#6a4a2a')
    fr = smooth(21, 19, frame)
    put(1024, 256, np.clip(mix(c, wood, fr[..., None]) * (1 - 0.6 * np.exp(-((frame - 22) / 5) ** 2))[..., None], 0, 1), hw * fr + fr * 4, mix(0.9, 0.7, fr))

    # Two surfboards, 128 x 512 each, nose up.
    y, x = np.mgrid[0:512, 0:128].astype(float)
    a = np.ones((512, 128, 3)) * hexa('#e9e2cf')
    a = mix(a, hexa('#1d7f86'), smooth(300, 304, y + 0.0045 * (x - 64) ** 2)[..., None])
    for k, col in ((262, '#e07b2e'), (238, '#e3b23a')):
        a = mix(a, hexa(col), (smooth(k, k + 2, y + 0.0045 * (x - 64) ** 2) * smooth(k + 20, k + 18, y + 0.0045 * (x - 64) ** 2))[..., None])
    b = np.ones((512, 128, 3)) * hexa('#d8572f')
    petal = np.zeros((512, 128))
    for cx, cy, rad in ((64, 150, 40), (28, 300, 30), (98, 330, 26), (60, 430, 34)):  # hibiscus, more or less
        ang, d = np.arctan2(y - cy, x - cx), np.hypot(x - cx, y - cy)
        petal = np.maximum(petal, smooth(1, 0.93, d / (rad * (0.72 + 0.28 * np.abs(np.cos(ang * 2.5))))) * smooth(0.16, 0.2, d / rad))
    b = mix(b, hexa('#f3e3c0'), petal[..., None])
    for k, board in enumerate((a, b)):
        stringer = np.exp(-((x - 64) / 0.9) ** 2)
        board = mix(board, hexa('#7a5a36'), (stringer * 0.7)[..., None]) * (0.96 + 0.03 * noise(512, 128, 90, 220 + k))[..., None]
        put(1408 + 128 * k, 256, np.clip(board, 0, 1), noise(512, 128, 90, 222) * 0.2, 0.2)

    # Woven mat, 384 x 256.
    y, x = np.mgrid[0:256, 0:384].astype(float)
    over = ((x // 16 + y // 16) % 2)
    bump = np.where(over > 0, np.sin((y % 16) / 16 * np.pi), np.sin((x % 16) / 16 * np.pi))
    f = np.where(over > 0, noise(256, 384, 60, 230, 1.0, stretch=(0.1, 1)), noise(256, 384, 60, 231, 1.0, stretch=(1, 0.1)))
    put(1664, 256, np.clip(hexa('#c89c5a') * (0.55 + 0.45 * bump + 0.08 * f)[..., None], 0, 1), bump * 2.2, 0.85)

    # Bunting of leaves, 384 x 128, hangs from the top edge.
    s = Sheet(384, 128, wrap=True)
    g = Garden(s, 240)
    for i in range(80):
        x0 = i / 80 * 384
        a = np.radians(90 + g.r.normal(0, 28))
        m = g.r.uniform(50, 104)
        s.leaf(curve((x0, 0), (x0 + np.cos(a) * m * 0.5, np.sin(a) * m * 0.5), (x0 + np.cos(a) * m, np.sin(a) * m)), lambda t: 6.5 * np.sin(np.pi * min(1, t * 0.85 + 0.15)), g.green(g.r.uniform(0.6, 1), 0.5), fold=0.5, curl=0.3, rough=0.5, shade=0.4, shade_size=4)
    s.bleed()
    put(1664, 512, s.rgb, None, s.rough, s.a, s.n)
    # Basket of straw and fibres, 384 x 128: umbrella rings, sand buckets and so on use the plain part instead.
    # Band with a carved pattern, 1024 x 128, for the front of the counter.
    y, x = np.mgrid[0:128, 0:1024].astype(float)
    u, v = (x % 64) / 64 - 0.5, y / 128 - 0.5
    tri = (np.abs(u) < 0.45 * (0.5 - np.abs(v + 0.02)) * 1.9) * (np.abs(v) < 0.36)
    inner = (np.abs(u) < 0.22 * (0.4 - np.abs(v)) * 1.9) * (np.abs(v) < 0.26)
    line = (np.abs(np.abs(v) - 0.43) < 0.02)
    ink = blur(np.clip(tri * 1.0 - inner * 1.0 + line, 0, 1), 0.8)
    wood, hw, _ = boards(128, 1024, 1, 250, '#b08650', '#7a5431')
    put(1024, 768, np.clip(mix(wood, hexa('#33200f'), (ink * 0.85)[..., None]), 0, 1), hw * 0.5 - ink * 2.2, 0.75)
    # LIFEGUARD, 512 x 128, white on red; and SHAKES with an arrow for the side wall.
    c, h2, rough = painted(128, 512, 1, '#a8231a', 260, 0.95)
    k = lettering(128, 512, 'LIFEGUARD', 256, 64, 66, 12, 3, 0.004, 0.58, 0.18) * smooth(-1.7, -1.3, noise(128, 512, 30, 261, 1.0))
    put(1024, 896, np.clip(mix(c, hexa('#eee8da'), k[..., None]), 0, 1), h2 + k, rough)
    c, h2, rough = painted(128, 512, 1, '#2b8f8c', 262, 0.95)
    k = lettering(128, 512, 'ICE COLD', 256, 64, 74, 14, 4, 0.02, 0.62) * smooth(-1.7, -1.3, noise(128, 512, 30, 263, 1.0))
    put(1536, 896, np.clip(mix(c, hexa('#f6e7bd'), k[..., None]), 0, 1), h2 + k, rough)

    save(out('props.webp'), big.rgba(), 80)
    save(out('props_bumps.jpg'), resize(pack(big.n, big.rough), 1024, 512), 82)


# ------------------------------------------------------------------ what the sea leaves behind

def bits():
    """Shells, pebbles and seaweed (512 x 512, 4 x 4 cells of 128) and flat marks on the sand."""
    s = Sheet(512, 512)
    r = np.random.default_rng(300)

    def cell(i):
        return (i % 4) * 128 + 64.0, (i // 4) * 128 + 64.0

    def pebble(cx, cy, rx, ry, colour, k):
        y, x = np.mgrid[0:512, 0:512].astype(float)
        a = np.arctan2(y - cy, x - cx)
        d = np.hypot((x - cx) / rx, (y - cy) / ry) / (1 + 0.05 * np.sin(a * 3 + k) + 0.04 * np.sin(a * 2 + k * 2))
        on = np.clip((1 - d) * min(rx, ry) + 0.5, 0, 1)
        nz = np.sqrt(np.clip(1 - d * d, 0.05, 1))
        c = hexa(colour) * (0.9 + 0.12 * noise(512, 512, 24, 301 + k, 1.0))[..., None] * mix(0.62, 1.08, nz)[..., None]
        for img, v in (('rgb', c), ('n', np.dstack([(x - cx) / rx * 0.8, -(y - cy) / ry * 0.8, nz]))):
            setattr(s, img, mix(getattr(s, img), v, on[..., None]))
        s.a = np.maximum(s.a, on)

    def scallop(cx, cy, size, colour):
        y, x = np.mgrid[0:512, 0:512].astype(float)
        u, v = (x - cx) / size, (y - cy) / size + 0.12
        a, d = np.arctan2(u, -(v - 0.75)), np.hypot(u, v - 0.75)
        rib = np.cos(a * 22)
        edge = 1.55 + 0.05 * rib
        on = np.clip((edge - d) * size, 0, 1) * np.clip((0.68 - np.abs(a)) * size * d, 0, 1)
        c = hexa(colour) * (0.86 + 0.14 * rib + 0.12 * np.sin(d * 16))[..., None]
        for img, val in (('rgb', np.clip(c, 0, 1)), ('n', np.dstack([np.sin(a) * 0.5 - 0.5 * np.sin(a * 22), -(-0.3 + d * 0.5) * 0.8, np.ones_like(u)]))):
            setattr(s, img, mix(getattr(s, img), val, on[..., None]))
        s.a = np.maximum(s.a, on)

    scallop(*cell(0), 46, '#e0b9a0')
    scallop(*cell(1), 40, '#e6dcc8')
    cx, cy = cell(2)  # an auger shell
    for i in range(12):
        k = i / 12
        pebble(cx - 40 + 88 * k, cy + 10 - 22 * k, mix(13, 2.5, k), mix(20, 3, k), '#c9a27c' if i % 2 else '#e2cdb0', i)
    cx, cy = cell(3)  # broken coral
    for i in range(9):
        a = r.random() * 6.3
        s.leaf(curve((cx, cy), (cx + np.cos(a) * 26, cy + np.sin(a) * 26), (cx + np.cos(a + 0.3) * 44, cy + np.sin(a + 0.3) * 44)), lambda t: 7 - 2 * t, hexa('#e2dccf'), fold=0.6, curl=0.3, rough=0.9, shade=0.3, shade_size=4)
    for i, (rx, ry, col) in enumerate(((34, 26, '#6d6760'), (40, 30, '#8f8578'), (30, 27, '#57534f'), (38, 24, '#a08e78'))):
        cx, cy = cell(4 + i)
        pebble(cx - 6, cy, rx, ry, col, 20 + i)
        pebble(cx + 38, cy + 34, 12, 9, '#7c736a', 30 + i)
    for i in range(4):  # dry seaweed
        cx, cy = cell(8 + i)
        for _ in range(46):
            a, m = r.random() * 6.3, r.uniform(24, 54)
            x0, y0 = cx + r.normal(0, 13), cy + r.normal(0, 11)
            q = np.clip([x0 + np.cos(a) * m, y0 + np.sin(a) * m * 0.8], [cx - 60, cy - 60], [cx + 60, cy + 60])
            c = mix(hexa('#6b4e2c'), hexa('#a5854c'), r.random()) if i < 3 else mix(hexa('#5a6330'), hexa('#8a8848'), r.random())
            s.leaf(curve((x0, y0), (x0 + np.cos(a + 0.9) * m * 0.6, y0 + np.sin(a + 0.9) * m * 0.6), q, 8), lambda t: r.uniform(1.8, 2.6) * (1.1 - t * 0.6), c, fold=0.5, curl=0.3, rough=0.7, shade=0.4, shade_size=4)
    cx, cy = cell(12)  # driftwood
    s.leaf(curve((cx - 58, cy + 8), (cx, cy - 12), (cx + 58, cy + 4)), lambda t: 9 - 5 * t, hexa('#a59782'), streaks=0.18, seed=9, fold=0.9, curl=0.1, rough=0.95, shade=0)
    s.leaf(curve((cx - 4, cy - 2), (cx + 14, cy - 20), (cx + 22, cy - 42)), lambda t: 5 - 3 * t, hexa('#9b8d78'), streaks=0.18, seed=10, fold=0.9, curl=0.1, rough=0.95, shade=0.3)
    cx, cy = cell(13)  # a dead leaf and a twig
    s.leaf(curve((cx - 48, cy - 10), (cx, cy + 16), (cx + 48, cy - 4)), lambda t: 19 * np.sin(np.pi * min(1, t * 0.9 + 0.1)), hexa('#8f6a3a'), veins=1, vein_count=7, fold=0.6, curl=0.5, rough=0.8, shade=0, rib=0.05)
    cx, cy = cell(14)  # half a coconut husk
    pebble(cx, cy, 46, 34, '#7a5a38', 41)
    pebble(cx + 3, cy - 2, 31, 21, '#3a2818', 42)
    cx, cy = cell(15)  # a handful of small things
    for i in range(9):
        pebble(cx + r.uniform(-48, 48), cy + r.uniform(-48, 48), r.uniform(5, 10), r.uniform(4, 8), ('#d8cbb8', '#7c736a', '#b59a80')[i % 3], 50 + i)
    s.bleed(3)
    save(out('bits.webp'), s.rgba(), 82)
    save(out('bits_bumps.jpg'), resize(pack(s.n, s.rough), 256, 256), 80)

    # Marks that darken or lighten the sand: grey 0.5 = no change. Left foot, right foot, soft round shade, soft square shade.
    n = 256
    marks = np.full((n, n * 4, 3), 0.5)
    yy, xx = np.mgrid[0:n, 0:n] / n - 0.5
    for k, left in enumerate((False, True)):  # seen from above, the big toe is on the inside
        big_h = np.zeros((n, n))
        print_shape(big_h, n * 0.62, (n / 2, n / 2), -np.pi / 2, 9.0, left)
        big_h = blur(big_h, 2.5)
        marks[:, n * k:n * (k + 1)] = pack(slopes(big_h, wrap=False), np.clip(0.5 + big_h * 0.045, 0, 1))
    d = np.hypot(xx, yy) * 2
    marks[:, n * 2:n * 3, 2] = 0.5 * (1 - smooth(1.0, 0.0, d) ** 1.3)
    q = np.hypot(np.maximum(0, np.abs(xx) - 0.24), np.maximum(0, np.abs(yy) - 0.24)) / 0.24
    marks[:, n * 3:, 2] = 0.5 * (1 - smooth(1.0, 0.0, q))
    save(out('marks.jpg'), marks, 88)


JOBS = {'sand': sand, 'palm': palm, 'jungle': jungle, 'props': props, 'bits': bits}

if __name__ == '__main__':
    os.makedirs(OUT, exist_ok=True)
    for name in sys.argv[1:] or JOBS:
        JOBS[name]()
        print('baked', name)
    total = 0
    for f in sorted(os.listdir(OUT)):
        size = os.path.getsize(out(f))
        total += size
        print(f'{size / 1024:7.0f} kB  {f}')
    print(f'{total / 1024:7.0f} kB  together')
