"""
Makes the three pictures the water is drawn with. Run it again after a change:

    python3 tools/make_water_textures.py

They all repeat without a seam, because everything in here is made of waves that fit
exactly into the tile, or of points that wrap round its edges.

    waves.jpg  red, green: how the surface tilts   blue: how high it is
    foam.jpg   red: lace   green: fine bubbles     blue: big soft patches
    boil.jpg   red, green: how the lumps tilt      blue: how high they are

Lace, bubbles and patches are "ranked": every brightness covers equally much of the
picture. So "show everything brighter than 0.7" always gives you exactly 30 % foam.
"""
from pathlib import Path

import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parent.parent / "src/assets/water"
rng = np.random.default_rng()  # every picture starts it afresh, so that each can be made again on its own


def wavenumbers(n):
    k = np.fft.fftfreq(n, 1 / n)
    return np.meshgrid(k, k)  # x to the right, y down


def ranked(a):
    order = a.ravel().argsort().argsort()
    return (order / (a.size - 1)).reshape(a.shape)


def noise(n, low, high, slope):
    """Cloudy noise with all its waves between `low` and `high` per tile."""
    kx, ky = wavenumbers(n)
    k = np.hypot(kx, ky)
    size = np.where((k >= low) & (k <= high), np.maximum(k, 1) ** slope, 0)
    a = np.fft.ifft2(np.fft.fft2(rng.standard_normal((n, n))) * size).real
    return a / a.std()


def sample(a, x, y):
    """Look up `a` in between its pixels, wrapping round."""
    n = a.shape[0]
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = x - x0, y - y0
    p = lambda i, j: a[(y0 + j) % n, (x0 + i) % n]
    return (p(0, 0) * (1 - fx) + p(1, 0) * fx) * (1 - fy) + (p(0, 1) * (1 - fx) + p(1, 1) * fx) * fy


def tilt(h):
    """Slope of a height map to the right and upwards, in height per tile width."""
    n = h.shape[0]
    kx, ky = wavenumbers(n)
    H = np.fft.fft2(h)
    return np.fft.ifft2(2j * np.pi * kx * H).real, np.fft.ifft2(-2j * np.pi * ky * H).real  # rows count downwards


def save(name, channels, quality):
    rgb = np.stack([np.clip(c, 0, 1) for c in channels], -1)
    # subsampling=0: the three channels have nothing to do with each other, so keep all of each.
    Image.fromarray((rgb * 255 + 0.5).astype(np.uint8)).save(OUT / name, quality=quality, subsampling=0)
    print(name, (OUT / name).stat().st_size // 1024, "KB")


def signed(a, reach=3.0):
    """Around zero, so many standard deviations each way, to 0..1."""
    return 0.5 + 0.5 * a / (a.std() * reach)


def twice(a):
    """Twice as many pixels, still without a seam."""
    n = a.shape[0]
    tiles = Image.fromarray(np.tile(a, (3, 3)).astype(np.float32)).resize((n * 6, n * 6), Image.BICUBIC)
    return np.asarray(tiles)[2 * n : 4 * n, 2 * n : 4 * n]


def waves(n=512):
    """
    A patch of wind sea, the way films do it (Tessendorf): thousands of waves with random
    phases, the long ones higher than the short ones, most of them running with the wind.
    Then the water is pulled together at the crests, which makes them sharp and the troughs round.
    """
    global rng
    rng = np.random.default_rng(7)
    kx, ky = wavenumbers(n)
    k = np.maximum(np.hypot(kx, ky), 1e-6)
    peak = 7.0  # waves per tile where most of the energy is
    spectrum = np.exp(-1.25 * (peak / k) ** 2) / k**3.55 * np.exp(-((k / 150) ** 2))
    along = (kx * 0.88 + ky * 0.47) / k
    spectrum *= 0.25 + 0.75 * along**2
    spectrum[k < 3] = 0  # nothing as big as the tile itself, or you would see it repeat
    H = np.fft.fft2(rng.standard_normal((n, n))) * np.sqrt(spectrum)
    h = np.fft.ifft2(H).real
    dx, dy = (np.fft.ifft2(-1j * c / k * H).real for c in (kx, ky))
    bunching = tilt(dx)[0].std() / n
    pull = 0.3 / bunching  # 0 = round waves, more = sharper, until they fold over
    y, x = np.mgrid[0:n, 0:n].astype(float)
    # Go looking for the bit of water that ended up here.
    px, py = x, y
    for _ in range(6):
        px, py = x + pull * sample(dx, px, py), y + pull * sample(dy, px, py)
    sharp = sample(h, px, py)
    sx, sy = tilt(sharp)
    save("waves.jpg", [signed(sx, 3.4), signed(sy, 3.4), signed(sharp)], 90)


def cells(n, count, warp):
    """Distance to the nearest and second nearest of some random points, with the space in between bent by `warp`."""
    points = rng.random((count, 2)) * n
    y, x = np.mgrid[0:n, 0:n].astype(float)
    x, y = x + warp[0], y + warp[1]
    f1 = np.full((n, n), 1e9)
    f2 = f1.copy()
    for px, py in points:
        ax = np.abs((x - px + n / 2) % n - n / 2)
        ay = np.abs((y - py + n / 2) % n - n / 2)
        d = np.hypot(ax, ay)
        f2 = np.where(d < f1, f1, np.minimum(f2, d))
        f1 = np.minimum(f1, d)
    return f1, f2


def foam(n=1024):
    """
    Foam on the sea is a net: bubbles collect along the lines where water sinks, and holes of
    clean water open in between. So: the borders between random cells, big and small, bent
    out of shape, and thicker in some places than in others.
    Where on the sea it lies is up to the shader.
    """
    global rng
    rng = np.random.default_rng(8)
    size = 512
    swirl = lambda strength, low, high: [noise(size, low, high, -1.6) * strength for _ in range(2)]
    net = np.zeros((size, size))
    for count, weight, bend in [(26, 0.8, 13), (120, 0.75, 8), (520, 0.42, 4)]:
        f1, f2 = cells(size, count, swirl(bend, 2, 40))
        width = size / np.sqrt(count)
        net += weight * np.exp(-((f2 - f1) / (width * 0.2)))
    patches = noise(size, 3, 14, -1.2)
    net = net * (1 + 0.3 * np.tanh(patches)) + 0.08 * noise(size, 24, 200, -0.8)
    big = twice(net) + 0.05 * noise(n, 90, 420, -0.4)

    # Bubbles: small round domes of many sizes.
    fine = np.zeros((size, size))
    for count, weight in [(1500, 1.0), (4200, 0.6)]:
        f1, _ = cells(size, count, swirl(1.5, 4, 40))
        fine += weight * np.sqrt(np.maximum(0, 1 - (f1 / (size / np.sqrt(count) * 0.75)) ** 2))
    fine = twice(fine) + 0.05 * noise(n, 40, 400, -0.6)
    save("foam.jpg", [ranked(big), ranked(fine), ranked(noise(n, 2, 60, -1.7))], 80)


def boil(n=512):
    """White water: round lumps on lumps on lumps, like a cauliflower, with sharp dark creases."""
    global rng
    rng = np.random.default_rng(9)
    h = np.zeros((n, n))
    for count, weight, bend in [(16, 1.0, 26), (75, 0.52, 13), (330, 0.27, 6), (1400, 0.12, 2)]:
        f1, _ = cells(n, count, [noise(n, 2, 30, -1.5) * bend for _ in range(2)])
        r = n / np.sqrt(count)
        h += weight * np.sqrt(np.maximum(0, 1 - (f1 / (r * 1.05)) ** 2))
    h = h + 0.08 * noise(n, 2, 12, -1.2)
    soft = np.fft.ifft2(np.fft.fft2(h) * np.exp(-((np.hypot(*wavenumbers(n)) / 110) ** 2))).real
    sx, sy = tilt(soft)
    save("boil.jpg", [signed(sx, 2.8), signed(sy, 2.8), (soft - soft.min()) / np.ptp(soft)], 86)


OUT.mkdir(parents=True, exist_ok=True)
waves()
foam()
boil()
