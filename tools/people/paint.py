"""Paints people. Everything is painted by where it is on the body (in metres, standing up), not by where it
lands on the texture, so patterns and seams run on over the edges of the pieces.

A painter gets `t`, the pixels of one piece: `t.pos`, `t.normal`, `t.uv`, `t.ao`. It returns a dict:
  rgb     colour as you see it (sRGB, 0..1)
  alpha   holes, for hair
  rough   0 mirror .. 1 chalk
  skin    1 where light seeps in a little
  dye_a, dye_b   where the game may change the colour: it multiplies
  height  bumps in metres, becomes a normal map
"""
import numpy as np
from PIL import Image, ImageDraw

from mesh import distance_to


def hexed(colour):
    return np.array([int(colour[i:i + 2], 16) for i in (1, 3, 5)]) / 255


def step(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    """From colour `a` to colour `b`. `t` may be one number, or one per pixel."""
    t = np.asarray(t)
    if t.ndim:
        t = t[..., None]
    return a * (1 - t) + b * t


# ---------------------------------------------------------------- randomness

def _hash(ix, iy, iz, seed):
    h = (ix * 374761393 + iy * 668265263 + iz * 2147483647 + seed * 1274126177) & 0xFFFFFFFF
    h = ((h ^ (h >> 13)) * 1274126177) & 0xFFFFFFFF
    return ((h ^ (h >> 16)) & 0xFFFF) / 65535


def noise(p, size, seed=0, stretch=(1, 1, 1)):
    """Soft random blobs about `size` metres across, from -1 to 1."""
    q = p / (size * np.array(stretch)) + 1000
    base = np.floor(q).astype(np.int64)
    f = q - base
    f = f * f * (3 - 2 * f)
    out = 0
    for dx in (0, 1):
        for dy in (0, 1):
            for dz in (0, 1):
                w = (f[:, 0] if dx else 1 - f[:, 0]) * (f[:, 1] if dy else 1 - f[:, 1]) * (f[:, 2] if dz else 1 - f[:, 2])
                out = out + w * _hash(base[:, 0] + dx, base[:, 1] + dy, base[:, 2] + dz, seed)
    return out * 2 - 1


def clouds(p, size, seed=0, layers=3, stretch=(1, 1, 1)):
    total, out = 0, 0
    for i in range(layers):
        out = out + noise(p, size / 2 ** i, seed + i, stretch) / 1.7 ** i
        total += 1 / 1.7 ** i
    return out / total


def spots(p, size, seed=0, radius=0.35):
    """Round dots at random places, one per cube of `size` metres at most."""
    q = p / size + 1000
    base = np.floor(q).astype(np.int64)
    best = np.zeros(len(p))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                c = base + [dx, dy, dz]
                r = [_hash(c[:, 0], c[:, 1], c[:, 2], seed + k) for k in range(4)]
                centre = c + np.stack(r[:3], axis=1)
                d = np.linalg.norm(q - centre, axis=1)
                best = np.maximum(best, step(1, 0.3, d / (radius * (0.35 + 0.65 * r[3]))) * (0.4 + 0.6 * r[3]))
    return best


# ---------------------------------------------------------------- pictures

class Picture:
    """A source picture you can look things up in. Shrunk first when we need less detail, so it does not sparkle."""
    def __init__(self, image, shrink=1):
        if shrink > 1.2:
            image = image.resize((max(1, round(image.width / shrink)), max(1, round(image.height / shrink))), Image.BOX)
        self.data = np.asarray(image, np.float32) / 255
        if self.data.ndim == 2:
            self.data = self.data[..., None]

    def __call__(self, uv):
        h, w = self.data.shape[:2]
        x, y = np.mod(uv[:, 0], 1) * w - 0.5, (1 - np.mod(uv[:, 1], 1)) * h - 0.5
        x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
        fx, fy = (x - x0)[:, None], (y - y0)[:, None]
        at = lambda i, j: self.data[np.clip(j, 0, h - 1), np.clip(i, 0, w - 1)]
        return (at(x0, y0) * (1 - fx) + at(x0 + 1, y0) * fx) * (1 - fy) + (at(x0, y0 + 1) * (1 - fx) + at(x0 + 1, y0 + 1) * fx) * fy


def decal(t, picture, middle, width, front):
    """Print a picture on the chest or the back, straight through. Gives its colour and how much of it there is."""
    h, w = picture.data.shape[:2]
    side = 1 if front else -1
    u = (t.pos[:, 0] - middle[0]) * side / width + 0.5
    v = (t.pos[:, 1] - middle[1]) / (width * h / w) + 0.5
    inside = (u > 0) & (u < 1) & (v > 0) & (v < 1) & (t.normal[:, 2] * side > 0.1)
    found = picture(np.stack([np.clip(u, 0.001, 0.999), np.clip(v, 0.001, 0.999)], axis=1))
    return found[:, :3], found[:, 3] * inside


# ---------------------------------------------------------------- our own prints

def _canvas(w, h):
    image = Image.new('RGBA', (w * 2, h * 2), (0, 0, 0, 0))
    return image, ImageDraw.Draw(image)


def _through(dots, steps=14):
    """A smooth line through these dots (Catmull-Rom)."""
    dots = np.array([dots[0], *dots, dots[-1]], float)
    a = np.arange(steps)[:, None] / steps
    line = [0.5 * (2 * q + (r - p) * a + (2 * p - 5 * q + 4 * r - n) * a ** 2 + (3 * q - p - 3 * r + n) * a ** 3) for p, q, r, n in zip(dots, dots[1:], dots[2:], dots[3:])]
    return np.concatenate([*line, dots[-1:]])


def print_sun_wave(sun='#ff5a36', wave='#ffffff', deep='#0f6d86'):
    """A low sun behind a curling wave, in a circle."""
    s = 1024
    image = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(image)
    d.ellipse((40, 40, s - 40, s - 40), fill=sun)
    for i in range(5):  # slices of sky in the sun
        y = 470 + i * 58
        d.rectangle((0, y, s, y + 8 + i * 6), fill=(0, 0, 0, 0))
    # The back of the wave climbs from the left, throws its lip over to the right, and hollows out underneath.
    back = [(-0.02, 0.80), (0.16, 0.72), (0.30, 0.58), (0.42, 0.42), (0.55, 0.32), (0.68, 0.32), (0.78, 0.40), (0.82, 0.51)]
    hollow = [(0.73, 0.46), (0.64, 0.45), (0.57, 0.52), (0.555, 0.62), (0.61, 0.73), (0.74, 0.80), (1.02, 0.83)]
    rounded = lambda dots: [tuple(s * v for v in dot) for dot in _through(dots)]
    d.polygon(rounded(back) + rounded(hollow) + [(s, s), (0, s)], fill=deep)
    for k in range(4):  # lines of water running up the back of it
        d.line(rounded([(x - 0.005 + 0.055 * k * (1 - 0.5 * i / 5), y + 0.062 * k + 0.01) for i, (x, y) in enumerate(back[1:6])]), fill=wave, width=13, joint='curve')
    d.line(rounded(back) + rounded(hollow), fill=wave, width=24, joint='curve')
    for x, y, r in ((0.86, 0.56, 0.019), (0.80, 0.585, 0.013), (0.90, 0.48, 0.012), (0.86, 0.645, 0.011)):
        d.ellipse((s * (x - r), s * (y - r), s * (x + r), s * (y + r)), fill=wave)
    ring = Image.new('L', (s, s), 0)
    ImageDraw.Draw(ring).ellipse((40, 40, s - 40, s - 40), fill=255)
    alpha = np.minimum(np.asarray(image.getchannel('A')), np.asarray(ring))
    image.putalpha(Image.fromarray(alpha))
    return Picture(image.resize((512, 512), Image.LANCZOS))


def print_palms(ink='#16415a', sun='#ffb03a'):
    s = 1024
    image = Image.new('RGBA', (s, s), (0, 0, 0, 0))
    d = ImageDraw.Draw(image)
    d.ellipse((230, 130, 800, 700), fill=sun)
    for x, top, lean in ((420, 300, -40), (640, 200, 70)):
        trunk = [(x + lean * (k / 20) ** 2, 860 - (860 - top) * k / 20) for k in range(21)]
        d.line(trunk, fill=ink, width=26, joint='curve')
        cx, cy = trunk[-1]
        for a in np.linspace(-0.4, np.pi + 0.4, 9):
            leaf = [(cx + np.cos(a) * r, cy - np.sin(a) * r * 0.75 + (r / 210) ** 2 * 95) for r in np.linspace(0, 210, 14)]
            up = [(px, py - 17 * np.sin(np.pi * i / 13)) for i, (px, py) in enumerate(leaf)]
            down = [(px, py + 20 * np.sin(np.pi * i / 13)) for i, (px, py) in enumerate(leaf)]
            d.polygon(up + down[::-1], fill=ink)
    for k in range(4):
        d.line([(x, 860 + 34 * k + 12 * np.sin(x / 50 + k)) for x in range(170 + 40 * k, 870 - 40 * k, 8)], fill=ink, width=14)
    return Picture(image.resize((512, 512), Image.LANCZOS))


def flowers(p, normal, size, seed, petals=5):
    """Hibiscus scattered over cloth. Returns how much petal, how much heart, and which flower (0..1)."""
    flat = np.stack([p[:, 0] * np.sign(normal[:, 2] + 1e-6) + 0.35 * p[:, 2], p[:, 1]], axis=1) / size + 500
    base = np.floor(flat).astype(np.int64)
    petal, heart, which = np.zeros(len(p)), np.zeros(len(p)), np.zeros(len(p))
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            c = base + [dx, dy]
            r = [_hash(c[:, 0], c[:, 1], c[:, 0] * 0, seed + k) for k in range(4)]
            d = flat - (c + 0.5 + (np.stack(r[:2], axis=1) - 0.5) * 0.7)
            radius = np.linalg.norm(d, axis=1) / (0.34 + 0.2 * r[2])
            angle = np.arctan2(d[:, 1], d[:, 0]) + r[3] * 6.28
            edge = 0.72 + 0.28 * np.abs(np.cos(angle * petals / 2)) ** 0.7
            this = step(1.04, 0.96, radius / edge)
            which = np.where(this > petal, r[2], which)
            vein = 0.72 + 0.28 * step(0.02, 0.16, np.abs(np.cos(angle * petals / 2)) * radius)
            petal = np.maximum(petal, this * vein)
            heart = np.maximum(heart, step(0.3, 0.2, radius))
    return petal, heart, which


# ---------------------------------------------------------------- cloth

def weave(t, size=0.0011, depth=0.00012):
    return depth * (np.sin(t.pos[:, 1] * 6.283 / size) * np.sin((t.pos[:, 0] + t.pos[:, 2]) * 6.283 / size))


def cloth(colour, pattern=None, dye='', rough=0.82, folds=0.0, seed=1, fade=0.10):
    """Ordinary cloth. `pattern(t, rgb)` prints on it. `folds` adds soft wrinkles where the source has none."""
    base = hexed(colour)

    def paint(t):
        n = len(t.pos)
        rgb = np.broadcast_to(base, (n, 3)).copy()
        out = dict(rough=np.full(n, rough), height=np.zeros(n), dye_a=np.zeros(n), dye_b=np.zeros(n))
        if dye:
            out[f'dye_{dye}'][:] = 1
        if pattern:
            rgb = pattern(t, rgb, out)
        worn = clouds(t.pos, 0.09, seed, 4)
        rgb = rgb * (1 + fade * worn[:, None])
        if folds:
            creases = clouds(t.pos, 0.07, seed + 9, 2, stretch=(1, 0.45, 1))
            ridge = (1 - np.abs(creases)) ** 4
            out['height'] += folds * 0.004 * ridge
            rgb = rgb * (1 - folds * 0.16 * (1 - ridge)[:, None] * step(-0.2, 0.6, -creases)[:, None])
        out['height'] += weave(t)
        out['rgb'] = rgb
        return out
    return paint


def seam(out, rgb, distance, dark=0.72, width=0.0016):
    """A stitched line where `distance` (metres) is zero."""
    line = np.exp(-(distance / width) ** 2)
    out['height'] -= line * 0.0008
    return rgb * (1 - (1 - dark) * line[:, None])


# ---------------------------------------------------------------- skin, eyes, hair

def skin(person, look):
    """`look` holds the mixed photographs and where things are on this face."""
    tan = hexed(person['tan'])
    freckles, stubble, beard = person.get('freckles', 0), person.get('stubble'), person.get('beard', 0)

    def paint(t):
        p = t.pos
        rgb = look.photo(t.uv)[:, :3] * tan / tan.max()
        light = rgb @ [0.3, 0.59, 0.11]
        soft = look.photo_soft(t.uv)[:, :3] * tan / tan.max() @ [0.3, 0.59, 0.11]
        height = np.clip(light - soft, -0.1, 0.1) * 0.004 + noise(p, 0.0016, 3) * 0.00005
        rough = 0.56 + 0.06 * clouds(p, 0.02, 5) - 0.6 * np.clip(light - soft, -0.05, 0.05)
        dark = soft.mean() < 0.42
        head = step(look.chin[1] - 0.07, look.chin[1] - 0.03, p[:, 1])
        front = step(0.0, 0.5, t.normal[:, 2]) * head
        # Sun gets to noses, cheeks and shoulders first.
        nose = np.exp(-(np.linalg.norm((p - look.nose) * [1, 1, 0.6], axis=1) / 0.02) ** 2) * front
        cheeks = sum(np.exp(-(np.linalg.norm((p - look.cheek * [s, 1, 1]) * [1, 1.2, 0.5], axis=1) / 0.022) ** 2) for s in (1, -1)) * front
        shoulders = step(0.15, 0.8, t.normal[:, 1]) * step(look.chest[1] + 0.06, look.chest[1] + 0.16, p[:, 1]) * (1 - head)
        flush = np.clip(0.8 * nose + 0.7 * cheeks + 0.35 * shoulders, 0, 1) * (0.25 if dark else 0.55)
        rgb = mix(rgb, rgb * [1.04, 0.84, 0.78], flush)
        rough -= 0.13 * nose + 0.04 * cheeks + 0.05 * front * step(look.eye[1] + 0.03, look.eye[1] + 0.05, p[:, 1])
        if freckles:
            where = np.clip(1.1 * nose + cheeks + 0.8 * shoulders + 0.12 * front, 0, 1) * freckles
            dots = np.maximum(spots(p, 0.0042, 21), 0.8 * spots(p, 0.007, 22, 0.25))
            rgb = mix(rgb, rgb * [0.72, 0.52, 0.42], np.clip(dots * where * 0.75, 0, 0.8))
        # Lips: a little more colour, a little more shine.
        d = (p - look.mouth) / [look.mouth_wide, 0.0115, 0.03]
        lips = step(1.15, 0.75, np.linalg.norm(d, axis=1)) * front
        rgb = mix(rgb, rgb * np.array(person.get('lips', [1.02, 0.86, 0.86])), lips)
        rough -= 0.14 * lips
        if stubble:
            low = look.mouth[1] + 0.016 - 0.9 * np.maximum(0, np.abs(p[:, 0]) - 0.03) + 1.6 * np.maximum(0, np.abs(p[:, 0]) - 0.047)
            area = step(0.006, -0.012, p[:, 1] - low - 0.004 * noise(p, 0.006, 8)) * step(look.chin[1] - 0.035, look.chin[1] - 0.012, p[:, 1] + 0.25 * (p[:, 2] - look.chin[2] + 0.03))
            area *= head * step(-0.045, -0.02, p[:, 2] - look.eye[2] + 0.045) * (1 - step(1.5, 1.1, np.linalg.norm(d * [1, 0.8, 1], axis=1)) * front)
            hairs = 0.55 + 0.45 * noise(p, 0.0013, 31, stretch=(1, 2.2, 1))
            rgb = mix(rgb, hexed(stubble), np.clip(area * (0.22 + beard * 0.75) * (hairs + beard * 0.35), 0, 1))
            rough += area * beard * 0.2
            height += area * beard * hairs * 0.0012
        # Short hair at the roots, so no bald skin shows between the strands.
        if look.scalp is not None:
            under = t.scalp * step(0.0, 0.02, p[:, 1] - look.eye[1] + 0.05 + 1.6 * np.maximum(0, look.eye[2] - 0.03 - p[:, 2]))
            under = under * (1 - step(0.2, 0.5, t.normal[:, 2]) * step(look.eye[1] + 0.072, look.eye[1] + 0.06, p[:, 1]))  # never on the forehead
            strands = 0.75 + 0.25 * noise(p, 0.0016, 41, stretch=(1, 3, 1))
            rgb = mix(rgb, look.root * strands[:, None], np.clip(under, 0, 1) * 0.92)
            rough += 0.2 * under
        # Eyebrows and the dark line of the lashes.
        near = np.nonzero((np.abs(p[:, 1] - look.brow_y) < 0.03) & (p[:, 2] > look.eye[2] - 0.03) & (head > 0.5))[0]
        if len(near):
            amount = look.brows(p[near])
            rgb[near] = mix(rgb[near], hexed(person['brow_color']), np.clip(amount * 1.1, 0, 0.93))
            height[near] += amount * 0.0006
            rough[near] += amount * 0.15
        rim = np.nonzero((np.abs(p[:, 1] - look.eye[1]) < 0.024) & (head > 0.5) & (p[:, 2] > look.eye[2] - 0.01))[0]
        if len(rim):
            upper = step(-0.004, 0.002, p[rim, 1] - look.eye[1])
            line = np.exp(-(distance_to(p[rim], look.lids, 0.006) / (0.0007 + 0.0011 * upper)) ** 2) * (0.35 + 0.65 * upper)
            rgb[rim] = mix(rgb[rim], rgb[rim] * person.get('liner', 0.3), line)
        return dict(rgb=rgb, rough=rough, skin=np.ones(len(p)), height=height)
    return paint


def mouth(t):
    """The dark between the lips."""
    n = len(t.pos)
    return dict(rgb=np.broadcast_to(hexed('#4a1d1a'), (n, 3)), rough=np.full(n, 0.5), skin=np.zeros(n))


def eyes(picture):
    def paint(t):
        rgb = picture(t.uv)[:, :3]
        # The lids throw a soft shadow on the ball.
        rgb = rgb * [1.0, 0.985, 0.97] * (0.72 + 0.34 * np.clip(t.ao, 0, 1))[:, None]
        return dict(rgb=rgb, rough=np.full(len(rgb), 0.06), skin=np.full(len(rgb), 0.3))
    return paint


def hair(picture, dark, light, streaks=0.35, strands=None, rough=0.5):
    """Dyed: the source only says how bright and where the holes are. `strands` draws them ourselves: which way they run in the picture."""
    dark, light = hexed(dark), hexed(light)

    def paint(t):
        found = picture(t.uv)
        n = len(t.pos)
        alpha = found[:, 3] if found.shape[1] == 4 else np.ones(n)
        value = found[:, :3].mean(axis=1) if found.shape[1] >= 3 else found[:, 0]
        height = np.zeros(n)
        if strands:
            q = np.concatenate([t.uv * strands, np.zeros((n, 1))], axis=1)
            fine = 0.5 * noise(q, 1, 51) + 0.5 * noise(q * 2.3, 1, 52)
            value = 0.45 + 0.5 * fine + 0.12 * clouds(t.pos, 0.05, 53)
            height = fine * 0.0007
        else:
            seen = value[alpha > 0.5]
            low, high = np.percentile(seen, [3, 97])
            value = np.clip((value - low) / max(high - low, 0.03), 0, 1)
        sun = step(-0.2, 0.7, noise(t.pos, 0.022, 54, stretch=(1, 4, 1))) * streaks
        value = np.clip(value * 0.85 + sun * 0.5, 0, 1) ** 1.2
        rgb = mix(np.broadcast_to(dark, (n, 3)), light, value * (0.75 + 0.25 * np.clip(t.ao * 1.6, 0, 1)))
        return dict(rgb=rgb, alpha=alpha, rough=np.full(n, rough) + 0.12 * (1 - value), height=height)
    return paint
