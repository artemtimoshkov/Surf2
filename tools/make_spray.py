"""
Makes the three textures for spray and foam:   python3 tools/make_spray.py
Needs numpy and Pillow. Everything is made from noise, nothing is copied from a photo.

  puffs.webp   4 x 4 little pictures of water in the air. From the top row down:
               fine drops, torn threads of water, soft mist, dense bursts.
               Alpha = how thick. Red / green = how much more light comes from the
               right / top than from the left / bottom. Blue = how deep the light gets in.
  foam.webp    Foam seen from above. It tiles.
               Red = lace. It is levelled so that "red > t" covers exactly 1 - t of the
               picture: that is how foam dissolves smoothly from a blanket into threads.
               Green = little bubbles, blue = big soft clouds.
  sheet.webp   A curtain of water thrown up by the board: bottom = where it leaves the
               water, top = its torn edge. It tiles sideways. Red = levelled in the same
               way, green = fine drops.
"""
from pathlib import Path
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src" / "assets" / "spray"
rng = np.random.default_rng(7)


# ------------------------------------------------------------------ tools

def noise(shape, scale, power=1.8, stretch=None):
    """Cloudy noise that tiles in every direction. `scale` = size of the biggest blobs, as a fraction of the picture."""
    stretch = stretch or [1] * len(shape)
    axes = [np.fft.fftfreq(n) * n * s for n, s in zip(shape, stretch)]  # stretch 4 = features four times as long that way
    k = np.sqrt(sum(a ** 2 for a in np.meshgrid(*axes, indexing="ij")))
    low = 1 / scale
    amount = 1 / (low ** 2 + k ** 2) ** (power / 2 + (len(shape) - 2) * 0.25)
    amount.flat[0] = 0
    out = np.fft.ifftn(np.fft.fftn(rng.standard_normal(shape)) * amount).real
    return (out - out.mean()) / out.std()


def blur(a, radius):
    """Soft blur that wraps round the edges."""
    ky, kx = np.meshgrid(np.fft.fftfreq(a.shape[0]), np.fft.fftfreq(a.shape[1]), indexing="ij")
    return np.fft.ifft2(np.fft.fft2(a) * np.exp(-2 * (np.pi * radius) ** 2 * (kx ** 2 + ky ** 2))).real


def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def level(a):
    """Spread the values out so that every brightness covers the same area."""
    order = np.empty(a.size)
    order[np.argsort(a, axis=None)] = np.linspace(0, 1, a.size)
    return order.reshape(a.shape)


def cells(n, count, bend, seed):
    """Distance to the two nearest of `count`^2 random points, on a tile. `bend` pushes the picture about."""
    r = np.random.default_rng(seed)
    px, py = r.random((count, count)), r.random((count, count))
    y, x = np.meshgrid(np.arange(n) / n * count, np.arange(n) / n * count, indexing="ij")
    x, y = x + bend[0] * count, y + bend[1] * count
    ix, iy = np.floor(x).astype(int), np.floor(y).astype(int)
    best = np.full((2, n, n), 9.0)
    for dy in range(-2, 3):
        for dx in range(-2, 3):
            cx, cy = ix + dx, iy + dy
            d = np.hypot(cx + px[cy % count, cx % count] - x, cy + py[cy % count, cx % count] - y)
            best = np.sort(np.concatenate([best, d[None]]), axis=0)[:2]
    return best


def save(name, channels, quality):
    data = np.stack([np.clip(c, 0, 1) for c in channels], axis=-1)
    path = OUT / name
    Image.fromarray((data * 255 + 0.5).astype(np.uint8)).save(path, quality=quality, alpha_quality=85, method=6, exact=True)
    print(name, data.shape, path.stat().st_size // 1024, "KB")


# ------------------------------------------------------------------ water in the air

S = 256
row, col = np.meshgrid((np.arange(S) + 0.5) / S * 2 - 1, (np.arange(S) + 0.5) / S * 2 - 1, indexing="ij")
up = -row  # +1 at the top of the picture
EDGE = step(1.0, 0.86, np.maximum(np.abs(row), np.abs(col)))  # nothing may touch the neighbours


def relief(alpha, height):
    """Light and shade for a flat picture, as if `height` were its shape."""
    gy, gx = np.gradient(height)
    s = 1 / np.sqrt(1 + gx ** 2 + gy ** 2)
    return [0.5 - 0.5 * gx * s, 0.5 + 0.5 * gy * s, 0.55 + 0.45 * alpha, alpha]


def add_drops(alpha, height, number, spread, largest, streak, centre=(0, 0)):
    """Round drops, a few big ones and very many tiny ones."""
    for _ in range(number):
        x, y = rng.normal(0, spread, 2) + centre
        r = min(largest, 0.0042 / (rng.random() ** 0.62 + 0.02))
        if max(abs(x), abs(y)) > 0.84 - r * streak:
            continue
        tall = r * rng.uniform(1, streak)
        d = np.hypot((col - x) / r, (up - y) / tall)
        cover = np.clip((1 - d) * r * S / 2 + 0.5, 0, 1) * min(1, r * S / 1.6)
        alpha[:] = np.maximum(alpha, cover * rng.uniform(0.65, 1))
        height[:] = np.maximum(height, np.sqrt(np.clip(1 - d * d, 0, 1)) * r * S / 2)


def drops(i):
    alpha, height = np.zeros((S, S)), np.zeros((S, S))
    add_drops(alpha, height, [70, 120, 200, 45][i], [0.30, 0.34, 0.36, 0.26][i], [0.05, 0.035, 0.022, 0.075][i], 2.0)
    return relief(alpha, height)


def threads(i):
    """A sheet of water being torn into strings, moving upwards."""
    bend = noise((S, S), 0.4, 2.6) * 7  # strings of water are never straight
    streaks = noise((S, S), 0.16, 2.3, (5, 0.8)) + 0.5 * noise((S, S), 0.07, 2.0, (2.2, 1))
    shift = (np.arange(S)[None] + bend).round().astype(int) % S
    streaks = blur(np.take_along_axis(streaks, shift, 1), 0.7)
    body = np.exp(-np.abs(col / (0.40 + 0.20 * up)) ** 2.4 - np.abs((up + 0.1) / 0.68) ** 2.6)
    alpha = step(0.0, 0.42, body * 1.5 - 0.92 + streaks * 0.42) * (0.55 + 0.45 * step(-0.2, 1.2, streaks))
    height = blur(alpha, 2.5) * 9 + blur(streaks, 1.5) * alpha * 2.5
    add_drops(alpha, height, 90, 0.36, 0.028, 2.6, (0, 0.2))
    return relief(alpha * EDGE, height)


def cloud(i, dense):
    """A real little cloud in 3D, with light sent through it from four sides."""
    depth = 72
    z = np.linspace(-1, 1, depth)
    n = noise((S, S, depth), 0.30, 1.85, (1, 1, depth / S * 3.2))
    r2 = (col[..., None] / 0.74) ** 2 + (row[..., None] / 0.74) ** 2 + (z / 0.9) ** 2
    thick = np.clip((1 - np.sqrt(r2)) * (2.6 if dense else 1.8) + n * (0.62 if dense else 0.48) - (0.62 if dense else 0.42), 0, 1.1)
    thick *= EDGE[..., None] * (0.17 if dense else 0.052)
    seen = np.exp(-(np.cumsum(thick, axis=2) - thick))  # light that still gets from here to the eye
    weight = seen * (1 - np.exp(-thick))
    total = weight.sum(axis=2) + 1e-5

    def lit(axis, flip):
        t = np.flip(thick, axis) if flip else thick
        through = np.exp(-np.cumsum(t, axis=axis) * 0.5)
        return ((np.flip(through, axis) if flip else through) * weight).sum(axis=2) / total

    left, right, top, bottom = lit(1, False), lit(1, True), lit(0, False), lit(0, True)
    alpha = 1 - np.exp(-thick.sum(axis=2))
    out = [0.5 + 0.5 * (right - left), 0.5 + 0.5 * (top - bottom), (left + right + top + bottom) / 4, alpha]
    if dense:  # a burst also throws drops out of its edges
        a, h = np.zeros((S, S)), np.zeros((S, S))
        add_drops(a, h, 230, 0.42, 0.02, 1.8, (0, 0.05))
        single = relief(a, h)
        more = (a > out[3])[..., None]
        out = list(np.moveaxis(np.where(more, np.stack(single, -1), np.stack(out, -1)), -1, 0))
    return out


def puffs():
    makers = [drops, threads, lambda i: cloud(i, False), lambda i: cloud(i, True)]
    rows = [np.concatenate([np.stack(make(i)) for i in range(4)], axis=2) for make in makers]
    save("puffs.webp", np.concatenate(rows, axis=1), 70)


# ------------------------------------------------------------------ foam

def foam():
    n = 512
    lace = np.zeros((n, n))
    # Bubbles pop into round holes of every size. What is left between them is the lace.
    for count, weight, wobble, seed in [(6, 1.0, 0.030, 1), (13, 0.85, 0.014, 2), (29, 0.55, 0.006, 3)]:
        bend = [noise((n, n), 0.16, 2.2) * wobble for _ in "xy"]
        near, second = cells(n, count, bend, seed)
        lace += weight * np.exp(-((second - near) / 0.20) ** 1.3)
    patches = noise((n, n), 0.30, 3.0)
    lace = level(blur(lace, 0.8) + 0.30 * patches)
    bubbles = level(1 - cells(n, 64, [noise((n, n), 0.1) * 0.003] * 2, 5)[0] + 0.12 * noise((n, n), 0.05))
    save("foam.webp", [lace, bubbles, level(noise((n, n), 0.35, 2.8))], 78)


def sheet():
    n = 512
    y = np.linspace(1, 0, n)[:, None]  # 1 = the torn edge
    strings = noise((n, n), 0.09, 2.4, (4, 0.6)) + 0.6 * noise((n, n), 0.05, 2.2, (2.2, 0.8))
    shift = (np.arange(n)[None] + noise((n, n), 0.45, 2.8) * 16).round().astype(int) % n
    strings = np.take_along_axis(strings, shift, 1)
    near, second = cells(n, 12, [noise((n, n), 0.2, 2.6) * 0.03 for _ in "xy"], 9)
    web = np.exp(-((second - near) / 0.22) ** 1.3)  # holes open between the strings
    solid = level(blur(strings * 0.62 + web * 1.5, 0.8) + 0.3 * noise((n, n), 0.25, 3))
    fine = level(1 - cells(n, 46, [noise((n, n), 0.1) * 0.01] * 2, 11)[0])
    save("sheet.webp", [solid, fine * step(0, 0.3, y), web], 76)


if __name__ == "__main__":
    OUT.mkdir(parents=True, exist_ok=True)
    puffs()
    foam()
    sheet()
