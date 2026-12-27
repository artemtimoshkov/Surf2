#!/usr/bin/env python3
"""Paints the surfboards and beach towels: src/assets/people/boards.webp and boards_surface.webp.

    python3 tools/bake_boards.py

All our own designs. One picture holds five strips, each as long as a board (tail left, nose right):
three decks, one bottom, one towel. The second picture says where the game may dye (red and blue) and how rough it is (green).
Needs numpy and Pillow.
"""
import os
import sys
from types import SimpleNamespace

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, 'people'))

import numpy as np
from PIL import Image

from paint import clouds, hexed, mix, noise, print_sun_wave, step

OUT = os.path.join(HERE, '..', 'src', 'assets', 'people')
SIZE, STRIP, FINE = 1024, 208, 2  # pixels, pixels, and how many times bigger we paint
LONG, WIDE = 2.05, 0.56  # metres a strip of board stands for
HALF = 0.268  # the widest place, from the middle


def half_width(t):
    """The outline of a board: 0 tail .. 1 nose. The same as in src/render/boards.ts."""
    nose = np.clip((t - 0.54) / 0.46, 0, 1)
    tail = np.clip((0.54 - t) / 0.54, 0, 1)
    return HALF * np.where(t > 0.54, np.maximum(0, 1 - nose ** 2.2) ** 0.72, 1 - 0.55 * tail ** 2.2)


def canvas(height, long, wide):
    y, x = np.mgrid[0:height * FINE, 0:SIZE * FINE]
    t = (x.ravel() + 0.5) / (SIZE * FINE)
    v = (y.ravel() + 0.5) / (height * FINE)
    n = len(t)
    return SimpleNamespace(t=t, z=t * long, x=(0.5 - v) * wide, n=n, rgb=np.full((n, 3), 0.96), a=np.zeros(n), b=np.zeros(n), rough=np.full(n, 0.16))


def dye(c, where, which):
    """Give an area to one of the two colours of the owner."""
    c.rgb = mix(c.rgb, np.ones(3), where)
    c.a, c.b = c.a * (1 - where), c.b * (1 - where)
    setattr(c, which, getattr(c, which) + where)


def ink(c, where, colour, rough=None):
    c.rgb = mix(c.rgb, hexed(colour), where)
    c.a, c.b = c.a * (1 - where), c.b * (1 - where)
    if rough is not None:
        c.rough = c.rough * (1 - where) + rough * where


def line(distance, width):
    return step(width, width * 0.7, np.abs(distance))


def flat(c, scale=1.0):
    return np.stack([c.z * scale, c.x * scale, 0 * c.z], axis=1)


def used(c, pad=True):
    """Wood down the middle, wax where the feet go, a rubber pad at the tail, and the marks of a few summers."""
    ink(c, line(c.x, 0.0022), '#b98a55')
    if pad:
        where = (c.t > 0.045) * (c.t < 0.175) * step(0.004, 0.0, np.abs(c.x) - half_width(c.t) + 0.045)
        grooves = np.maximum(line((c.x + 0.5) % 0.028 - 0.014, 0.003), line(c.z % 0.045 - 0.0225, 0.003))
        ink(c, where, '#23262b', 0.92)
        c.rgb = c.rgb * (1 - 0.45 * where * grooves)[:, None]
    p = flat(c)
    feet = np.exp(-((c.z - 0.62) / 0.20) ** 2) + np.exp(-((c.z - 1.24) / 0.24) ** 2)
    bumps = 0.5 + 0.5 * noise(p, 0.011, 4)
    wax = np.clip(feet * (1.1 + 0.6 * clouds(p, 0.09, 3)) * step(0.02, 0.09, half_width(c.t) - np.abs(c.x)), 0, 1)
    wax = wax * (0.35 + 0.65 * bumps) * (c.t > 0.19)
    c.rgb = mix(c.rgb, np.array([0.97, 0.96, 0.92]), 0.34 * wax)
    c.a, c.b = c.a * (1 - 0.34 * wax), c.b * (1 - 0.34 * wax)
    c.rough = c.rough * (1 - wax) + 0.7 * wax
    marks(c)


def marks(c):
    p = flat(c)
    dirt = clouds(p, 0.3, 11, 4)
    c.rgb = c.rgb * (1 - 0.05 * np.clip(dirt, 0, 1))[:, None]
    scratch = step(0.93, 1.0, noise(p @ np.array([[0.2, 1, 0], [1, -0.2, 0], [0, 0, 1]]), 0.004, 12, stretch=(1, 30, 1)))
    c.rgb = c.rgb * (1 - 0.10 * scratch)[:, None]
    c.rough = c.rough + 0.25 * scratch + 0.05 * dirt
    edge = half_width(c.t) - np.abs(c.x)
    c.rgb = c.rgb * (1 - 0.10 * np.exp(-(edge / 0.006) ** 2))[:, None]


def stripe_deck():
    """One broad stripe down the middle, with thin ones beside it. Your board."""
    c = canvas(STRIP, LONG, WIDE)
    dye(c, np.ones(c.n), 'a')
    dye(c, step(0.052, 0.050, np.abs(c.x)), 'b')
    dye(c, line(np.abs(c.x) - 0.070, 0.0045), 'b')
    art = print_sun_wave('#ffd21f', '#fff6dc', '#0d6f8a')
    u, v = 0.5 - c.x / 0.17, 0.5 + (c.z - 1.60) / 0.17
    inside = (u > 0.01) & (u < 0.99) & (v > 0.01) & (v < 0.99)
    found = art(np.stack([np.clip(u, 0.01, 0.99), np.clip(v, 0.01, 0.99)], axis=1))
    where = found[:, 3] * inside
    c.rgb, c.a, c.b = mix(c.rgb, found[:, :3], where), c.a * (1 - where), c.b * (1 - where)
    used(c)
    return c


def dipped_deck():
    """White, with nose and tail dipped in colour on a slant."""
    c = canvas(STRIP, LONG, WIDE)
    slant = c.z + 0.45 * c.x
    dye(c, step(1.36, 1.363, slant), 'a')
    dye(c, step(0.483, 0.48, slant), 'a')
    for at in (1.325, 1.29):
        dye(c, line(slant - at, 0.008), 'b')
    dye(c, line(slant - 0.52, 0.008), 'b')
    dye(c, line(half_width(c.t) - np.abs(c.x) - 0.024, 0.0022) * (slant < 1.27) * (slant > 0.54), 'a')
    used(c)
    return c


def bands_deck():
    """Coloured rails and seventies bands that sweep round the nose."""
    c = canvas(STRIP, LONG, WIDE)
    dye(c, np.ones(c.n), 'b')
    edge = half_width(c.t) - np.abs(c.x)
    dye(c, step(0.062, 0.059, edge), 'a')
    ink(c, line(edge - 0.072, 0.0035), '#fff6dc')
    bow = c.z - 1.30 + 1.6 * c.x ** 2
    for k, colour in enumerate(('#ffb02e', '#ff6a3d', '#c8324f')):
        ink(c, step(0.002, 0.0, np.abs(bow - 0.075 * k) - 0.030) * (edge > 0.075), colour)
    used(c)
    return c


def bottom():
    c = canvas(STRIP, LONG, WIDE)
    dye(c, np.ones(c.n), 'a')
    swoop = c.x - 0.12 * np.sin((c.z - 0.2) * 2.6)
    dye(c, step(0.064, 0.061, np.abs(swoop)), 'b')
    dye(c, line(np.abs(swoop) - 0.085, 0.006), 'b')
    ink(c, line(c.x, 0.0018), '#b98a55')
    marks(c)
    return c


def towel():
    c = canvas(SIZE - 4 * STRIP, 2.0, 0.95)
    dye(c, np.ones(c.n), 'a')
    middle = np.abs(c.z - 1.0)
    for at, wide in ((0.30, 0.05), (0.42, 0.018), (0.62, 0.09), (0.80, 0.03)):
        dye(c, step(0.004, 0.0, np.abs(middle - at) - wide), 'b')
    ink(c, step(0.003, 0.0, np.abs(middle - 0.62) - 0.022), '#fff3dc')
    loops = np.sin(c.z * 6.283 / 0.012) * np.sin(c.x * 6.283 / 0.012)
    p = flat(c)
    c.rgb = c.rgb * (0.88 + 0.07 * loops + 0.10 * clouds(p, 0.2, 21, 4))[:, None]
    fringe = step(0.955, 0.965, middle) * (0.5 + 0.5 * np.sin(c.x * 6.283 / 0.014))
    ink(c, fringe, '#fff3dc')
    c.rough[:] = 0.95
    return c


def main():
    strips = [stripe_deck(), dipped_deck(), bands_deck(), bottom(), towel()]
    whole = lambda values: np.concatenate([values(c).reshape(-1, SIZE * FINE, 3) for c in strips])
    for name, values in (('boards', lambda c: c.rgb), ('boards_surface', lambda c: np.stack([c.a, c.rough, c.b], axis=1))):
        picture = Image.fromarray((np.clip(whole(values), 0, 1) * 255 + 0.5).astype(np.uint8)).resize((SIZE, SIZE), Image.BOX)
        picture.save(f'{OUT}/{name}.webp', quality=88, method=6, use_sharp_yuv=True)
        print(name, os.path.getsize(f'{OUT}/{name}.webp') // 1024, 'kB')


if __name__ == '__main__':
    main()
