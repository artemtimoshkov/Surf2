"""
Bakes the colour of the sky for every height of the sun.

    python3 tools/bake_sky.py          -> src/assets/sky/scatter.json

Real physics, worked out once so that the game only has to look it up: sunlight is
bounced about by air (blue most of all), by haze, and filtered by ozone, on a round planet
that casts its own shadow into the air after sunset. That last part gives us the pink
belt opposite the sunset, and the blue hour, for free.

After "A Scalable and Production Ready Sky and Atmosphere Rendering Technique" (Hillaire 2020).

The table is SUNS x ELEVATIONS x AZIMUTHS. Two of them:
  air    light bounced by air, and light that bounced more than once
  haze   light bounced once by haze. It gathers round the sun; the shader does that part,
         because a table this small could never hold something that sharp
Every height of the sun is scaled so that the sky alone lights a sheet of paper to exactly 1.
How bright the sky really is at each hour is an artistic choice, made in daylight.ts.
"""
import base64
import json
import os
import numpy as np

SUNS, ELEVATIONS, AZIMUTHS = 32, 40, 16
SUN_LOW, SUN_HIGH = -12.0, 56.0  # degrees

GROUND, TOP = 6360.0, 6460.0  # km from the middle of the planet
EYE = GROUND + 0.05
AIR = np.array([5.802, 13.558, 33.1]) * 1e-3
HAZE_SCATTER, HAZE_ABSORB = 3.996e-3 * 1.5, 4.4e-4 * 1.5  # salt spray: a bit hazier than average
OZONE = np.array([0.650, 1.881, 0.085]) * 1e-3 * 1.3
SQUEEZE_LOW, SQUEEZE_HIGH = 0.5, 0.2  # 0 = as in nature, 1 = the whole sky equally bright
RICH = 0.35  # golden hour gets this much more colour
GOLD = np.array([1.08, 0.83, 0.86])  # and leans from lemon to orange
GREY = np.tile(np.array([[0.2126], [0.7152], [0.0722]]), (1, 3))
G = 0.78  # how much haze throws light forwards. Must match sky.ts


def media(r):
    """What the air is made of at this distance from the middle of the planet."""
    h = np.maximum(r - GROUND, 0)
    air = np.exp(-h / 8.0)[..., None] * AIR
    haze = np.exp(-h / 1.2)[..., None]
    ozone = np.maximum(0, 1 - np.abs(h - 25) / 15)[..., None] * OZONE
    return air, haze * HAZE_SCATTER, air + haze * (HAZE_SCATTER + HAZE_ABSORB) + ozone


def to_top(r, mu):
    return np.maximum(0, -r * mu + np.sqrt(np.maximum(0, r * r * (mu * mu - 1) + TOP * TOP)))


def hits_ground(r, mu):
    return (mu < 0) & (r * r * (mu * mu - 1) + GROUND * GROUND > 0)


def through(r, mu, steps=40):
    """How much light makes it from space down to here. None if the planet is in the way."""
    d = to_top(r, mu)[..., None]
    t = (np.arange(steps) + 0.5) / steps * d
    rs = np.sqrt(r[..., None] ** 2 + t * t + 2 * r[..., None] * mu[..., None] * t)
    depth = (media(rs)[2] * (d / steps)[..., None]).sum(-2)
    # The sun is half a degree wide, so it does not disappear all at once.
    edge = -np.sqrt(np.maximum(0, 1 - (GROUND / r) ** 2))
    seen = np.clip((mu - edge) / 0.009 + 0.5, 0, 1)
    return np.exp(-depth) * seen[..., None]


# --- A table for that, because it is needed a million times.
T_R, T_MU = 96, 512
r_axis = np.linspace(0, 1, T_R)
mu_axis = np.linspace(-0.25, 1, T_MU)
T_TABLE = through(*np.meshgrid(GROUND + r_axis ** 2 * (TOP - GROUND) + 0.001, mu_axis, indexing='ij'))


def lookup(table, a, b):
    """Bilinear. a and b in 0..1."""
    n, m = table.shape[:2]
    x, y = np.clip(a, 0, 1) * (n - 1), np.clip(b, 0, 1) * (m - 1)
    i, j = np.minimum(x.astype(int), n - 2), np.minimum(y.astype(int), m - 2)
    fx, fy = (x - i)[..., None], (y - j)[..., None]
    return (table[i, j] * (1 - fx) + table[i + 1, j] * fx) * (1 - fy) + (table[i, j + 1] * (1 - fx) + table[i + 1, j + 1] * fx) * fy


def sunlight(r, mu):
    return lookup(T_TABLE, np.sqrt(np.clip((r - GROUND) / (TOP - GROUND), 0, 1)), (mu + 0.25) / 1.25)


def march(r0, view, sun, many=None, steps=64):
    """Collect light along a ray. view and sun are directions, up is y. Returns air, haze and how much passes."""
    mu = view[..., 1]
    ground = hits_ground(r0, mu)
    far = to_top(r0, mu)
    root = np.sqrt(np.maximum(0, r0 * r0 * (mu * mu - 1) + GROUND * GROUND))
    far = np.where(ground, -r0 * mu - root, far)
    air_sum, haze_sum = np.zeros(view.shape), np.zeros(view.shape)
    many_sum, scatter_sum = np.zeros(view.shape), np.zeros(view.shape)
    passed = np.ones(view.shape)
    before = np.zeros(far.shape)
    for i in range(steps):
        t1 = far * ((i + 1) / steps) ** 2  # small steps nearby, where the haze is
        t, dt = (before + t1) / 2, t1 - before
        before = t1
        at = view * t[..., None]
        at = at + np.stack([np.zeros_like(r0), r0, np.zeros_like(r0)], -1)
        r = np.linalg.norm(at, axis=-1)
        mu_sun = (at * sun).sum(-1) / r
        air, haze, lost = media(r)
        light = sunlight(r, mu_sun)
        step = np.exp(-lost * dt[..., None])
        share = passed * (1 - step) / lost
        air_sum += share * air * light
        haze_sum += share * haze * light
        scatter_sum += share * (air + haze)
        if many is not None:
            many_sum += share * (air + haze) * lookup(many, np.clip((r - GROUND) / (TOP - GROUND), 0, 1) ** 0.5, (mu_sun + 1) / 2)
        passed *= step
    bounce = 0
    if many is None:  # sunlit sea and land light up the air from below
        at = view * far[..., None] + np.stack([np.zeros_like(r0), r0, np.zeros_like(r0)], -1)
        r = np.linalg.norm(at, axis=-1)
        mu_sun = (at * sun).sum(-1) / r
        bounce = passed * np.where(ground, np.maximum(mu_sun, 0), 0)[..., None] * sunlight(r, mu_sun) * 0.12 / np.pi
    return air_sum, haze_sum, many_sum, scatter_sum, bounce


def bake_many():
    """Light that bounced twice or more, the same in all directions. Height x sun."""
    heights, suns = 24, 64
    r, mu = np.meshgrid(GROUND + np.linspace(0, 1, heights) ** 2 * (TOP - GROUND) + 0.01, np.linspace(-1, 1, suns), indexing='ij')
    sun = np.stack([np.sqrt(1 - mu * mu), mu, np.zeros_like(mu)], -1)
    light, back, n = 0, 0, 0
    for i in range(8):
        for j in range(8):
            up, around = 1 - 2 * (i + 0.5) / 8, 2 * np.pi * (j + 0.5) / 8
            s = np.sqrt(1 - up * up)
            view = np.broadcast_to(np.array([s * np.cos(around), up, s * np.sin(around)]), sun.shape)
            air, haze, _, scatter, bounce = march(r, view, sun, steps=24)
            light = light + (air + haze) / (4 * np.pi) + bounce
            back = back + scatter
            n += 1
    return light / n / (1 - back / n)


def main():
    many = bake_many()
    t = np.linspace(-np.sqrt(-SUN_LOW / SUN_HIGH), 1, SUNS)
    sun_up = np.radians(np.sign(t) * t * t * SUN_HIGH)  # most of them near the horizon, where everything happens
    elevation = np.radians(90 * np.linspace(0, 1, ELEVATIONS) ** 2)
    azimuth = np.linspace(0, np.pi, AZIMUTHS)
    s, e, a = np.meshgrid(sun_up, elevation, azimuth, indexing='ij')
    view = np.stack([np.cos(e) * np.cos(a), np.sin(e), np.cos(e) * np.sin(a)], -1)
    sun = np.stack([np.cos(s), np.sin(s), np.zeros_like(s)], -1)
    air, haze, more, _, _ = march(np.full(s.shape, EYE), view, sun, many)
    cos = (view * sun).sum(-1)[..., None]
    air = air * 3 / (16 * np.pi) * (1 + cos * cos) + more
    haze = haze / (4 * np.pi)
    ahead = (1 - G * G) / (1 + G * G - 2 * G * cos) ** 1.5
    whole = air + haze * ahead
    # A sunset is hundreds of times brighter towards the sun than behind you. No film could hold
    # that, so squeeze it, most of all when the sun is low. The colours stay what they are.
    squeeze = SQUEEZE_LOW + (SQUEEZE_HIGH - SQUEEZE_LOW) * np.clip(sun_up / np.radians(20), 0, 1)
    less = (whole @ [0.2126, 0.7152, 0.0722]) ** -squeeze[:, None, None]
    air, haze, whole = (x * less[..., None] for x in (air, haze, whole))
    # Richer colours when the sun is low, the way everybody remembers them.
    golden = np.clip(1.4 - np.abs(sun_up / np.radians(7) - 1), 0, 1)[:, None, None, None]
    air, haze = (np.maximum(0, x @ GREY + (x - x @ GREY) * (1 + RICH * golden)) * (1 + (GOLD - 1) * golden) for x in (air, haze))
    whole = air + haze * ahead
    # Scale every sun height so that the sky lights paper to 1.
    light = (whole @ [0.2126, 0.7152, 0.0722]) * np.sin(e) * np.cos(e)
    d_el = np.gradient(elevation)[None, :, None]
    paper = (light * d_el).sum((1, 2)) * (np.pi / (AZIMUTHS - 1)) * 2 / np.pi
    air /= paper[:, None, None, None]
    haze /= paper[:, None, None, None]
    out = dict(suns=SUNS, elevations=ELEVATIONS, azimuths=AZIMUTHS, sunLow=SUN_LOW, sunHigh=SUN_HIGH)
    for name, table in (('air', air), ('haze', haze)):
        out[name] = base64.b64encode(table.astype('<f2').tobytes()).decode()
    path = os.path.join(os.path.dirname(__file__), '../src/assets/sky/scatter.json')
    json.dump(out, open(path, 'w'))
    print(path, os.path.getsize(path) // 1024, 'kB')


main()
