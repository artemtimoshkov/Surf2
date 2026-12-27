"""
Bakes the mountains.

    python3 tools/bake_mountains.py    -> src/assets/mountains/{colour.webp, shape.jpg, light.jpg, range.json}
    (about four minutes. Add --draft for a quick look at half the size)

The mountains are kilometres away and travel with the camera, so you only ever see them from
one spot. That lets us do all the work here: build a real landscape in 3D, let the rain cut
it for a while, plant a few hundred thousand trees, and then note down, for everything you can
see from that spot, not what it looks like but what it IS:

    colour.webp   its own colour, and alpha = is there a mountain here at all
    shape.jpg     which way it faces (red: to the right, green: up), blue = how open to the sky
    light.jpg     red, green = the hours between which the sun reaches it, blue = how far away it is
    range.json    how the picture is folded round the player

The shader in mountains.ts lights all that fresh at every hour. The picture is not evenly
spread: the big mountain down the line gets the most pixels.
"""
import json
import os
import sys
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '../src/assets/mountains/')
DRAFT = '--draft' in sys.argv
WIDE, HIGH = (2048, 256) if DRAFT else (4096, 512)
MORE = 2  # rendered this much bigger, then shrunk
EYE = 0.004  # km above the sea
LOW, TOP = -0.6, 22.6  # degrees up from the horizon, bottom and top of the picture
CELL = 0.006  # km
rng = np.random.default_rng(5)

# The picture, piece by piece: angles round the player (0 = down the line, 90 = inland) and share of the width.
PIECES = [dict(name='range', land='coast', a=[-8, 100], share=0.68), dict(name='behind', land='coast', a=[100, 184], share=0.2), dict(name='island', land='island', a=[-59, -35], share=0.12)]

# The hills have a sun of their own. It climbs and sinks with the real one, but passes behind your
# back instead of behind the mountains, so that the cliffs you surf towards are lit. [hour, angle]
SUN_PATH = [[5.8, 110], [8, 150], [12, 225], [16, 262], [18.9, 280]]
SUNRISE, SUNSET, NOON_HEIGHT = 5.8, 18.9, 52


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --- Noise

LATTICE = rng.random((256, 256)).astype(np.float32)


def noise(x, y):
    """Smooth random numbers, -1..1."""
    i, j = np.floor(x).astype(np.int32), np.floor(y).astype(np.int32)
    fx, fy = (x - i).astype(np.float32), (y - j).astype(np.float32)
    fx, fy = fx * fx * fx * (fx * (fx * 6 - 15) + 10), fy * fy * fy * (fy * (fy * 6 - 15) + 10)
    at = lambda a, b: LATTICE[a & 255, b & 255]
    return ((at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy) * 2 - 1


def fbm(x, y, octaves):
    return sum(noise(x * 2 ** o + o * 17.3, y * 2 ** o + o * 9.1) * 0.5 ** o for o in range(octaves))


def ridged(x, y, octaves):
    """Sharp crests and round valleys, 0..1 or so."""
    return sum((1 - np.abs(noise(x * 2 ** o + o * 31.7, y * 2 ** o + o * 5.9)) * 1.6) * 0.5 ** o for o in range(octaves)) / 1.6


def blur(h, r):
    """Three box blurs are as good as a soft round one."""
    for _ in range(3):
        for axis in (0, 1):
            pad = np.pad(h, [(r + 1, r) if a == axis else (0, 0) for a in (0, 1)], mode='edge')
            c = np.cumsum(pad, axis, dtype=np.float64)
            n = h.shape[axis]
            h = ((np.take(c, np.arange(n) + 2 * r + 1, axis) - np.take(c, np.arange(n), axis)) / (2 * r + 1)).astype(np.float32)
    return h


# --- Rain

def gullies(h, first, octaves, deep):
    """
    Cut gullies straight down every slope, side by side, big ones first. Smaller ones then run down
    the sides of the bigger ones, so they branch like real ones. This is what makes the Koolau cliffs
    look the way they do. (After the "erosion filter" by Clay John and Rune Skovbo Johansen.)
    """
    n, m = h.shape
    X, Y = np.meshgrid(np.arange(n, dtype=np.float32) * CELL, np.arange(m, dtype=np.float32) * CELL, indexing='ij')
    f = first
    for _ in range(octaves):
        smooth = blur(h, max(1, int(0.16 / f / CELL)))
        gx, gy = np.gradient(smooth, CELL)
        steep = np.hypot(gx, gy) + 1e-5
        # Along the slope: the direction in which gullies follow each other.
        ax, ay = -gy / steep, gx / steep
        px, py = X * f, Y * f
        i, j = np.floor(px).astype(np.int32), np.floor(py).astype(np.int32)
        wave, weight = np.zeros_like(h), np.zeros_like(h) + 1e-6
        for di in range(-1, 3):
            for dj in range(-1, 3):
                ci, cj = i + di, j + dj
                dx = px - ci - 0.5 + 0.7 * (LATTICE[ci & 255, cj & 255] - 0.5)
                dy = py - cj - 0.5 + 0.7 * (LATTICE[(ci + 91) & 255, (cj + 37) & 255] - 0.5)
                w = np.exp(-(dx * dx + dy * dy) * 1.9)
                wave += w * np.cos((dx * ax + dy * ay) * 5.2 + 6.28 * LATTICE[(ci + 7) & 255, (cj + 133) & 255] * 0.35)
                weight += w
        wave /= weight
        cut = 1 - np.abs(wave)  # sharp crests between round gutters
        h = h + (0.5 - cut * 1.15) * -1 * deep / f * 0.42 * smoothstep(0.25, 1.1, steep) * smoothstep(0.0, 0.16, h)
        f *= 2.05
    return h


def rain(h, drops, rounds):
    """Real water: hundreds of thousands of drops run downhill, carry off soil where they are fast and drop it where they slow down."""
    n, m = h.shape
    flow = np.zeros(n * m, np.float32)
    for _ in range(rounds):
        flat = h.ravel()
        x, y = rng.uniform(1, n - 3, drops), rng.uniform(1, m - 3, drops)
        vx, vy, soil, water = np.zeros(drops), np.zeros(drops), np.zeros(drops), np.ones(drops)
        for _ in range(64):
            i, j = x.astype(np.int32), y.astype(np.int32)
            fx, fy = x - i, y - j
            k = i * m + j
            corners = (k, k + m, k + 1, k + m + 1)
            shares = ((1 - fx) * (1 - fy), fx * (1 - fy), (1 - fx) * fy, fx * fy)
            a, b, c, d = (flat[q] for q in corners)
            gx, gy = (b - a) * (1 - fy) + (d - c) * fy, (c - a) * (1 - fx) + (d - b) * fx
            here = sum(s * v for s, v in zip(shares, (a, b, c, d)))
            vx, vy = vx * 0.35 - gx, vy * 0.35 - gy
            speed = np.hypot(vx, vy) + 1e-9
            nx, ny = np.clip(x + vx / speed, 1, n - 3), np.clip(y + vy / speed, 1, m - 3)
            i2, j2 = nx.astype(np.int32), ny.astype(np.int32)
            drop = here - flat[i2 * m + j2]  # near enough
            can = np.clip(drop, 0, 0.004) * water * 3.2
            change = np.where(can > soil, (can - soil) * 0.18, (can - soil) * 0.25)
            change = np.minimum(change, 0.0011)
            soil = soil + change
            flat = flat - sum(np.bincount(q, change * s, n * m) for q, s in zip(corners, shares)).astype(np.float32)
            flow += np.bincount(k, water, n * m).astype(np.float32)
            x, y, water = nx, ny, water * 0.985
        h = flat.reshape(n, m)
    return h, blur(flow.reshape(n, m), 1)


# --- Two pieces of land. x = km inland, z = km down the line, the player stands at 0, 0

class Land:
    """Heights on a grid that starts at (x0, z0)."""

    def __init__(self, h, x0, z0, flow):
        self.h, self.x0, self.z0, self.flow = h, x0, z0, flow
        # How open to the sky: is it higher or lower than what is around it?
        self.open = np.clip(0.62 + sum((h - blur(h, r)) / (r * CELL) * w for r, w in ((3, 0.35), (10, 0.6), (30, 0.55))), 0.08, 1.15)
        self.steep = np.hypot(*np.gradient(blur(h, 1), CELL))

    def at(self, table, x, z):
        gx, gz = np.clip((x - self.x0) / CELL, 0, table.shape[0] - 1.01), np.clip((z - self.z0) / CELL, 0, table.shape[1] - 1.01)
        i, j = gx.astype(np.int32), gz.astype(np.int32)
        fx, fz = (gx - i).astype(np.float32), (gz - j).astype(np.float32)
        return (table[i, j] * (1 - fx) + table[i + 1, j] * fx) * (1 - fz) + (table[i, j + 1] * (1 - fx) + table[i + 1, j + 1] * fx) * fz

    def near(self, x, z):
        i = np.clip(((x - self.x0) / CELL).astype(np.int32), 0, self.h.shape[0] - 1)
        j = np.clip(((z - self.z0) / CELL).astype(np.int32), 0, self.h.shape[1] - 1)
        return self.h[i, j]


def along(points, X, Z):
    """The nearest place on a line of [x, z, height]: how far away it is, and how high."""
    line = np.concatenate([np.linspace(a, b, 40, endpoint=False) for a, b in zip(points[:-1], points[1:])] + [points[-1:]])
    best, height = np.full(X.shape, 1e9, np.float32), np.zeros(X.shape, np.float32)
    for x, z, h in line:
        d = np.hypot(X - x, Z - z)
        near = d < best
        best[near], height[near] = d[near], h
    return best, blur(height, 6)


def coast():
    # The crest: angle, distance, height
    crest = np.array([[188, 7.4, 0.10], [180, 6.6, 0.28], [168, 5.6, 0.62], [152, 4.4, 0.72], [132, 3.4, 0.86], [112, 2.75, 0.74], [92, 2.5, 0.70], [76, 2.45, 0.72], [62, 2.5, 0.60],
                      [47, 2.62, 0.50], [34, 2.8, 0.70], [23.5, 2.9, 0.98], [15.5, 3.0, 1.22], [10.5, 3.15, 1.00], [6, 3.3, 0.58], [2, 3.45, 0.33], [-2, 3.6, 0.12], [-5, 3.7, 0.01]])
    a = np.radians(crest[:, 0])
    points = np.stack([np.sin(a) * crest[:, 1], np.cos(a) * crest[:, 1], crest[:, 2]], -1)
    x0, z0, nx, nz = -0.6, -7.6, 1080, 2080
    COARSE = 8
    X, Z = np.meshgrid(x0 + np.arange(nx // COARSE + 2) * CELL * COARSE, z0 + np.arange(nz // COARSE + 2) * CELL * COARSE, indexing='ij')
    X2, Z2 = X + 0.13 * fbm(X * 1.7, Z * 1.7, 3), Z + 0.13 * fbm(X * 1.7 + 40, Z * 1.7, 3)
    d, height = along(points, X2, Z2)
    big = np.stack([np.asarray(Image.fromarray(v.astype(np.float32)).resize((v.shape[1] * COARSE, v.shape[0] * COARSE), Image.BICUBIC))[:nx, :nz] for v in (d, height)])
    d, height = big
    X, Z = np.meshgrid(x0 + np.arange(nx) * CELL, z0 + np.arange(nz) * CELL, indexing='ij')
    # Cliffs under the crest, then a long green apron down to the sea.
    wall = 0.66 * np.exp(-(d / 0.30) ** 1.5) + 0.34 * (1 - smoothstep(0.05, 1.5, d))
    h = height * wall
    h *= 1 + 0.42 * (ridged(X * 1.5, Z * 1.5, 4) - 0.55) + 0.1 * fbm(X * 4, Z * 4, 3)
    h += 0.05 * fbm(X * 2.2 + 9, Z * 2.2, 4) * smoothstep(0.02, 0.2, h)
    turn = (np.degrees(np.arctan2(X, Z)) + 90) % 360 - 90
    h = np.maximum(h, 0) * smoothstep(-7.4, 1, turn) * smoothstep(186, 174, turn) + 0.004  # both ends slide into the sea
    return carve(h.astype(np.float32), x0, z0)


def island():
    size = 420
    a, far = np.radians(-47), 5.2
    x0, z0 = np.sin(a) * far - size / 2 * CELL, np.cos(a) * far - size / 2 * CELL
    X, Z = np.meshgrid((np.arange(size) / size - 0.5) * 2, (np.arange(size) / size - 0.5) * 2, indexing='ij')
    X2, Z2 = X + 0.16 * fbm(X * 2 + 3, Z * 2, 3), Z + 0.16 * fbm(X * 2, Z * 2 + 7, 3)
    peak = lambda x, z, r: np.maximum(0, 1 - np.hypot(X2 - x, Z2 - z) / r)
    h = np.maximum(np.maximum(0.5 * peak(0.05, 0.0, 0.62) ** 1.35, 0.27 * peak(-0.32, 0.3, 0.42) ** 1.2), 0.17 * peak(0.42, -0.36, 0.42))
    h = h * (1 + 0.35 * (ridged(X * 3, Z * 3, 4) - 0.55)) - 0.012
    return carve(h.astype(np.float32), x0, z0)


def carve(h, x0, z0):
    h = gullies(h, 4.2, 5, 0.27)
    h, flow = rain(np.maximum(h, -0.02), 260000 if h.size > 1e6 else 60000, 5)
    return Land(h.astype(np.float32), x0, z0, flow)


# --- Trees

def forest():
    """A square kilometre and a half of tree tops that carries on past its edges: height (0..1) and a random number for each tree."""
    n, cells = 1024, 168
    x, y = np.meshgrid(np.arange(n) * cells / n, np.arange(n) * cells / n, indexing='ij')
    i, j = x.astype(int), y.astype(int)
    jx, jy, size, own = rng.random((4, cells, cells)).astype(np.float32)
    top, who = np.zeros((n, n), np.float32), np.zeros((n, n), np.float32)
    for di in (-1, 0, 1):
        for dj in (-1, 0, 1):
            a, b = (i + di) % cells, (j + dj) % cells
            d2 = (x - i - di - 0.15 - 0.7 * jx[a, b]) ** 2 + (y - j - dj - 0.15 - 0.7 * jy[a, b]) ** 2
            r = 0.5 + 0.45 * size[a, b] ** 2
            dome = np.sqrt(np.maximum(0, 1 - d2 / r ** 2)) * (0.45 + 0.55 * size[a, b])
            over = dome > top
            top[over], who[over] = dome[over], own[a, b][over]
    return top, who


TREES, TREE_ID = forest()
TREE_TILE, TREE_TALL = 1.5, 0.0085  # km


def trees(table, x, z):
    n = table.shape[0]
    gx, gz = x / TREE_TILE * n, z / TREE_TILE * n
    i, j = np.floor(gx).astype(np.int32), np.floor(gz).astype(np.int32)
    fx, fz = (gx - i).astype(np.float32), (gz - j).astype(np.float32)
    at = lambda a, b: table[a % n, b % n]
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fz) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fz


def wooded(land, x, z):
    """Where trees can hold on: not on sheer rock, and only grass and ferns on the sharpest crests."""
    steep = land.at(land.steep, x, z)
    patch = fbm(x * 9 + 50, z * 9, 3)
    return smoothstep(2.6, 1.4, steep + patch * 0.5) * (0.35 + 0.65 * smoothstep(1.12, 0.72, land.at(land.open, x, z) + patch * 0.12))


def surface(land, x, z):
    return land.at(land.h, x, z) + trees(TREES, x, z) * TREE_TALL * wooded(land, x, z)


# --- What you see from the beach

def see(land, angles, rows):
    """For every pixel: how far away the first thing in the way is. 0 = nothing but sky."""
    steps = 2600
    r = 0.35 * (9.5 / 0.35) ** (np.arange(steps) / (steps - 1))
    far = np.zeros((rows, len(angles)), np.float32)
    want = np.tan(np.radians(TOP + (LOW - TOP) * (np.arange(rows) + 0.5) / rows))[::-1]  # from the bottom up
    for start in range(0, len(angles), 256):
        a = np.radians(angles[start:start + 256])[None]
        rr = r[:, None]
        h = surface(land, np.sin(a) * rr, np.cos(a) * rr)
        h = np.where(land.at(land.h, np.sin(a) * rr, np.cos(a) * rr) > 0.007, h, -1)
        slope = np.maximum.accumulate((h - EYE) / rr, 0)
        for c in range(slope.shape[1]):
            k = np.searchsorted(slope[:, c], want)
            ok = k < steps
            k1 = np.clip(k, 1, steps - 1)
            lo, hi = slope[k1 - 1, c], slope[k1, c]
            t = np.clip((want - lo) / np.maximum(hi - lo, 1e-9), 0, 1)
            far[::-1, start + c][ok] = (r[k1 - 1] + (r[k1] - r[k1 - 1]) * t)[ok]
    return far


def sun_at(hour):
    a = np.radians(np.interp(hour, *np.array(SUN_PATH).T))
    up = np.radians(max(5, np.sin((hour - SUNRISE) / (SUNSET - SUNRISE) * np.pi) * NOON_HEIGHT))
    return np.array([np.sin(a) * np.cos(up), np.sin(up), np.cos(a) * np.cos(up)])


def sunny_hours(land, x, y, z):
    """Between which hours does the sun reach these places? 0 = sunrise, 1 = sunset."""
    count = 40
    best_from, best_len = np.zeros(x.shape, np.float32), np.zeros(x.shape, np.float32)
    since = np.zeros(x.shape, np.float32)
    for k in range(count):
        s = sun_at(SUNRISE + (k + 0.5) / count * (SUNSET - SUNRISE))
        lit = np.ones(x.shape, bool)
        for step in range(30):
            d = 0.022 * 1.17 ** step
            lit &= land.near(x + s[0] * d, z + s[2] * d) < y + s[1] * d + 0.004
        since = np.where(lit, since + 1, 0)
        longer = since > best_len
        best_len[longer] = since[longer]
        best_from[longer] = k + 1 - since[longer]
    # Lit from the first to the last minute? Then make sure nothing fades at the ends.
    start, end = best_from / count, (best_from + best_len) / count
    return np.where(start <= 0, 0, 0.1 + 0.8 * start), np.where(end >= 1, 1, 0.1 + 0.8 * end)


def paint(land, x, z, bush, ident, crown):
    """What grows there."""
    steep, open_ = land.at(land.steep, x, z), land.at(land.open, x, z)
    height = land.at(land.h, x, z)
    big, small = fbm(x * 2.6 + 70, z * 2.6, 4), fbm(x * 14, z * 14 + 20, 3)
    rgb = lambda *c: np.array(c, np.float32)
    mix = lambda a, b, t: a + (b - a) * t[..., None]
    wood = mix(rgb(0.034, 0.082, 0.020), rgb(0.092, 0.170, 0.030), np.clip(0.45 + 0.7 * big + 0.8 * (ident - 0.5), 0, 1))
    wood = mix(wood, rgb(0.17, 0.21, 0.060), 0.7 * smoothstep(0.86, 1.0, ident))  # kukui trees are pale
    wood = wood * (0.62 + 0.6 * crown)[..., None]
    grass = mix(rgb(0.095, 0.170, 0.030), rgb(0.220, 0.245, 0.070), np.clip(0.4 + 0.9 * small + 0.4 * big, 0, 1))
    # Sheer walls carry ferns and bushes, wherever there is a crack to hold on to.
    grass = mix(grass, rgb(0.030, 0.070, 0.018), smoothstep(-0.15, 0.55, bush) * smoothstep(0.7, 1.6, steep))
    c = mix(grass, wood, wooded(land, x, z))
    c = mix(c, c * rgb(0.55, 0.68, 0.72), smoothstep(0.62, 0.25, open_))  # damp and dark in the folds
    c = mix(c, c * rgb(1.35, 1.25, 1.1), smoothstep(0.72, 1.05, open_) * 0.8)
    # Basalt, in layers, wherever it is too steep to grow.
    layers = 0.5 + 0.5 * np.sin((height * 60 + 1.5 * noise(x * 6, z * 6)) * 2.4)
    rock = mix(rgb(0.048, 0.048, 0.040), rgb(0.165, 0.155, 0.125), np.clip(0.3 * layers + 0.5 * small + 0.35 * ident, 0, 1))
    c = mix(c, rock, smoothstep(2.5, 3.9, steep + 0.9 * small + 0.5 * big - 1.6 * bush) * 0.8)
    # Red earth where a slope came down.
    c = mix(c, rgb(0.20, 0.095, 0.05), smoothstep(0.95, 1.5, small + 0.7 * big - 0.25 * open_ - 0.2 * steep) * 0.45)
    # Bare rock at the very foot, where the swell keeps it clean.
    return mix(rgb(0.085, 0.080, 0.066), c, smoothstep(0.006, 0.016, height))


def shrink(v):
    h, w = v.shape[0] // MORE, v.shape[1] // MORE
    return v.reshape((h, MORE, w, MORE) + v.shape[2:]).mean((1, 3))


def render(land, angles, rows):
    far = see(land, angles, rows)
    there = far > 0
    a = np.broadcast_to(np.radians(angles)[None], far.shape)[there]
    r = far[there]
    x, z = np.sin(a) * r, np.cos(a) * r
    e = 0.0016
    y = surface(land, x, z)
    dx, dz = (surface(land, x + e, z) - surface(land, x - e, z)) / (2 * e), (surface(land, x, z + e) - surface(land, x, z - e)) / (2 * e)
    n = np.stack([-dx, np.ones_like(dx), -dz], -1)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    # As seen from the beach. To the right of somebody looking at angle a is (-cos a, sin a).
    right = -n[:, 0] * np.cos(a) + n[:, 2] * np.sin(a)
    # On a wall the map has no room for detail, so measure along it and up it instead.
    walk = a * r
    bushes = lambda u, v: fbm(u * 26 + 0.8 * noise(u * 9, v * 9), v * 15, 5)
    bush = bushes(walk, y)
    wall = smoothstep(0.7, 1.8, land.at(land.steep, x, z)) * 0.0042
    right = right - np.clip((bushes(walk + 0.0015, y) - bush) / 0.0015 * wall, -0.3, 0.3)
    up = n[:, 1] - np.clip((bushes(walk, y + 0.0015) - bush) / 0.0015 * wall, -0.3, 0.3)
    longer = np.maximum(1, np.hypot(right, up) / 0.98)
    right, up = right / longer, up / longer
    crown = trees(TREES, x, z)
    ident = trees(TREE_ID, x, z)
    colour = paint(land, x, z, bush, ident, crown)
    open_ = np.clip(land.at(land.open, x, z), 0, 1) * (0.55 + 0.45 * np.clip(crown + 1 - wooded(land, x, z), 0, 1))
    start, end = sunny_hours(land, x, y, z)

    def picture(values, empty):
        out = np.full(far.shape + values.shape[1:], empty, np.float32)
        out[there] = values
        return out

    alpha = shrink(there.astype(np.float32))
    # Average over the part of each pixel that is mountain.
    mean = lambda v, empty: np.where(alpha[..., None] > 0, shrink(picture(v, 0)) / np.maximum(alpha, 1e-6)[..., None], empty)
    colour = mean(colour, 0.05)
    shape = mean(np.stack([right * 0.5 + 0.5, up * 0.5 + 0.5, open_], -1), 0.5)
    light = mean(np.stack([start, end, np.minimum(1, r / 10)], -1), 0.5)
    return colour, alpha, shape, light


def spread(picture, alpha):
    """Let every column carry on upwards past the skyline, so that no wrong colour bleeds in from the sky."""
    top = np.argmax(alpha > 0.3, 0)
    rows = np.arange(alpha.shape[0])[:, None]
    take = np.where(alpha.max(0) > 0.3, np.maximum(rows, top + 1), rows)
    return picture[np.minimum(take, alpha.shape[0] - 1), np.arange(alpha.shape[1])[None]]


def main():
    lands = dict(coast=coast(), island=island())
    print('the land is there')
    parts, x = [], 0
    pieces = []
    for p in PIECES:
        w = int(round(WIDE * p['share']))
        a0, a1 = p['a']
        # The angle grows to the left when you look at it, so the picture runs from a1 to a0.
        angles = a1 + (a0 - a1) * (np.arange(w * MORE) + 0.5) / (w * MORE)
        parts.append(render(lands[p['land']], angles, HIGH * MORE))
        alpha = parts[-1][1]
        columns = 72 if p['name'] == 'range' else 24
        # The skyline: how high the picture has to reach, column by column.
        tops = []
        for c in range(columns + 1):
            lo, hi = int(max(0, (c - 1) / columns * w)), int(min(w, (c + 1) / columns * w + 1))
            rows = np.nonzero(alpha[:, lo:hi].max(1) > 0.01)[0]
            tops.append(round(float(TOP + (LOW - TOP) * (max(0, rows[0] - 2) if len(rows) else HIGH) / HIGH), 2))
        pieces.append(dict(name=p['name'], left=a1, right=a0, u0=x / WIDE, u1=(x + w) / WIDE, tops=tops))
        x += w
        print(p['name'], w, 'pixels wide')
    colour, alpha, shape, light = (np.concatenate(v, 1) for v in zip(*parts))
    colour, shape, light = (spread(v, alpha) for v in (colour, shape, light))
    srgb = np.where(colour < 0.0031308, colour * 12.92, 1.055 * np.maximum(colour, 1e-6) ** (1 / 2.4) - 0.055)
    save(np.concatenate([srgb, alpha[..., None]], -1), 'colour.webp', quality=86, alpha_quality=85, method=6, exact=True)
    save(shape, 'shape.jpg', quality=82, subsampling=0, optimize=True)
    small = light[: HIGH // 2 * 2, : WIDE // 2 * 2].reshape(HIGH // 2, 2, WIDE // 2, 2, 3).mean((1, 3))
    save(small, 'light.jpg', quality=88, subsampling=0, optimize=True)
    info = dict(low=LOW, top=TOP, sunPath=SUN_PATH, pieces=pieces)
    json.dump(info, open(OUT + 'range.json', 'w'), separators=(',', ':'))


def save(picture, name, **how):
    Image.fromarray((np.clip(picture, 0, 1) * 255 + 0.5).astype(np.uint8)).save(OUT + name, **how)
    print(name, os.path.getsize(OUT + name) // 1024, 'kB')


main()
