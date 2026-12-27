"""
Bakes the clouds.

    python3 tools/bake_clouds.py       -> src/assets/sky/{cumulus,cap,high}.webp

cumulus.webp: half a horizon of fair weather clouds, 180 degrees wide and 28 high. Each cloud is
grown in 3D like a cauliflower (puffs on puffs on puffs) with ragged edges, and then we let
light soak through it from three sides:
    red    how much light arrives from the upper left
    green  ...from the upper right
    blue   ...from straight above
    alpha  how much of the sky behind it is hidden. Faraway clouds are paler: that is the haze
The shader mixes the three by where the sun stands, so one picture works at every hour.

cap.webp: the same three lights for the one that is stuck on the highest summit.

high.webp: things high up, looking straight up at them. It carries on past its edges.
    red    cirrus: ice, combed out by the wind
    green  a mackerel sky, for the sunsets
    blue   where the shadows of the low clouds fall on the hills
"""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '../src/assets/sky/')
WIDE, HIGH = 4096, 640
PER_DEGREE = WIDE / 180
rng = np.random.default_rng(11)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# --- Cumulus

def value_noise(shape, cell):
    """Smooth random numbers in 3D, about 0..1."""
    size = [int(np.ceil(n / cell)) + 2 for n in shape]
    v = rng.random(size).astype(np.float32)
    for axis, n in enumerate(shape):
        x = np.arange(n) / cell
        i = x.astype(int)
        f = x - i
        f = (f * f * (3 - 2 * f)).astype(np.float32)
        f = f.reshape([-1 if a == axis else 1 for a in range(3)])
        v = np.take(v, i, axis) * (1 - f) + np.take(v, i + 1, axis) * f
    return v


def grow(nx, ny, nz):
    """One cloud. x to the right, y up, z away from us. Returns how thick the mist is everywhere."""
    body = np.zeros((nx, ny, nz), np.float32)

    def puff(x, y, z, r):
        lo = [max(0, int(c - r)) for c in (x, y, z)]
        hi = [min(n, int(c + r) + 1) for c, n in zip((x, y, z), (nx, ny, nz))]
        if any(a >= b for a, b in zip(lo, hi)):
            return
        gx, gy, gz = np.ogrid[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
        d = 1 - np.sqrt((gx - x) ** 2 + (gy - y) ** 2 + (gz - z) ** 2).astype(np.float32) / r
        part = body[lo[0]:hi[0], lo[1]:hi[1], lo[2]:hi[2]]
        np.maximum(part, d * min(1, r / 24), out=part)

    towers = rng.integers(2, 5)
    middle = [(nx * rng.uniform(0.3, 0.7), rng.uniform(0.55, 1)) for _ in range(towers)]
    for i in range(26):
        if i < 12:  # a row of big ones along the flat bottom
            x, tall = nx * (0.5 + 0.31 * rng.uniform(-1, 1)), 0.25
        else:  # and some climbing up in towers
            x, tall = middle[i % towers]
            x += nx * 0.07 * rng.normal()
        edge = 1 - abs(x / nx - 0.5) * 1.7
        r = ny * rng.uniform(0.15, 0.25) * max(0.4, edge)
        y = 14 + r * 0.45 + (ny * tall * edge * 0.62 * rng.random() if i >= 12 else 0)
        z = nz * (0.5 + 0.18 * rng.normal())
        r = min(r, nz / 2 - abs(z - nz / 2) - 2)
        if r < 6:
            continue
        puff(x, y, z, r)
        for _ in range(16):
            a, up = rng.uniform(0, 2 * np.pi), rng.uniform(-0.25, 1)
            s = np.sqrt(1 - up * up)
            x2, y2, z2, r2 = x + r * 0.8 * s * np.cos(a), y + r * 0.8 * up, z + r * 0.8 * s * np.sin(a), r * rng.uniform(0.3, 0.52)
            puff(x2, y2, z2, r2)
            for _ in range(7):
                a, up = rng.uniform(0, 2 * np.pi), rng.uniform(-0.2, 1)
                s = np.sqrt(1 - up * up)
                puff(x2 + r2 * 0.85 * s * np.cos(a), y2 + r2 * 0.85 * up, z2 + r2 * 0.85 * s * np.sin(a), r2 * rng.uniform(0.3, 0.5))
    # Push everything about a little, so that no puff stays a perfect ball.
    push = [((value_noise(body.shape, 30) - 0.5) * 30 + (value_noise(body.shape, 13) - 0.5) * 11 + (value_noise(body.shape, 6) - 0.5) * 3.5) for _ in range(3)]
    gx, gy, gz = np.ogrid[0:nx, 0:ny, 0:nz]
    body = body[tuple(np.clip((g + p).astype(np.int32), 0, n - 1) for g, p, n in zip((gx, gy, gz), push, (nx, ny, nz)))]
    ragged = sum(value_noise(body.shape, c) * w for c, w in ((22, 0.32), (11, 0.28), (5.5, 0.24), (2.7, 0.2)))
    mist = smoothstep(0.0, 0.14, body - np.maximum(ragged - 0.3, 0) * 0.34) * (body > 0)
    y = np.arange(ny)[None, :, None] + (ragged - 0.5) * 14
    return (mist * smoothstep(10, 22, y)).astype(np.float32)


def soak(mist, side):
    """How much light reaches every place, coming from the upper left (-1), the upper right (1) or above (0)."""
    deep = np.zeros_like(mist)
    slide = 1.35 * side
    whole, part = int(np.floor(slide)), slide - np.floor(slide)
    length = np.hypot(1, slide)
    for y in range(mist.shape[1] - 2, -1, -1):
        above = deep[:, y + 1] + mist[:, y + 1] * length
        if side:
            above = np.roll(above, -whole, 0) * (1 - part) + np.roll(above, -whole - 1, 0) * part
        deep[:, y] = above
    # Light in a cloud bounces on and on, so it gets much further than a straight line would.
    return 0.62 * np.exp(-deep * 0.075) + 0.38 * np.exp(-deep * 0.012)


def look(mist):
    """What you see of it from far away: three kinds of light, already multiplied by the fourth, how solid it is."""
    lights = [soak(mist, side) for side in (-1, 1, 0)]
    out = np.zeros(mist.shape[:2] + (4,), np.float32)
    through = np.ones(mist.shape[:2], np.float32)
    for z in range(mist.shape[2]):
        gone = through * (1 - np.exp(-mist[:, :, z] * 0.16))
        for c, light in enumerate(lights):
            out[..., c] += gone * light[:, :, z]
        out[..., 3] += gone
        through -= gone
    return out.transpose(1, 0, 2)[::-1]  # rows from the top down, like a picture


def resize(image, w, h):
    return np.stack([np.asarray(Image.fromarray(image[..., c]).resize((w, h), Image.LANCZOS)) for c in range(image.shape[2])], -1)


def horizon():
    kinds = []
    for i in range(12):
        nx, ny = [(384, 200), (320, 150), (384, 130), (256, 140)][i % 4]
        kinds.append(look(grow(nx, ny, 170)))
        print('cloud', i)
    sky = np.zeros((HIGH, WIDE, 4), np.float32)
    # Trade wind clouds all hang at the same height, so the further away, the lower and the closer together.
    clouds = [(i * 180 / 13 + rng.uniform(-6, 6), rng.uniform(6, 11)) for i in range(13)]
    clouds += [(rng.uniform(0, 180), np.sqrt(rng.uniform(12 ** 2, 48 ** 2))) for _ in range(120)]
    for i, (angle, km) in enumerate(sorted(clouds, key=lambda c: -c[1])):
        cloud = kinds[i % len(kinds)]
        if rng.random() < 0.5:
            cloud = cloud[:, ::-1][..., [1, 0, 2, 3]]
        wide = rng.uniform(0.7, 1.9) * (1.4 if km > 20 else 1)  # km
        w = max(8, int(np.degrees(wide / km) * PER_DEGREE))
        h = max(4, int(w * cloud.shape[0] / cloud.shape[1] * rng.uniform(0.8, 1.05)))
        bottom = HIGH - int(np.degrees(np.arctan(0.85 / km)) * PER_DEGREE) + int(h * 0.06)
        small = np.clip(resize(cloud, w, h), 0, 1) * np.exp(-km / 38)
        top = max(0, bottom - h)
        small = small[h - (bottom - top):]
        at = (int(angle * PER_DEGREE) + np.arange(w)) % WIDE
        sky[top:bottom, at] = small + sky[top:bottom, at] * (1 - small[..., 3:])
    solid = sky[..., 3:]
    light = sky[..., :3] / np.maximum(solid, 1e-3)
    light = np.where(solid > 0.004, light, 0.8)
    picture = np.concatenate([light, solid], -1)
    picture[:3, :, 3] = 0  # nothing touches the upper edge
    save(picture, 'cumulus.webp', 84)


def cap():
    """A flat, torn cloud, the kind that forms where the wind has to climb over a mountain."""
    nx, ny, nz = 480, 150, 130
    gx, gy, gz = np.ogrid[0:nx, 0:ny, 0:nz]
    x, y, z = gx / nx * 2 - 1, gy / ny * 2 - 1, gz / nz * 2 - 1
    lens = 1 - np.sqrt((x / 0.86) ** 2 + ((y + 0.25 * x * x) / 0.52) ** 2 + (z / 0.8) ** 2).astype(np.float32)
    torn = sum(value_noise((nx, ny, nz), c) * w for c, w in ((44, 0.36), (22, 0.28), (11, 0.2), (5.5, 0.16)))
    mist = smoothstep(0.0, 0.5, lens * 1.1 + (torn - 0.5) * 2.1 - 0.12) * smoothstep(0, 0.2, lens + 0.12) * 0.42
    picture = look(mist.astype(np.float32))
    solid = picture[..., 3:]
    light = np.where(solid > 0.004, picture[..., :3] / np.maximum(solid, 1e-3), 0.8)
    save(np.concatenate([light, solid], -1), 'cap.webp', 80)


# --- High clouds. All of it wraps round, because it is made of whole waves.

N = 1024


def field(low, high, slope, squash=1.0, seed=0):
    """Smooth random bumps between two sizes (waves per tile). squash > 1 stretches them out along x."""
    r = np.random.default_rng(seed)
    fy, fx = np.meshgrid(np.fft.fftfreq(N, 1 / N), np.fft.rfftfreq(N, 1 / N), indexing='ij')
    f = np.hypot(fx * squash, fy)
    keep = (f >= low) & (f <= high)
    wave = np.fft.rfft2(r.normal(size=(N, N))) * keep / np.maximum(f, 1) ** slope
    v = np.fft.irfft2(wave, (N, N))
    return (v - v.mean()) / v.std()


def sample(image, x, y):
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - i, y - j
    at = lambda a, b: image[b % N, a % N]
    return (at(i, j) * (1 - fx) + at(i + 1, j) * fx) * (1 - fy) + (at(i, j + 1) * (1 - fx) + at(i + 1, j + 1) * fx) * fy


def comb(image, u, v, steps, length):
    """Smear a picture along the wind."""
    y, x = np.meshgrid(np.arange(N, dtype=float), np.arange(N, dtype=float), indexing='ij')
    total, weight = np.zeros((N, N)), 0
    for i in range(steps):
        w = 1 - i / steps
        total += sample(image, x, y) * w
        weight += w
        du, dv = sample(u, x, y), sample(v, x, y)
        x, y = x + du * length, y + dv * length
    return total / weight


def high_clouds():
    bend = field(1, 4, 1.8, seed=1) * 46
    gy, gx = np.gradient(bend)
    u, v = 1 + gy, -gx  # wind that swirls a little, and never piles up
    streaks = comb(field(3, 90, 1.1, seed=2), u, v, 110, 1.5)
    streaks = np.maximum(0, streaks / streaks.std() + 0.35) / 3
    fibre = comb(field(30, 500, 0.5, seed=3), u, v, 70, 1.3)
    fibre = fibre / fibre.std()
    where = smoothstep(-0.7, 1.7, field(1, 7, 1.5, 1.6, seed=4) + 0.35 * field(8, 60, 1.2, 2.5, seed=9))
    cirrus = where * (streaks * (1 + 0.16 * fibre) * 1.25 + 0.1)

    ripples = field(26, 44, 0, 0.8, seed=5) + 0.5 * field(50, 160, 0.8, seed=6)
    patch = smoothstep(0.1, 1.6, field(1, 7, 1.3, seed=7))
    mackerel = (0.3 + 0.7 * smoothstep(-1.6, 2.2, ripples)) * patch

    shade = smoothstep(0.35, 1.1, field(2, 40, 1.7, seed=8))
    save(np.clip(np.stack([cirrus, mackerel, shade], -1), 0, 1), 'high.webp', 80)


def save(picture, name, quality):
    image = Image.fromarray((np.clip(picture, 0, 1) * 255 + 0.5).astype(np.uint8))
    image.save(OUT + name, quality=quality, method=6, alpha_quality=88, exact=True)
    print(name, os.path.getsize(OUT + name) // 1024, 'kB')


if __name__ == '__main__':
    high_clouds()
    horizon()
    cap()
