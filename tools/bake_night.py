"""
Bakes what only comes out at night.

    python3 tools/bake_night.py        -> src/assets/sky/milkyway.webp, src/assets/sky/moon.webp

milkyway.webp: all the way round the galaxy, and 35 degrees to each side of it.
moon.webp: a full moon, all but a sliver. Alpha is the disc.
"""
import os
import numpy as np
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '../src/assets/sky/')
rng = np.random.default_rng(3)


def smoothstep(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def cloudy(h, w, low, high, slope, squash=1.0):
    """Smooth random bumps that wrap round. Mean 0, spread 1."""
    fy, fx = np.meshgrid(np.fft.fftfreq(h, 1 / h) * w / h, np.fft.rfftfreq(w, 1 / w), indexing='ij')
    f = np.hypot(fx * squash, fy)
    wave = np.fft.rfft2(rng.normal(size=(h, w))) * ((f >= low) & (f <= high)) / np.maximum(f, 1) ** slope
    v = np.fft.irfft2(wave, (h, w))
    return (v - v.mean()) / v.std()


def milky_way():
    h, w = 512, 2048
    lat, lon = np.meshgrid(np.linspace(35, -35, h), np.linspace(-180, 180, w, endpoint=False), indexing='ij')
    lat = lat + 2.5 * cloudy(h, w, 1, 6, 1)
    centre = np.exp(-(lon / 38) ** 2)
    band = np.exp(-(np.abs(lat) / (7 + 6 * centre)) ** 1.6) * (0.35 + 0.65 * centre + 0.12 * cloudy(h, w, 3, 30, 1.2))
    bulge = np.exp(-(lon / 15) ** 2 - (lat / 9) ** 2) * 0.6
    grain = np.exp(0.42 * cloudy(h, w, 8, 400, 0.9))
    glow = np.maximum(band, 0) * grain + bulge
    # Dust in front of it: the dark river down the middle.
    dust = cloudy(h, w, 4, 300, 1.35, 0.6)
    river = np.exp(-((lat - 1.2 * np.sin(np.radians(lon * 3))) / 4.2) ** 2) * smoothstep(-0.9, 0.9, dust + 0.5) * smoothstep(160, 40, np.abs(lon))
    glow *= np.exp(-2.6 * river) * np.exp(-0.7 * np.exp(-(lat / 10) ** 2) * smoothstep(0.7, 2.0, dust))
    warm, cold = np.array([1.0, 0.83, 0.66]), np.array([0.66, 0.78, 1.0])
    colour = cold + (warm - cold) * np.clip(centre * 1.1 + river * 0.5, 0, 1)[..., None]
    picture = glow[..., None] * colour
    # Patches of unresolved stars, and a few pink clouds of gas.
    picture += (rng.random((h, w)) ** 60 * np.clip(glow * 1.6, 0, 1))[..., None] * 0.8
    gas = np.maximum(0, cloudy(h, w, 20, 120, 1.2) - 2.3) * band
    picture += gas[..., None] * np.array([1.0, 0.25, 0.4]) * 0.5
    save(picture * smoothstep(35, 27, np.abs(lat))[..., None] * 0.62, 'milkyway.webp', 72)


def moon():
    n = 256
    y, x = np.meshgrid(np.linspace(1.03, -1.03, n), np.linspace(-1.03, 1.03, n), indexing='ij')
    r = np.hypot(x, y)
    z = np.sqrt(np.maximum(0, 1 - r * r))
    # The dark seas, roughly where they really are: x, y, size, how dark.
    seas = [(-0.32, 0.52, 0.34, 1), (0.22, 0.46, 0.21, 1), (0.36, 0.17, 0.22, 1), (0.62, 0.28, 0.12, 1), (0.6, -0.05, 0.19, 0.8), (0.4, -0.2, 0.12, 0.7),
            (-0.62, 0.12, 0.42, 0.8), (-0.42, -0.36, 0.19, 0.8), (-0.12, -0.33, 0.2, 0.7), (-0.66, -0.4, 0.11, 0.8), (0.05, 0.82, 0.16, 0.5)]
    edge = cloudy(n, n, 3, 60, 1.3)
    dark = np.zeros((n, n))
    for sx, sy, size, much in seas:
        d = np.hypot((x - sx), (y - sy)) / size
        dark = np.maximum(dark, much * smoothstep(1.25, 0.7, d + 0.16 * edge))
    ground = 0.86 - 0.42 * dark + 0.045 * cloudy(n, n, 10, 200, 0.7)
    # Craters: a bright rim, a shaded floor. Young ones with rays all over the place.
    bump = np.zeros((n, n))
    for _ in range(420):
        cx, cy, size = rng.uniform(-1, 1), rng.uniform(-1, 1), 0.009 / rng.uniform(0.14, 1) ** 0.9
        if rng.random() < np.interp(cy, [-1, 1], [0, 0.55]):
            continue
        d = np.hypot(x - cx, y - cy) / size
        bump += np.where(d < 1, d * d - 0.8, 0.2 * np.exp(-(d - 1) * 4)) * size * 0.4
        ground += 0.05 * np.exp(-((d - 1) * 3) ** 2)
    for cx, cy, size, reach in ((-0.14, -0.68, 0.045, 1.1), (-0.34, 0.16, 0.035, 0.42), (-0.6, 0.12, 0.022, 0.28), (0.3, -0.62, 0.02, 0.25)):
        d, a = np.hypot(x - cx, y - cy), np.arctan2(y - cy, x - cx)
        rays = np.maximum(0, np.sin(a * 9 + cx * 50) * 0.5 + np.sin(a * 23 + 1) * 0.5) * np.exp(-d / reach * 3)
        ground += 0.26 * rays * smoothstep(size, size * 2, d) + 0.2 * np.exp(-(d / size / 1.6) ** 2)
    gy, gx = np.gradient(bump, 2.06 / n)
    sun = np.array([0.42, 0.18, 0.89])
    nx, ny = x - gx, y + gy
    lit = np.clip((nx * sun[0] + ny * sun[1] + z * sun[2]) * 2.2 + 0.05, 0, 1) ** 0.6
    lit *= 1 + 0.9 * (-gx * sun[0] + gy * sun[1])
    c = np.clip(ground * lit, 0, 1)[..., None] * np.array([1.0, 0.975, 0.93])
    save(np.concatenate([c, smoothstep(1.0, 0.985, r)[..., None]], -1), 'moon.webp', 88)


def save(picture, name, quality):
    image = Image.fromarray((np.clip(picture, 0, 1) * 255 + 0.5).astype(np.uint8))
    image.save(OUT + name, quality=quality, method=6, exact=True)
    print(name, os.path.getsize(OUT + name) // 1024, 'kB')


milky_way()
moon()
