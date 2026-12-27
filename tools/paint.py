"""
A tiny paint box for the texture scripts: noise that tiles, bumps to normal maps,
and a brush that paints one leaf (or blade, or straw) at a time.

Pictures are numpy arrays of light amounts between 0 and 1, row 0 at the top.
"""
import numpy as np
from PIL import Image

rng = np.random.default_rng(7)


def noise(h, w, scale, seed, rough=2.0, stretch=(1.0, 1.0)):
    """Clouds that repeat without a seam, mean 0 and spread 1. `scale` = size of the biggest lumps in pixels."""
    r = np.random.default_rng(seed)
    fy = np.fft.fftfreq(h)[:, None] * scale * stretch[0]
    fx = np.fft.rfftfreq(w)[None, :] * scale * stretch[1]
    f = np.sqrt(fx * fx + fy * fy)
    amp = np.where(f < 0.7, 0, (f + 1e-9) ** (-rough))
    spec = amp * np.exp(2j * np.pi * r.random(amp.shape))
    n = np.fft.irfft2(spec, s=(h, w))
    n -= n.mean()
    return n / (n.std() + 1e-9)


def blur(img, r):
    """Soft blur that wraps round the edges."""
    h, w = img.shape[:2]
    fy = np.fft.fftfreq(h)[:, None]
    fx = np.fft.rfftfreq(w)[None, :]
    k = np.exp(-2 * (np.pi * r) ** 2 * (fx * fx + fy * fy))
    if img.ndim == 3:
        return np.stack([blur(img[..., c], r) for c in range(img.shape[2])], -1)
    return np.fft.irfft2(np.fft.rfft2(img) * k, s=(h, w))


def smooth(a, b, x):
    t = np.clip((x - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def mix(a, b, t):
    return a + (b - a) * t


def hexa(c):
    c = c.lstrip('#')
    return np.array([int(c[i:i + 2], 16) / 255 for i in (0, 2, 4)])


def slopes(height, wrap=True):
    """Height in pixels -> normal, x right and y UP (the way three.js wants it)."""
    if wrap:
        dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) / 2
        dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) / 2
    else:
        dy, dx = np.gradient(height)
    n = np.stack([-dx, dy, np.ones_like(dx)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def pack(normal, blue):
    """Our maps keep the normal in red and green, and one more measurement in blue."""
    return np.dstack([normal[..., 0] * 0.5 + 0.5, normal[..., 1] * 0.5 + 0.5, blue])


def save(path, img, quality=82):
    a = (np.clip(img, 0, 1) * 255 + 0.5).astype(np.uint8)
    im = Image.fromarray(a)
    if path.endswith('.jpg'):
        im.save(path, quality=quality, subsampling=0, optimize=True)
    else:
        im.save(path, quality=quality, method=6, alpha_quality=80, exact=False)


def resize(img, w, h):
    """Shrink a picture of any number of channels."""
    chans = [np.asarray(Image.fromarray(img[..., c].astype(np.float32)).resize((w, h), Image.LANCZOS)) for c in range(img.shape[2])]
    return np.dstack(chans)


class Sheet:
    """Something to paint on: colour, alpha, normal and roughness together."""

    def __init__(self, w, h, wrap=False):
        self.w, self.h, self.wrap = w, h, wrap
        self.rgb = np.zeros((h, w, 3))
        self.a = np.zeros((h, w))
        self.n = np.zeros((h, w, 3))
        self.n[..., 2] = 1
        self.rough = np.full((h, w), 0.8)

    def leaf(self, spine, width, colour, veins=0.0, vein_count=9, fold=0.5, curl=0.35, rough=0.55,
             shade=0.35, shade_size=9.0, tip=None, edge=None, mid=None, rib=0.06, streaks=0.0, seed=None, ragged=0.0):
        """
        One leaf along the points of `spine` (pixels, y down). `width(s)` = half width in pixels
        at s = 0..1 along it. Darkens whatever lies under it a little (`shade`), which is
        what makes a pile of leaves look deep.
          fold   how far the two halves stand up from the rib
          curl   how much it bends over, from base to tip
          edge   (s, t) -> 0..1, cuts holes and slits
        """
        spine = np.asarray(spine, float)
        big = max(width(s) for s in np.linspace(0, 1, 12))
        pad = big + shade_size * 2 + 2
        x0, y0 = np.floor(spine.min(0) - pad).astype(int)
        x1, y1 = np.ceil(spine.max(0) + pad).astype(int)
        if not self.wrap:
            x0, x1 = max(0, x0), min(self.w, x1)
        y0, y1 = max(0, y0), min(self.h, y1)
        if x1 <= x0 or y1 <= y0:
            return
        yy, xx = np.mgrid[y0:y1, x0:x1].astype(float)
        # Nearest place on the spine, for every pixel.
        seg = np.diff(spine, axis=0)
        length = np.hypot(seg[:, 0], seg[:, 1])
        total = length.sum()
        start = np.concatenate([[0], np.cumsum(length)[:-1]])
        best = np.full(xx.shape, 1e9)
        s = np.zeros(xx.shape)
        side = np.zeros(xx.shape)
        dirx = np.zeros(xx.shape)
        diry = np.zeros(xx.shape)
        for i in range(len(seg)):
            if length[i] < 1e-6:
                continue
            d = seg[i] / length[i]
            px, py = xx - spine[i, 0], yy - spine[i, 1]
            along = np.clip(px * d[0] + py * d[1], 0, length[i])
            qx, qy = px - d[0] * along, py - d[1] * along
            dist = np.hypot(qx, qy)
            near = dist < best
            best = np.where(near, dist, best)
            s = np.where(near, (start[i] + along) / total, s)
            side = np.where(near, np.sign(d[0] * qy - d[1] * qx), side)
            dirx = np.where(near, d[0], dirx)
            diry = np.where(near, d[1], diry)
        half = np.interp(s, np.linspace(0, 1, 40), [width(v) for v in np.linspace(0, 1, 40)])
        if ragged and seed is not None:
            half = half * (1 + ragged * np.interp(s * 60 + side * 100, np.arange(-101, 162), np.random.default_rng(seed).normal(0, 1, 263)))
        t = best / np.maximum(half, 0.3)
        cover = np.clip(half - best + 0.5, 0, 1)
        if edge is not None:
            cover = cover * edge(s, np.clip(t, 0, 1), side)
        ys, xs = slice(y0, y1), np.arange(x0, x1) % self.w
        ix = np.ix_(np.arange(y0, y1), xs)

        # 1. Shade on what is below.
        dark = 1 - shade * np.exp(-np.maximum(0, best - half) / shade_size)
        self.rgb[ix] *= dark[..., None]

        # 2. The leaf itself.
        c = np.asarray(colour, float)
        tone = np.ones(xx.shape)
        ribs = np.exp(-(best / max(0.7, big * rib)) ** 2)
        wave = 0
        if veins:
            phase = (s * vein_count - t * 0.9) * 2 * np.pi
            wave = np.sin(phase)
            tone += veins * (0.10 * wave * smooth(1, 0.5, t) - 0.10 * (np.abs(wave) < 0.18) * (t > 0.05))
        if streaks:
            r = np.random.default_rng(seed or 1)
            lines = np.interp(t * side * 24 + 40, np.arange(80), r.normal(0, 1, 80))
            tone += streaks * lines
        tone += 0.16 * side * fold  # one half catches more light than the other
        tone *= mix(0.72, 1.06, smooth(0, 0.35, s))  # dark down in the heart of the plant
        col = c[None, None, :] * tone[..., None]
        if tip is not None:
            col = mix(col, np.asarray(tip)[None, None, :], (smooth(0.72, 1.0, s) * 0.8)[..., None])
        col = mix(col, np.asarray(mid if mid is not None else c * 1.35 + 0.03)[None, None, :], (ribs * 0.55 * smooth(1.0, 0.6, s))[..., None])
        # Across the leaf (to its left), then along it.
        across = side * (fold * (0.35 + 0.65 * (1 - t))) + (0.25 * veins * np.cos((s * vein_count - t * 0.9) * 2 * np.pi) if veins else 0)
        along = (s - 0.45) * 2 * curl
        lx, ly = -diry, dirx  # to the side where `side` is +1
        nx = -lx * across + dirx * along
        ny = -ly * across + diry * along
        nz = np.ones(xx.shape)
        ln = np.sqrt(nx * nx + ny * ny + 1)
        nrm = np.dstack([nx / ln, -ny / ln, nz / ln])
        k = cover[..., None]
        self.rgb[ix] = mix(self.rgb[ix], np.clip(col, 0, 1), k)
        self.n[ix] = mix(self.n[ix], nrm, k)
        self.rough[ix] = mix(self.rough[ix], rough, cover)
        self.a[ix] = np.maximum(self.a[ix], cover)

    def bleed(self, rounds=5):
        """Spread colours into the see-through parts, so that edges do not get a dark rim far away."""
        w = np.maximum(self.a, 1e-4)[..., None]
        for img in ('rgb', 'n'):
            src = getattr(self, img)
            acc, wt = src * w, w.copy()
            out = src.copy()
            filled = self.a > 0.6
            for i in range(rounds):
                r = 2.0 * 2 ** i
                b, bw = blur(acc, r), np.maximum(blur(wt[..., 0], r), 1e-6)[..., None]
                fresh = (~filled) & (bw[..., 0] > 0.004)
                out[fresh] = np.clip((b / bw)[fresh], -1, 1)
                filled |= fresh
            out[~filled] = (acc.sum((0, 1)) / wt.sum())
            setattr(self, img, out)
        self.n[..., 2] = np.maximum(self.n[..., 2], 0.05)
        self.n /= np.linalg.norm(self.n, axis=-1, keepdims=True)
        return self

    def rgba(self):
        return np.dstack([self.rgb, self.a])


def curve(p0, p1, p2, n=10):
    """A bend from p0 to p2, pulled towards p1."""
    t = np.linspace(0, 1, n)[:, None]
    p0, p1, p2 = (np.asarray(p, float) for p in (p0, p1, p2))
    return (1 - t) ** 2 * p0 + 2 * t * (1 - t) * p1 + t * t * p2


# --- Hand lettering: every letter is a few strokes in a box 0..1 wide and 0..1 high (y down).
def _arc(cx, cy, rx, ry, a0, a1, n=14):
    a = np.radians(np.linspace(a0, a1, n))
    return [(cx + rx * np.cos(v), cy + ry * np.sin(v)) for v in a]


LETTERS = {
    'A': [[(0.02, 1), (0.42, 0)], [(0.42, 0), (0.88, 1)], [(0.14, 0.66), (0.76, 0.62)]],
    'B': [[(0.1, 0), (0.1, 1)], [(0.1, 0.02)] + _arc(0.4, 0.25, 0.34, 0.23, -90, 90) + [(0.12, 0.49)], [(0.12, 0.49)] + _arc(0.45, 0.74, 0.38, 0.25, -90, 90) + [(0.1, 0.99)]],
    'C': [_arc(0.5, 0.5, 0.44, 0.5, -48, -312)],
    'D': [[(0.1, 0), (0.1, 1)], [(0.1, 0.02)] + _arc(0.32, 0.5, 0.52, 0.48, -90, 90) + [(0.1, 0.98)]],
    'E': [[(0.12, 0), (0.1, 1)], [(0.12, 0.03), (0.78, 0)], [(0.12, 0.5), (0.66, 0.47)], [(0.1, 0.98), (0.8, 0.96)]],
    'F': [[(0.12, 0), (0.1, 1)], [(0.12, 0.03), (0.78, 0)], [(0.12, 0.5), (0.66, 0.47)]],
    'G': [_arc(0.5, 0.5, 0.44, 0.5, -48, -350), [(0.54, 0.56), (0.93, 0.55)], [(0.92, 0.55), (0.9, 0.95)]],
    'H': [[(0.1, 0), (0.1, 1)], [(0.82, 0), (0.82, 1)], [(0.1, 0.52), (0.82, 0.47)]],
    'I': [[(0.3, 0), (0.28, 1)]],
    'J': [[(0.6, 0), (0.6, 0.7)] + _arc(0.34, 0.72, 0.27, 0.27, 0, 160)],
    'K': [[(0.1, 0), (0.1, 1)], [(0.78, 0), (0.12, 0.58)], [(0.34, 0.42), (0.84, 1)]],
    'L': [[(0.12, 0), (0.1, 0.97)], [(0.1, 0.97), (0.76, 0.95)]],
    'M': [[(0.06, 1), (0.14, 0)], [(0.14, 0), (0.5, 0.68)], [(0.5, 0.68), (0.86, 0)], [(0.86, 0), (0.96, 1)]],
    'N': [[(0.1, 1), (0.1, 0)], [(0.1, 0), (0.8, 1)], [(0.8, 1), (0.82, 0)]],
    'O': [_arc(0.48, 0.5, 0.44, 0.5, -100, 265, 24)],
    'P': [[(0.1, 0), (0.1, 1)], [(0.1, 0.02)] + _arc(0.42, 0.28, 0.36, 0.26, -90, 90) + [(0.12, 0.55)]],
    'R': [[(0.1, 0), (0.1, 1)], [(0.1, 0.02)] + _arc(0.42, 0.26, 0.36, 0.24, -90, 90) + [(0.12, 0.51)], [(0.4, 0.52), (0.82, 1)]],
    'S': [_arc(0.46, 0.27, 0.34, 0.26, -30, -250) + _arc(0.44, 0.74, 0.37, 0.26, -70, 150)],
    'T': [[(0.02, 0.03), (0.84, 0)], [(0.44, 0), (0.42, 1)]],
    'U': [[(0.1, 0), (0.1, 0.6)] + _arc(0.46, 0.62, 0.36, 0.37, 180, 0) + [(0.82, 0)]],
    'V': [[(0.04, 0), (0.44, 1)], [(0.44, 1), (0.86, 0)]],
    'W': [[(0.02, 0), (0.25, 1)], [(0.25, 1), (0.5, 0.3)], [(0.5, 0.3), (0.74, 1)], [(0.74, 1), (0.98, 0)]],
    'Y': [[(0.04, 0), (0.44, 0.5)], [(0.86, 0), (0.44, 0.5)], [(0.44, 0.5), (0.42, 1)]],
    '1': [[(0.2, 0.2), (0.46, 0)], [(0.46, 0), (0.44, 1)]],
    '2': [_arc(0.42, 0.28, 0.34, 0.27, -170, 30) + [(0.06, 0.98)], [(0.06, 0.98), (0.82, 0.95)]],
    '3': [_arc(0.4, 0.26, 0.32, 0.24, -160, 90), _arc(0.4, 0.74, 0.36, 0.26, -90, 160)],
    '4': [[(0.6, 1), (0.6, 0)], [(0.6, 0), (0.04, 0.68)], [(0.04, 0.68), (0.86, 0.66)]],
    '5': [[(0.76, 0), (0.18, 0.02)], [(0.18, 0.02), (0.14, 0.45)] + _arc(0.4, 0.68, 0.36, 0.31, -120, 150)],
}
WIDE = {'I': 0.55, 'M': 1.08, 'W': 1.1, '1': 0.7, ' ': 0.5, 'J': 0.8, 'E': 0.86, 'L': 0.8, 'F': 0.84}


def lettering(h, w, text, x, y, size, thick, seed=1, wobble=0.02, squash=0.86, gap=0.2):
    """Paint text with a brush. Returns how much paint is where (0..1), centred on x, with the middle of the letters at y."""
    r = np.random.default_rng(seed)
    out = np.zeros((h, w))
    steps = [WIDE.get(c, 1.0) * size * squash + size * gap for c in text]
    at = x - (sum(steps) - size * gap) / 2
    yy, xx = np.mgrid[0:h, 0:w].astype(float)
    for c, step in zip(text, steps):
        tilt = r.normal(0, wobble)
        drop = r.normal(0, wobble * size)
        for stroke in LETTERS.get(c, []):
            pts = np.array(stroke, float)
            px = at + pts[:, 0] * size * squash + (0.5 - pts[:, 1]) * tilt * size
            py = y - size / 2 + pts[:, 1] * size + drop
            fine = np.linspace(0, len(px) - 1, max(3, int(size / 5)))
            px, py = np.interp(fine, np.arange(len(px)), px), np.interp(fine, np.arange(len(py)), py)
            press = thick * (1 + 0.12 * np.sin(np.linspace(0, np.pi, len(px)))) * r.uniform(0.93, 1.07)
            bx0, bx1 = int(max(0, px.min() - thick * 2)), int(min(w, px.max() + thick * 2))
            by0, by1 = int(max(0, py.min() - thick * 2)), int(min(h, py.max() + thick * 2))
            X, Y = xx[by0:by1, bx0:bx1], yy[by0:by1, bx0:bx1]
            d = np.full(X.shape, 1e9)
            for i in range(len(px) - 1):
                ax, ay, bx, by = px[i], py[i], px[i + 1], py[i + 1]
                l2 = (bx - ax) ** 2 + (by - ay) ** 2 + 1e-9
                t = np.clip(((X - ax) * (bx - ax) + (Y - ay) * (by - ay)) / l2, 0, 1)
                d = np.minimum(d, np.hypot(X - ax - t * (bx - ax), Y - ay - t * (by - ay)) - press[i] / 2)
            out[by0:by1, bx0:bx1] = np.maximum(out[by0:by1, bx0:bx1], np.clip(0.5 - d, 0, 1))
        at += step
    return out
