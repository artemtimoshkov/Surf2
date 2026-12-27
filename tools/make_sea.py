"""
Paints every texture that lives under water, into src/assets/sea.

    python3 tools/make_sea.py            all of them
    python3 tools/make_sea.py fish coral only these

Needs numpy and Pillow. Everything is made from numbers: noise, cells and a little
geometry. Textures called "tiling" carry on seamlessly past their edges, because the
noise is made of whole waves and the cells know about their neighbours over the edge.
"""
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'src' / 'assets' / 'sea'
rng = np.random.default_rng(7)


# --- Small helpers -----------------------------------------------------------

def rgb(text):
    """'#ff8800' as three numbers 0..1."""
    return np.array([int(text[i:i + 2], 16) / 255 for i in (1, 3, 5)])


def smooth(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    """Blend pictures or colours. `t` is a flat picture 0..1."""
    return a + (b - a) * np.asarray(t)[..., None]


def norm(v):
    """Squeeze into 0..1."""
    return (v - v.min()) / (v.max() - v.min())


def noise(h, w, size, spread=0.6, falloff=0.0, seed=None):
    """Tiling noise, about 0 with spread 1. `size`: how many bumps fit across the short side."""
    r = np.random.default_rng(seed) if seed is not None else rng
    fy = np.fft.fftfreq(h)[:, None] * min(h, w)
    fx = np.fft.fftfreq(w)[None, :] * min(h, w)
    f = np.hypot(fx, fy) + 1e-6
    keep = np.exp(-(np.log(f / size) / spread) ** 2) if not falloff else (f >= size) * (f / size) ** -falloff
    keep[0, 0] = 0
    v = np.fft.ifft2(np.fft.fft2(r.normal(size=(h, w))) * keep).real
    return v / v.std()


def blur(v, radius):
    """Tiling blur."""
    h, w = v.shape
    fy, fx = np.fft.fftfreq(h)[:, None], np.fft.fftfreq(w)[None, :]
    return np.fft.ifft2(np.fft.fft2(v) * np.exp(-2 * (np.pi * radius) ** 2 * (fx ** 2 + fy ** 2))).real


def scatter(count, tries=14):
    """Points spread evenly over a tiling unit square."""
    points = [rng.random(2)]
    while len(points) < count:
        candidates = rng.random((tries, 2))
        d = np.abs(candidates[:, None] - np.array(points)[None])
        d = np.minimum(d, 1 - d)
        points.append(candidates[np.argmax(np.hypot(d[..., 0], d[..., 1]).min(1))])
    return np.array(points)


def cells(h, w, points, warp=None, wrap=True):
    """For each pixel: distance to the nearest point, to the second nearest, and which one it is."""
    y, x = np.mgrid[0:h, 0:w]
    x, y = (x + 0.5) / w, (y + 0.5) / h
    if warp is not None:
        x, y = x + warp[0], y + warp[1]
    first, second, who = np.full((h, w), 9.0), np.full((h, w), 9.0), np.zeros((h, w), int)
    for i, (px, py) in enumerate(points):
        dx, dy = np.abs(x - px), np.abs(y - py)
        if wrap:
            dx, dy = dx % 1, dy % 1
            dx, dy = np.minimum(dx, 1 - dx), np.minimum(dy, 1 - dy)
        d = np.hypot(dx, dy)
        nearer = d < first
        second = np.where(nearer, first, np.minimum(second, d))
        who = np.where(nearer, i, who)
        first = np.where(nearer, d, first)
    return first, second, who


def normals(height, strength, wrap=True):
    """A normal map from a height picture. Pixel rows run down, v runs up."""
    if wrap:
        dx = np.roll(height, -1, 1) - np.roll(height, 1, 1)
        dy = np.roll(height, -1, 0) - np.roll(height, 1, 0)
    else:
        dy, dx = np.gradient(height)
        dx, dy = dx * 2, dy * 2
    n = np.dstack([-dx * strength, dy * strength, np.ones_like(height)])
    n /= np.linalg.norm(n, axis=2, keepdims=True)
    return n * 0.5 + 0.5


def save(name, picture, quality=82, size=None):
    picture = np.clip(picture * 255 + 0.5, 0, 255).astype(np.uint8)
    image = Image.fromarray(picture)
    if size:
        image = image.resize(size, Image.LANCZOS)
    path = OUT / f'{name}.webp'
    image.save(path, quality=quality, method=6, alpha_quality=80)
    print(f'{path.name:16} {image.size} {path.stat().st_size // 1024} kB')


# --- The bottom --------------------------------------------------------------

def caustics():
    """
    The web of light on the bottom. Not drawn but worked out: four million rays of sun
    go through a wavy surface, each is bent a little, and we count where they land.
    """
    n, rays = 512, 2048
    h = noise(rays, rays, 4.6, 0.42) + 0.33 * noise(rays, rays, 10, 0.4)
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) / 2
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) / 2
    y, x = np.mgrid[0:rays, 0:rays].astype(float)
    reach = 2500
    px = ((x + dx * reach) / rays * n).astype(int) % n
    py = ((y + dy * reach) / rays * n).astype(int) % n
    light = np.bincount((py * n + px).ravel(), minlength=n * n).reshape(n, n) / (rays / n) ** 2
    light = 0.75 * blur(light, 0.9) + 0.25 * blur(light, 3)
    save('caustics', np.sqrt(np.clip(light / 6, 0, 1)), 84)  # the shader squares it again


def sand():
    """Pale coral sand, washed into ripples by the swell."""
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    # Ripples run along the shore (the picture's y), and fork here and there because their phase wanders.
    wander = noise(n, n, 2.2, 0.5) * 1.5 + noise(n, n, 6, 0.5) * 0.45
    phase = 2 * np.pi * 11 * x + wander
    ripple = 0.5 + 0.5 * np.sin(phase + 0.55 * np.sin(phase))  # steep on one side
    ripple = ripple ** 1.3 * smooth(-1.9, 0.4, noise(n, n, 2.5, 0.5))  # here and there washed flat
    grain = noise(n, n, 150, 0.5)
    lumps = noise(n, n, 22, 0.7)
    height = ripple * 5 + lumps * 0.32 + grain * 0.16
    save('sand_n', normals(blur(height, 0.6), 0.75), 80)

    c = np.ones((n, n, 1)) * rgb('#cbb58d')
    c = mix(c, rgb('#e4d4b0'), ripple * 0.55)
    c = mix(c, rgb('#8d7a58'), smooth(0.35, 0.0, ripple) * 0.38)  # dark bits collect in the troughs
    c *= (1 + 0.05 * grain + 0.035 * lumps + 0.05 * noise(n, n, 3, 0.6))[..., None]
    first, _, who = cells(n, n, scatter(150))  # bits of shell and coral
    kind = rng.random(150)[who]
    size = 0.0022 + 0.005 * rng.random(150)[who] ** 2
    speck = smooth(1.2, 0.7, first / size)
    c = mix(c, rgb('#fff4e2'), speck * (kind < 0.55) * 0.85)
    c = mix(c, rgb('#54483a'), speck * (kind > 0.72) * 0.75)
    save('sand', c, 78)


def rock():
    """Old reef: limestone full of holes, furry with algae, crusted pink in places. Tiling."""
    n = 512
    big = noise(n, n, 3, 0.8)
    rough = noise(n, n, 5, falloff=1.15)
    warp = (noise(n, n, 5) * 0.02, noise(n, n, 5) * 0.02)
    a, b, _ = cells(n, n, scatter(26), warp)
    crack = smooth(0.0, 0.022, b - a)
    pits, _, who = cells(n, n, scatter(260))
    pit = smooth(0.4, 1.0, pits / (0.008 + 0.014 * rng.random(260)[who]))
    height = rough * 0.5 + big * 0.4 + crack * 0.8 + pit * 0.6
    fine = noise(n, n, 70, 0.7)
    c = mix(np.ones((n, n, 1)) * rgb('#877a6b'), rgb('#b5a896'), smooth(-1.4, 1.6, rough))
    c = mix(c, rgb('#77704c'), smooth(-0.4, 2.0, noise(n, n, 4, 0.9) + 0.2 * fine) * 0.75)  # a fur of algae
    c = mix(c, rgb('#a5747f'), smooth(0.3, 2.0, noise(n, n, 3, 0.8) + 0.2 * fine) * 0.7)  # pink crust
    c = mix(c, rgb('#b98f56'), smooth(1.5, 2.1, noise(n, n, 8, 0.8) + 0.3 * fine) * 0.5)  # a bit of sponge
    c *= (0.5 + 0.27 * crack + 0.3 * pit)[..., None] * (1 + 0.06 * fine)[..., None]
    save('rock', c, 74)
    save('rock_n', normals(blur(height * 3, 0.7), 0.8), 72, size=(256, 256))


# --- The corals: five pictures that share one file ------------------------------


def brain():
    """Valleys that wind about: start with noise, then keep sharpening waves of one single size."""
    n = 512
    v = noise(n, n, 24, 0.15)
    for _ in range(14):
        f = np.hypot(np.fft.fftfreq(n)[:, None], np.fft.fftfreq(n)[None, :]) * n
        v = np.fft.ifft2(np.fft.fft2(np.tanh(v * 2.2)) * np.exp(-((f - 24) / 4) ** 2)).real
        v /= v.std()
    ridge = smooth(-0.9, 0.8, v)
    groove = np.exp(-((v - 1.25) / 0.16) ** 2)  # the thin line on top of each ridge
    comb = 0.5 + 0.5 * np.sin(noise(n, n, 45, 0.2) * 3)
    shade = 0.55 + 0.45 * ridge - 0.1 * groove
    c = mix(mix(np.ones((n, n, 1)) * rgb('#b9b4a2'), rgb('#fbf7ee'), ridge), rgb('#ffffff'), comb * ridge * 0.15) * shade[..., None]
    return np.dstack([c, np.ones((n, n))]), ridge * 4 - groove * 0.8 + comb * 0.3


def star():
    """A boulder coral: hundreds of little cups."""
    n = 512
    a, b, who = cells(n, n, scatter(330))
    cup = a / b
    ring = np.exp(-((cup - 0.55) / 0.16) ** 2)
    hole = smooth(0.42, 0.15, cup)
    tint = rng.random(330)[who]
    c = mix(np.ones((n, n, 1)) * rgb('#d2ccc0'), rgb('#faf6ec'), ring) * (0.86 + 0.16 * tint)[..., None]
    c = mix(c, rgb('#77756a'), hole * 0.7)
    c *= (0.72 + 0.28 * smooth(1.0, 0.75, cup))[..., None] * (1 + 0.07 * noise(n, n, 4))[..., None]
    return np.dstack([c, np.ones((n, n))]), ring * 2.2 - hole * 1.5


def branching():
    """The skin of a staghorn or table coral: small tubes pointing outwards."""
    n = 512
    a, b, who = cells(n, n, scatter(520, 6))
    tube = smooth(0.95, 0.35, a / b)
    hole = smooth(0.26, 0.12, a / b)
    c = mix(np.ones((n, n, 1)) * rgb('#b5ada0'), rgb('#fdfaf3'), tube) * (0.85 + 0.2 * rng.random(520)[who])[..., None]
    c = mix(c, rgb('#857c70'), hole * 0.7) * (1 + 0.06 * noise(n, n, 5))[..., None]
    return np.dstack([c, np.ones((n, n))]), tube * 3 - hole


def fan():
    """A sea fan: branches fork and fork again, with a net of thin threads in between."""
    n, big = 512, 2048
    image = Image.new('L', (big, big), 0)
    draw = ImageDraw.Draw(image)
    tips = []

    def grow(x, y, angle, length, width, left):
        steps = 7
        for _ in range(steps):
            nx, ny = x + np.sin(angle) * length / steps, y - np.cos(angle) * length / steps
            draw.line([x, y, nx, ny], fill=255, width=max(3, int(width)))
            draw.ellipse([nx - width / 2, ny - width / 2, nx + width / 2, ny + width / 2], fill=255)
            x, y, width = nx, ny, width * 0.985
            angle += rng.normal(0, 0.05) - 0.012 * np.sin(angle)
            tips.append((x, y))
        if left:
            spread = rng.uniform(0.17, 0.33)
            for side in (-1, 1):
                grow(x, y, angle + side * spread * rng.uniform(0.6, 1.35), length * rng.uniform(0.76, 0.97), max(6, width * 0.74), left - 1)

    draw.line([big / 2, big, big / 2, big * 0.9], fill=255, width=52)
    for start, length in ((-1.0, 250), (-0.62, 360), (-0.24, 430), (0.12, 440), (0.45, 400), (0.95, 270)):
        grow(big / 2 + start * 20, big * 0.95, start, length, 36, 5)
    points = np.array(tips)
    for i in range(0, len(points)):  # the net
        d = np.hypot(*(points - points[i]).T)
        for j in np.argsort(d)[2:18]:
            if 25 < d[j] < 85 and rng.random() < 0.5:
                draw.line([*points[i], *points[j]], fill=255, width=9)
    alpha = np.asarray(image.resize((n, n), Image.LANCZOS)) / 255
    thick = np.asarray(image.filter(ImageFilter.GaussianBlur(9)).resize((n, n), Image.LANCZOS)) / 255
    c = mix(np.ones((n, n, 1)) * rgb('#c9b3a8'), rgb('#ffffff'), thick) * (0.9 + 0.08 * noise(n, n, 40))[..., None]
    return np.dstack([c, np.clip(alpha * 1.6, 0, 1)]), thick * 3


def weed():
    """One long leaf of seaweed, wavy at the edges, root at the bottom of the picture."""
    n = 512
    y, x = np.mgrid[0:n, 0:n] / n
    up = 1 - y
    mid = 0.5 + 0.03 * np.sin(up * 9)
    width = 0.36 * np.sin(np.pi * np.clip(0.06 + up * 0.93, 0, 1)) ** 0.55
    ruffle = 0.025 * np.sin(up * 47 + 2 * np.sin(up * 13)) + 0.008 * np.sin(up * 131)
    off = np.abs(x - mid)
    alpha = smooth(0.012, -0.012, off - width - ruffle * np.where(x > mid, 1, -1))
    rib = np.exp(-(off / 0.018) ** 2)
    vein = np.exp(-(np.sin((up - off * 0.75) * 62) / 0.35) ** 2) * smooth(0.02, 0.1, off)
    patch = noise(n, n, 7, 0.8)
    c = mix(np.ones((n, n, 1)) * rgb('#bdb990'), rgb('#efe8c2'), np.clip(rib + vein * 0.35, 0, 1))
    c = mix(c, rgb('#8a8f66'), smooth(0.2, 1.6, patch) * 0.5) * (0.8 + 0.25 * up)[..., None]
    return np.dstack([c, alpha]), rib * 2 + vein * 0.8


def coral():
    """
    1024 x 1024, see CELLS in coralShapes.ts:
        brain | star
        fan   | branching | weed      (the last two are half as wide)
    """
    sheets = [paint() for paint in (brain, star, fan, branching, weed)]

    def lay(pictures):
        brain_, star_, fan_, branching_, weed_ = pictures
        return np.vstack([np.hstack([brain_, star_]), np.hstack([fan_, branching_[:, :256], weed_[:, ::2]])])

    save('coral', lay([c for c, _ in sheets]), 76)
    save('coral_n', lay([normals(blur(h, 0.7), 0.8) for _, h in sheets]), 72, size=(512, 512))


# --- The animals ---------------------------------------------------------------

def scales(h, w, count, warp=0.0):
    """Dark scales with pale skin showing in between. Returns the colour and the height."""
    a, b, who = cells(h, w, scatter(count, 30), (noise(h, w, 5) * warp, noise(h, w, 5) * warp))
    inside = smooth(0.0, 0.3, (b - a) / (b + a) * 1.6)
    tone = rng.random(count)[who]
    c = mix(np.ones((h, w, 1)) * rgb('#3d3a22'), rgb('#6b6236'), tone * 0.8)
    c = mix(c, rgb('#8a7a45'), smooth(0.6, 0.1, a / b) * 0.35)
    c = mix(np.ones((h, w, 1)) * rgb('#d8c99a'), c, inside)
    return c * (1 + 0.06 * noise(h, w, 40))[..., None], inside * 2.5


def turtle():
    """
    1024 x 512. Left: the shell from above, head at the top. Right, from the top:
    flipper skin and the side of the head, then the pale plate below and soft skin.
    """
    n = 512
    y, x = np.mgrid[0:n, 0:n]
    x, y = (x + 0.5) / n * 2 - 1, 1 - (y + 0.5) / n * 2  # -1..1, nose at y = 1
    seeds = [(0, v) for v in (0.77, 0.42, 0.02, -0.38, -0.74)]
    for side in (-1, 1):
        seeds += [(side * u, v) for u, v in ((0.47, 0.62), (0.58, 0.21), (0.55, -0.2), (0.4, -0.58))]
    seeds = np.array(seeds)
    d = np.sort(np.stack([np.hypot((x - u) * 1.12, y - v) for u, v in seeds]), 0)
    who = np.argmin(np.stack([np.hypot((x - u) * 1.12, y - v) for u, v in seeds]), 0)
    gap = d[1] - d[0]
    # A ring of small plates runs round the edge.
    r, around = np.hypot(x, y), np.arctan2(x, y)
    rim = 0.86
    ring = np.abs(((around / (2 * np.pi) * 25 + 0.5) % 1) - 0.5)
    edge = r > rim
    gap = np.where(edge, np.minimum((0.5 - ring) * 0.24, (r - rim) * 1.2), np.minimum(gap, (rim - r) * 1.2))
    plate = np.where(edge, 40 + ((around / (2 * np.pi) * 25 + 0.5).astype(int) % 25), who)
    seam = smooth(0.0, 0.035, gap)
    # Rays of gold and dark brown fan out from the back corner of each plate.
    cx = np.where(edge, np.sin(around) * 0.8, seeds[who][..., 0])
    cy = np.where(edge, np.cos(around) * 0.8, seeds[who][..., 1] - 0.13)
    angle = np.arctan2(x - cx, y - cy)
    far = np.hypot(x - cx, y - cy)
    ray = sum(np.sin(angle * k + rng.random(80)[plate] * 6.3 + 2 * far) / 2 for k in (9, 14, 21, 31)) * 0.9 + 0.3 * noise(n, n, 30, 0.6)
    tone = rng.random(80)[plate]
    c = mix(np.ones((n, n, 1)) * rgb('#5e4a22'), rgb('#7d6a30'), tone)
    c = mix(c, rgb('#b08d42'), smooth(0.0, 1.5, ray) * 0.8 * smooth(0.0, 0.12, far))
    c = mix(c, rgb('#2c2412'), smooth(0.1, 1.7, -ray) * 0.7 * smooth(0.0, 0.12, far))
    c = mix(c, rgb('#5a6b3a'), smooth(0.5, 1.7, noise(n, n, 4, 0.7)) * 0.4)  # a little algae
    c = mix(np.ones((n, n, 1)) * rgb('#1f1a0e'), c, 0.25 + 0.75 * seam)
    c = mix(c, rgb('#c9b478'), np.exp(-((gap - 0.03) / 0.012) ** 2) * 0.35)  # light edge
    shell, shell_h = c, seam * 3 + smooth(0, 0.25, gap) * 3 + 0.25 * noise(n, n, 50)

    q = n // 2
    flipper, flipper_h = scales(q, q, 60, 0.01)
    # The head from the side: snout on the right. Big plates on top, small ones on the cheek.
    y, x = np.mgrid[0:q, 0:q] / q
    y = 1 - y
    head, head_h = scales(q, q, 34, 0.01)
    beak = smooth(0.02, -0.02, 0.78 + 0.25 * (y - 0.5) - x)
    head = mix(head, rgb('#cdbf92'), beak * 0.85)
    head = mix(head, rgb('#e0d3a5'), smooth(0.36, 0.2, y) * 0.9)  # throat
    mouth = np.exp(-((y - (0.37 + 0.10 * (x - 0.55))) / 0.012) ** 2) * (x > 0.52)
    head = mix(head, rgb('#2a2416'), mouth * 0.85)
    eye = np.hypot(x - 0.66, (y - 0.56) * 1.05)
    head = mix(head, rgb('#d8c99a'), smooth(0.092, 0.078, eye))
    head = mix(head, rgb('#0b0a08'), smooth(0.066, 0.056, eye))
    head = mix(head, rgb('#ffffff'), smooth(0.016, 0.009, np.hypot(x - 0.68, y - 0.585)) * 0.8)
    head_h = head_h * smooth(0.065, 0.11, eye) + 5 * smooth(0.07, 0.03, eye) - mouth * 2

    y, x = np.mgrid[0:q, 0:q] / q
    belly = np.ones((q, q, 1)) * rgb('#e3cf94')
    line = np.minimum(np.abs(x - 0.5), np.abs(((y * 6) % 1) - 0.5) / 6)
    belly = mix(belly, rgb('#a58c50'), smooth(0.012, 0.0, line) * 0.7) * (1 + 0.05 * noise(q, q, 6))[..., None]
    soft, soft_h = scales(q, q, 190, 0.01)
    soft = mix(soft, rgb('#b8a878'), np.full((q, q), 0.45))

    colour = np.hstack([shell, np.vstack([np.hstack([flipper, head]), np.hstack([belly, soft])])])
    height = np.hstack([shell_h, np.vstack([np.hstack([flipper_h, head_h]), np.hstack([-smooth(0.012, 0, line), soft_h * 0.6])])])
    save('turtle', colour, 80)
    save('turtle_n', normals(blur(height, 0.8), 0.6, wrap=False), 76)


def dolphin():
    """1024 x 256. Across: from the flukes to the tip of the beak. Down: from the back to the belly, both sides alike."""
    h, w = 256, 1024
    v, u = np.mgrid[0:h, 0:w]
    u, v = (u + 0.5) / w, (v + 0.5) / h
    wander = noise(h, w, 1.6, 0.5)
    c = np.ones((h, w, 1)) * rgb('#75838d')
    cape = 0.33 + 0.1 * np.sin(u * 7.0 - 1.2) - 0.1 * smooth(0.3, 0.0, u) + wander * 0.012
    c = mix(rgb('#38434d'), c, smooth(-0.1, 0.1, v - cape))  # dark back
    c = mix(c, rgb('#a9b2b6'), smooth(0.48, 0.66, v) * 0.75)  # lighter flank
    belly = 0.74 - 0.05 * np.sin(u * 5) + wander * 0.012
    c = mix(c, rgb('#ece4dd'), smooth(-0.07, 0.06, v - belly) * smooth(0.1, 0.32, u))  # pale belly, slightly pink
    c = mix(c, rgb('#5d6972'), smooth(0.2, 0.05, u) * 0.6)  # tail stock
    # Face. The eye sits just above and behind the corner of the mouth.
    ex, ey = 0.835, 0.545
    eye = np.hypot((u - ex) * 4.1, (v - ey) * 1.0)
    c = mix(c, rgb('#414c55'), np.exp(-((v - ey + (u - ex) * 0.2) / 0.03) ** 2) * smooth(ex, ex + 0.03, u) * smooth(0.95, 0.9, u) * 0.6)
    c = mix(c, rgb('#38434c'), smooth(0.075, 0.03, eye) * 0.85)
    c = mix(c, rgb('#0a0c0e'), smooth(0.036, 0.028, eye))
    c = mix(c, rgb('#ffffff'), smooth(0.008, 0.004, np.hypot((u - ex - 0.003) * 4.1, v - ey + 0.012)) * 0.6)
    line = 0.545 + 0.075 * smooth(0.86, 0.9, u) - 0.02 * smooth(0.9, 1.0, u)
    mouth = np.exp(-((v - line - 0.03) / 0.009) ** 2) * smooth(0.858, 0.866, u)
    c = mix(c, rgb('#1d242a'), mouth * 0.9)
    c = mix(c, rgb('#b9bdbc'), smooth(0.02, 0.08, v - line - 0.03) * smooth(0.87, 0.9, u) * 0.5)  # lower jaw
    c = mix(c, rgb('#20272d'), smooth(0.02, 0.012, np.hypot((u - 0.80) * 4, v)) * 0.8)  # blowhole
    # A life's worth of thin scratches, and a slight unevenness.
    marks = Image.new('L', (w, h), 0)
    draw = ImageDraw.Draw(marks)
    for _ in range(34):
        x0, y0, a, l = rng.uniform(150, 850), rng.uniform(0, 200), rng.normal(0, 0.35), rng.uniform(15, 70)
        draw.line([x0, y0, x0 + np.cos(a) * l, y0 + np.sin(a) * l * 0.6], fill=int(rng.uniform(60, 200)), width=1)
    c = mix(c, rgb('#c5cdd0'), np.asarray(marks) / 255 * 0.35)
    c *= (1 + 0.018 * noise(h, w, 4) + 0.008 * noise(h, w, 30))[..., None]
    save('dolphin', c, 84)


FISH_W, FISH_H = 512, 384


def fish_scales(x, y, size):
    """Rows of overlapping scales, as a pattern of light 0..1."""
    row = np.floor(y / size)
    sx = (x / size + (row % 2) * 0.5) % 1 - 0.5
    sy = (y / size) % 1
    return smooth(0.62, 0.35, np.hypot(sx + 0.2, sy - 0.5))


def fish():
    """
    Five kinds, one under the other, seen from the side with the nose on the right.
    A picture is 1 fish long (x -0.5..0.5) and 0.75 high. Where it is see-through it shines like silver.
    """
    py, px = np.mgrid[0:FISH_H, 0:FISH_W]
    x, y = (px + 0.5) / FISH_W - 0.5, 0.375 - (py + 0.5) / FISH_H * 0.75
    full = np.ones((FISH_H, FISH_W, 1))

    def finish(c, eye_at, eye_size, silver, gill, iris='#e9d9a0'):
        wobble = noise(FISH_H, FISH_W, 4)
        c = c * (1 + 0.025 * wobble)[..., None]
        ex, ey = eye_at
        # Gill cover, side fin, rays in the fins, mouth.
        c = c * (1 - 0.28 * np.exp(-((np.hypot((x - gill - 0.08) * 1.0, y - ey * 0.4) - 0.085) / 0.006) ** 2) * (x < gill + 0.05) * (np.abs(y) < 0.12))[..., None]
        eye = np.hypot(x - ex, y - ey)
        c = mix(c, rgb(iris), smooth(eye_size * 1.05, eye_size * 0.95, eye))
        c = mix(c, rgb('#08080a'), smooth(eye_size * 0.68, eye_size * 0.58, eye))
        c = mix(c, rgb('#ffffff'), smooth(eye_size * 0.24, eye_size * 0.14, np.hypot(x - ex - eye_size * 0.25, y - ey - eye_size * 0.3)))
        return np.dstack([np.clip(c, 0, 1), 1 - 0.7 * np.clip(silver, 0, 1)])

    rays = 0.5 + 0.5 * np.sin(np.arctan2(y, x + 0.12) * 90)
    kinds = []

    # 1. Yellow, tall as a plate, with the white thorn by its tail that all its family carry.
    c = full * rgb('#f5c211')
    c = mix(c, rgb('#ffe25a'), smooth(-0.05, 0.12, y) * 0.5)
    c = mix(c, rgb('#d99406'), smooth(-0.05, -0.25, y) * 0.6 + (np.abs(y) > 0.2) * rays * 0.25)
    c *= (0.93 + 0.09 * fish_scales(x, y, 0.016))[..., None]
    c = mix(c, rgb('#fffbe8'), smooth(0.008, 0.004, np.hypot((x + 0.28) * 0.3, y)))
    kinds.append(finish(c, (0.345, 0.055), 0.026, np.full(x.shape, 0.06), 0.24, '#e8b71a'))

    # 2. Cream with slanting black bands and an orange back half.
    c = mix(full * rgb('#f3ead0'), rgb('#f08a1d'), smooth(0.02, -0.2, x + 0.25 * y))
    slant = x - 0.22 * y
    for at, wide in ((0.335, 0.026), (0.165, 0.03), (0.02, 0.026), (-0.125, 0.02)):
        c = mix(c, rgb('#17120f'), smooth(wide + 0.006, wide - 0.006, np.abs(slant - at)))
    c = mix(c, rgb('#17120f'), smooth(0.012, 0.004, np.abs(x + 0.36)) * 0.9)
    c = mix(c, rgb('#fff3d6'), smooth(-0.41, -0.43, x))
    c *= (0.92 + 0.1 * fish_scales(x, y, 0.02))[..., None] * (1 - 0.14 * rays * (np.abs(y) > 0.19))[..., None]
    kinds.append(finish(c, (0.335, 0.045), 0.026, np.full(x.shape, 0.12), 0.23, '#4a3a1c'))

    # 3. Deep blue, a dark sweep along the back and a lemon yellow tail.
    c = mix(full * rgb('#1556c8'), rgb('#2f86ee'), smooth(0.1, -0.12, y) * 0.7)
    sweep = np.exp(-((y - 0.085 - 0.03 * np.sin(x * 9)) / 0.032) ** 2) * smooth(0.3, 0.22, x) * smooth(-0.34, -0.26, x)
    loop = np.exp(-((np.hypot((x - 0.06) * 0.8, y - 0.03) - 0.085) / 0.018) ** 2) * (y < 0.06)
    c = mix(c, rgb('#071434'), np.clip(sweep + loop * 0.8, 0, 1) * 0.93)
    c = mix(c, rgb('#071434'), smooth(0.19, 0.215, np.abs(y)) * 0.7 * (np.abs(x) < 0.3))
    c = mix(c, rgb('#ffd21c'), smooth(0.02, -0.02, x + 0.335 + np.abs(y) * 0.45))
    c *= (0.94 + 0.08 * fish_scales(x, y, 0.014))[..., None]
    kinds.append(finish(c, (0.345, 0.05), 0.022, np.full(x.shape, 0.12), 0.25, '#e8c03a'))

    # 4. A big parrotfish: turquoise and pink, every scale outlined, and a beak.
    lines = 1 - fish_scales(x, y, 0.036)
    c = mix(full * rgb('#1f8a86'), rgb('#35a58c'), smooth(0.1, -0.1, y))
    c = mix(c, rgb('#b9566f'), lines * 0.6 * smooth(0.3, 0.2, x))
    c = mix(c, rgb('#d07a80'), smooth(-0.06, -0.15, y) * 0.55)
    head = smooth(0.2, 0.26, x)
    c = mix(c, rgb('#2f8f8a'), head)
    for a, b in ((0.02, 0.3), (-0.03, -0.1), (0.085, 0.5)):
        c = mix(c, rgb('#cf6474'), np.exp(-((y - a - (x - 0.34) * b) / 0.008) ** 2) * head * 0.85)
    c = mix(c, rgb('#d8efe0'), smooth(0.462, 0.47, x))  # beak
    c = mix(c, rgb('#c24f6b'), (np.abs(y) > 0.165) * (x < 0.22) * (0.35 + 0.3 * rays))
    c = mix(c, rgb('#1f78a8'), smooth(0.198, 0.212, np.abs(y)) * (x < 0.22) * 0.8)
    c = mix(c, rgb('#1f78a8'), smooth(-0.36, -0.44, x) * (0.5 + 0.4 * rays))
    kinds.append(finish(c, (0.33, 0.06), 0.019, np.full(x.shape, 0.15), 0.22, '#e6a13a'))

    # 5. Silver, slim and quick: dark blue-green back, one yellow line, mirror sides.
    c = mix(full * rgb('#c3d0d6'), rgb('#f2f6f7'), smooth(0.0, -0.07, y))
    c = mix(c, rgb('#2c5a6a'), smooth(0.035, 0.07, y))
    c = mix(c, rgb('#d8b93a'), np.exp(-((y - 0.028 - 0.01 * x) / 0.007) ** 2) * 0.75)
    c = mix(c, rgb('#7f97a0'), smooth(-0.3, -0.36, x) * 0.7)
    c *= (0.93 + 0.1 * fish_scales(x, y, 0.014))[..., None]
    kinds.append(finish(c, (0.375, 0.012), 0.021, 0.85 * smooth(0.06, 0.03, y) * smooth(-0.36, -0.3, x) + 0.1, 0.3, '#dfe6e6'))
    save('fish', np.vstack(kinds), 82)


PAINTINGS = [caustics, sand, rock, coral, turtle, dolphin, fish]

if __name__ == '__main__':
    OUT.mkdir(parents=True, exist_ok=True)
    wanted = sys.argv[1:]
    for paint in PAINTINGS:
        if not wanted or paint.__name__ in wanted:
            rng = np.random.default_rng(7)  # the same picture whichever others are painted
            paint()
