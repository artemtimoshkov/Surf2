"""Triangles: normals, cutting, hiding, simplifying, and laying them out flat on a texture."""
import os
import subprocess
import tempfile
from dataclasses import dataclass, field

import numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))


@dataclass
class Piece:
    """One part of a person: some skin, a garment, the hair."""
    name: str
    points: np.ndarray  # corners in metres
    tris: np.ndarray  # corner numbers
    uv: np.ndarray  # where on the source picture...
    uvtris: np.ndarray  # ...and which of those belongs to which corner of a triangle
    bones: np.ndarray  # four per corner
    weights: np.ndarray
    paint: object = None  # function from texels to colours, see paint.py
    density: float = 500  # texture pixels per metre, before everything is squeezed into the picture
    care: float = 1.0  # how much a simplifier should respect its shape
    normals: np.ndarray = None
    scalp: np.ndarray = None  # skin only: how much hair grows here
    rim: np.ndarray = None  # loose clothes only: points along the hems
    thick: bool = False  # seen from both sides
    share: bool = False  # parts lying on top of each other in the source picture may share texture
    extra: dict = field(default_factory=dict)

    def keep(self, mask):
        self.tris, self.uvtris = self.tris[mask], self.uvtris[mask]
        return self


def corner_normals(points, tris):
    a, b, c = (points[tris[:, i]] for i in range(3))
    flat = np.cross(b - a, c - a)
    out = np.zeros_like(points)
    for i in range(3):
        np.add.at(out, tris[:, i], flat)
    return out / (np.linalg.norm(out, axis=1, keepdims=True) + 1e-12)


def unit(v):
    return v / (np.linalg.norm(v, axis=-1, keepdims=True) + 1e-12)


def smooth(points, tris, mask, times, strength=0.5):
    """Iron out the bumps where `mask` (0..1 per corner) says so."""
    points = points.copy()
    edges = np.unique(np.sort(np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]]), axis=1), axis=0)
    count = np.zeros(len(points))
    for i in range(2):
        np.add.at(count, edges[:, i], 1)
    for _ in range(times):
        total = np.zeros_like(points)
        np.add.at(total, edges[:, 0], points[edges[:, 1]])
        np.add.at(total, edges[:, 1], points[edges[:, 0]])
        middle = total / np.maximum(count, 1)[:, None]
        points += (middle - points) * (strength * mask * (count > 0))[:, None]
    return points


def sand(points, normals, tris, mask, reach):
    """Take off small points sticking out: every corner goes to the average height of what is within `reach` metres.
    Unlike `smooth` this does not care how many corners the mesh has there."""
    own = np.nonzero(mask > 0)[0]
    a, b, c = (points[tris[:, i]] for i in range(3))
    area = np.zeros(len(points))
    np.add.at(area, tris, (np.linalg.norm(np.cross(b - a, c - a), axis=1) / 3)[:, None])
    away = points[own][None] - points[own][:, None]
    near = np.exp(-(away ** 2).sum(axis=2) / (2 * reach ** 2)) * area[own][None] 
    middle = (away * near[:, :, None]).sum(axis=1) / np.maximum(near.sum(axis=1), 1e-12)[:, None]
    # On a point the direction of one corner means nothing, so ask the neighbours which way is out.
    way = near @ normals[own]
    way /= np.maximum(np.linalg.norm(way, axis=1), 1e-9)[:, None]
    out = points.copy()
    out[own] += way * ((middle * way).sum(axis=1) * mask[own])[:, None]
    return out


def cut(piece, keep):
    """Cut a piece along the line where `keep` (a number per corner) goes through zero. The positive side stays."""
    tris, uvtris = piece.tris, piece.uvtris
    side = keep[tris] > 0
    whole = side.all(axis=1)
    crossed = side.any(axis=1) & ~whole
    points, uv, bones, weights, values = [piece.points], [piece.uv], [piece.bones], [piece.weights], keep
    new_tris, new_uvtris = [tris[whole]], [uvtris[whole]]
    next_corner, next_uv, made = len(piece.points), len(piece.uv), {}

    def between(t, i, j):
        nonlocal next_corner, next_uv
        a, b = tris[t, i], tris[t, j]
        ua, ub = uvtris[t, i], uvtris[t, j]
        key = (min(a, b), max(a, b), min(ua, ub), max(ua, ub))
        if key not in made:
            share = values[a] / (values[a] - values[b])
            points.append((piece.points[a] * (1 - share) + piece.points[b] * share)[None])
            uv.append((piece.uv[ua] * (1 - share) + piece.uv[ub] * share)[None])
            nearest = a if share < 0.5 else b
            bones.append(piece.bones[nearest][None])
            weights.append(piece.weights[nearest][None])
            made[key] = (next_corner, next_uv)
            next_corner += 1
            next_uv += 1
        return made[key]

    for t in np.nonzero(crossed)[0]:
        inside = [i for i in range(3) if side[t, i]]
        if len(inside) == 1:
            i = inside[0]
            j, k = (i + 1) % 3, (i + 2) % 3
            corners = [(tris[t, i], uvtris[t, i]), between(t, i, j), between(t, i, k)]
            polygons = [corners]
        else:
            k = next(i for i in range(3) if not side[t, i])
            i, j = (k + 1) % 3, (k + 2) % 3
            pi, pj = (tris[t, i], uvtris[t, i]), (tris[t, j], uvtris[t, j])
            to_j, to_i = between(t, j, k), between(t, i, k)
            polygons = [[pi, pj, to_j], [pi, to_j, to_i]]
        for polygon in polygons:
            new_tris.append(np.array([[p[0] for p in polygon]]))
            new_uvtris.append(np.array([[p[1] for p in polygon]]))
    piece.points, piece.uv = np.concatenate(points), np.concatenate(uv)
    piece.bones, piece.weights = np.concatenate(bones), np.concatenate(weights)
    piece.tris, piece.uvtris = np.concatenate(new_tris), np.concatenate(new_uvtris)
    return piece


def rim(points, tris):
    """Points along every open edge: hems, cuffs, the neck hole, the eyelids. One about every millimetre."""
    spots = np.unique(np.round(points / 1e-5).astype(np.int64), axis=0, return_inverse=True)[1].reshape(-1)
    edges = np.concatenate([tris[:, [0, 1]], tris[:, [1, 2]], tris[:, [2, 0]]])
    same = np.sort(spots[edges], axis=1)
    _, first, count = np.unique(same, axis=0, return_index=True, return_counts=True)
    a, b = points[edges[first[count == 1]]].transpose(1, 0, 2)
    return np.concatenate([a * (1 - f) + b * f for f in np.linspace(0, 1, 9)[:-1]])


def distance_to(points, cloud, reach):
    """From every point to the nearest of a cloud of points. Further than `reach` counts as `reach`."""
    out = np.full(len(points), reach, float)
    if not len(cloud):
        return out
    near = np.nonzero(((points > cloud.min(axis=0) - reach) & (points < cloud.max(axis=0) + reach)).all(axis=1))[0]
    cell = lambda p: np.floor(p / reach).astype(np.int64)
    key = lambda c: (c[:, 0] + 4096) * 8192 * 8192 + (c[:, 1] + 4096) * 8192 + c[:, 2] + 4096
    keys = key(cell(cloud))
    order = np.argsort(keys)
    keys, cloud = keys[order], cloud[order]
    home = cell(points[near])
    for dx in (-1, 0, 1):
        for dy in (-1, 0, 1):
            for dz in (-1, 0, 1):
                k = key(home + [dx, dy, dz])
                start, end = np.searchsorted(keys, k), np.searchsorted(keys, k, 'right')
                for i in range(int((end - start).max(initial=0))):
                    has = start + i < end
                    d = np.linalg.norm(points[near[has]] - cloud[start[has] + i], axis=1)
                    out[near[has]] = np.minimum(out[near[has]], d)
    return out


def rays_hit(origins, directions, points, tris, reach):
    """For every ray: how far to the first triangle, or infinity."""
    a = points[tris[:, 0]]
    ab, ac = points[tris[:, 1]] - a, points[tris[:, 2]] - a
    out = np.full(len(origins), np.inf)
    middles, radius = points[tris].mean(axis=1), np.linalg.norm(points[tris] - points[tris].mean(axis=1, keepdims=True), axis=2).max()
    order = np.argsort(origins[:, 1])
    for chunk in np.array_split(order, max(1, len(order) // 300)):
        low, high = origins[chunk].min(axis=0) - reach - radius, origins[chunk].max(axis=0) + reach + radius
        near = np.nonzero(((middles > low) & (middles < high)).all(axis=1))[0]
        if not len(near):
            continue
        o, d = origins[chunk][:, None], directions[chunk][:, None]
        p = np.cross(d, ac[near][None])
        det = (p * ab[near][None]).sum(axis=2)
        det = np.where(np.abs(det) < 1e-12, 1e-12, det)
        s = o - a[near][None]
        u = (s * p).sum(axis=2) / det
        q = np.cross(s, np.broadcast_to(ab[near][None], s.shape))
        v = (d * q).sum(axis=2) / det
        t = (ac[near][None] * q).sum(axis=2) / det
        t = np.where((u >= -0.01) & (v >= -0.01) & (u + v <= 1.01) & (t > -0.004) & (t < reach), t, np.inf)
        out[chunk] = t.min(axis=1)
    return out


def tuck_under(body, garment, reach=0.09, margin=1):
    """Which triangles of skin can still be seen with this garment on? The skin just inside its edge is pulled in a
    little, so it cannot poke through."""
    used = np.unique(body.tris)
    normals = body.normals[used]
    distance = np.full(len(body.points), np.inf)
    distance[used] = rays_hit(body.points[used] - normals * 0.003, normals, garment.points, garment.tris, reach)
    covered = np.isfinite(distance)
    hidden = covered.copy()
    for _ in range(margin):  # the edge of what is hidden moves back, one row of corners at a time
        hidden[np.unique(body.tris[~hidden[body.tris].all(axis=1)])] = False
    body.points = body.points - body.normals * (covered * 0.004)[:, None]
    return ~hidden[body.tris].all(axis=1)


def simplify(corners, attributes, weights, tris, wanted, error=0.2, locked=None, rim=False, rough=False):
    """Hands the work to meshoptimizer, see simplify.mjs."""
    stride = 3 + attributes.shape[1]
    locked = np.zeros(len(corners), np.uint8) if locked is None else locked.astype(np.uint8)
    with tempfile.TemporaryDirectory() as folder:
        job, result = f'{folder}/job.bin', f'{folder}/out.bin'
        with open(job, 'wb') as f:
            f.write(np.array([len(corners), stride, tris.size, wanted * 3, rim * 1 + rough * 2], '<u4').tobytes())
            f.write(np.array([error], '<f4').tobytes())
            f.write(np.concatenate([corners, attributes], axis=1).astype('<f4').tobytes())
            f.write(np.array(weights, '<f4').tobytes())
            f.write(locked.tobytes() + b'\0' * (-len(locked) % 4))
            f.write(tris.astype('<u4').tobytes())
        subprocess.run(['node', f'{HERE}/simplify.mjs', job, result], check=True)
        return np.fromfile(result, '<u4').reshape(-1, 3).astype(np.int64)


# ---------------------------------------------------------------- unfolding onto a texture

def islands(uvtris, count):
    """Which patches of the source picture hang together? A number per texture corner."""
    label = np.arange(count)
    while True:
        lowest = label[uvtris].min(axis=1)
        new = label.copy()
        for i in range(3):
            np.minimum.at(new, uvtris[:, i], lowest)
        new = new[new]
        if (new == label).all():
            return label
        label = new


def pack(sizes, width):
    """Put rectangles next to each other in a square, tallest first, each as low as it will go. None if they do not fit."""
    order = np.argsort(-sizes[:, 1] - sizes[:, 0] * 0.001)
    skyline = np.zeros(width, np.int64)
    places = np.zeros_like(sizes)
    for i in order:
        w, h = sizes[i]
        if w > width:
            return None
        # The highest point of the skyline under every possible place.
        tops = skyline[:width - w + 1] if w == 1 else np.lib.stride_tricks.sliding_window_view(skyline, w).max(axis=1)
        x = int(np.argmin(tops))
        y = int(tops[x])
        if y + h > width:
            return None
        places[i] = x, y
        skyline[x:x + w] = y + h
    return places


def unfold(pieces, width, gap):
    """Give every piece its place on one square texture. Adds `piece.at`: texture corners in pixels, y down."""
    boxes = []  # piece, its texture corners, bottom left corner in the source, size there, pixels per source unit
    for piece in pieces:
        label = islands(piece.uvtris, len(piece.uv))
        used = np.unique(piece.uvtris)
        a, b, c = (piece.points[piece.tris[:, i]] for i in range(3))
        real = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
        a, b, c = (piece.uv[piece.uvtris[:, i]] for i in range(3))
        flat = np.abs((b[:, 0] - a[:, 0]) * (c[:, 1] - a[:, 1]) - (b[:, 1] - a[:, 1]) * (c[:, 0] - a[:, 0])) / 2
        whole = np.sqrt(real.sum() / max(flat.sum(), 1e-12))
        found = []
        for name in np.unique(label[used]):
            mine = used[label[used] == name]
            tris = label[piece.uvtris[:, 0]] == name
            scale = whole if piece.share else np.clip(np.sqrt(real[tris].sum() / max(flat[tris].sum(), 1e-12)), 0.4 * whole, 2.5 * whole)
            low, high = piece.uv[mine].min(axis=0), piece.uv[mine].max(axis=0)
            found.append([[mine], low, high, scale * piece.density])
        if piece.share:  # several strands of hair can use the same bit of picture
            merged = []
            for box in sorted(found, key=lambda f: -np.prod(f[2] - f[1])):
                for other in merged:
                    overlap = np.minimum(box[2], other[2]) - np.maximum(box[1], other[1])
                    if (overlap > 0).all() and np.prod(overlap) > 0.5 * np.prod(box[2] - box[1]):
                        other[0] += box[0]
                        other[1], other[2] = np.minimum(box[1], other[1]), np.maximum(box[2], other[2])
                        break
                else:
                    merged.append(box)
            found = merged
        boxes += [(piece, *f) for f in found]

    def sizes(k):
        return np.array([np.ceil((high - low) * scale * k).astype(int) + 2 * gap for _, _, low, high, scale in boxes])

    low, high = 0.02, 8.0
    for _ in range(24):
        middle = np.sqrt(low * high)
        low, high = (middle, high) if pack(sizes(middle), width) is not None else (low, middle)
    places = pack(sizes(low), width)
    for piece in pieces:
        piece.at = np.zeros((len(piece.uv), 2))
        piece.island = np.full(len(piece.uv), -1)
    for number, ((piece, corners, first, last, scale), place) in enumerate(zip(boxes, places)):
        mine = np.concatenate(corners)
        flat = (piece.uv[mine] - first) * scale * low + gap
        piece.at[mine, 0] = place[0] + flat[:, 0]
        piece.at[mine, 1] = place[1] + (last[1] - first[1]) * scale * low + 2 * gap - flat[:, 1]  # pictures count from the top
        piece.island[mine] = number
    return low


def rasterise(at, tris, width):
    """Which triangle covers each pixel, and where in it. `at` is in pixels."""
    owner = np.full((width, width), -1, np.int32)
    share = np.zeros((width, width, 2), np.float32)
    corners = at[tris]
    low = np.clip(np.floor(corners.min(axis=1) - 0.5).astype(int), 0, width - 1)
    high = np.clip(np.ceil(corners.max(axis=1) + 0.5).astype(int), 0, width - 1)
    ab, ac = corners[:, 1] - corners[:, 0], corners[:, 2] - corners[:, 0]
    area = ab[:, 0] * ac[:, 1] - ab[:, 1] * ac[:, 0]
    for t in np.nonzero(np.abs(area) > 1e-9)[0]:
        x = np.arange(low[t, 0], high[t, 0] + 1) + 0.5 - corners[t, 0, 0]
        y = (np.arange(low[t, 1], high[t, 1] + 1) + 0.5 - corners[t, 0, 1])[:, None]
        u = (x * ac[t, 1] - y * ac[t, 0]) / area[t]
        v = (y * ab[t, 0] - x * ab[t, 1]) / area[t]
        inside = (u >= -1e-4) & (v >= -1e-4) & (u + v <= 1.0001)
        if inside.any():
            box = slice(low[t, 1], high[t, 1] + 1), slice(low[t, 0], high[t, 0] + 1)
            owner[box][inside] = t
            share[box][inside] = np.stack([u, v], axis=2)[inside]
        else:  # too small to cover the middle of any pixel
            x, y = np.clip(corners[t].mean(axis=0).astype(int), 0, width - 1)
            if owner[y, x] < 0:
                owner[y, x], share[y, x] = t, (1 / 3, 1 / 3)
    return owner, share


def spread(picture, weight, rows=4):
    """Fill the empty places of a picture with the colours around them, so nothing bleeds in when it is drawn small."""
    picture, weight = picture * weight[..., None], weight.astype(np.float32)
    for _ in range(rows):  # first the pixels right next to an edge: they only take colour from that edge
        total, count = np.zeros_like(picture), np.zeros_like(weight)
        for axis in (0, 1):
            for way in (1, -1):
                total += np.roll(picture, way, axis)
                count += np.roll(weight, way, axis)
        new = (weight == 0) & (count > 0)
        picture[new] = total[new] / count[new][:, None]
        weight[new] = 1
    levels = [(picture * weight[..., None], weight)]
    while levels[-1][1].shape[0] % 2 == 0:
        p, w = levels[-1]
        half = lambda a: (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
        p, w = half(p), half(w)
        strong = np.where(w > 1e-6, 1 / np.maximum(w, 1e-6), 0)
        levels.append((p * strong[..., None], (w > 1e-6).astype(np.float32)))
    filled = levels[-1][0]
    for p, w in reversed(levels[:-1]):
        big = filled.repeat(2, axis=0).repeat(2, axis=1)
        filled = p + big * (1 - w)[..., None]
    return filled


def shade(points, tris, targets, target_normals, directions=110, pixels=360):
    """How much of the sky every target point sees, 0 to 1: the soft dark in creases, under chins and hems."""
    rng = np.random.default_rng(1)
    a, b, c = (points[tris[:, i]] for i in range(3))
    area = np.linalg.norm(np.cross(b - a, c - a), axis=1) / 2
    size = 2.1 / pixels
    count = np.ceil(area / (size * 0.55) ** 2).astype(int) + 1
    which = np.repeat(np.arange(len(tris)), count)
    u, v = rng.random(len(which)), rng.random(len(which))
    flip = u + v > 1
    u[flip], v[flip] = 1 - u[flip], 1 - v[flip]
    cloud = a[which] + (b - a)[which] * u[:, None] + (c - a)[which] * v[:, None]
    middle = np.array([0, 0.95, 0])
    seen, total = np.zeros(len(targets)), np.zeros(len(targets))
    for i in range(directions):
        up = 1 - 2 * (i + 0.5) / directions
        turn = i * 2.399963
        d = np.array([np.cos(turn) * np.sqrt(1 - up * up), up, np.sin(turn) * np.sqrt(1 - up * up)])
        side = unit(np.cross(d, [0.3, 0.1, 0.9]))
        over = np.cross(d, side)
        flat = lambda p: np.clip((((p - middle) @ np.stack([side, over], axis=1)) / 2.1 + 0.5) * pixels, 0, pixels - 1).astype(int)
        depth = np.full(pixels * pixels, -9.0)
        at = flat(cloud)
        np.maximum.at(depth, at[:, 1] * pixels + at[:, 0], (cloud - middle) @ d)
        at = flat(targets + target_normals * 0.006)
        free = (targets - middle) @ d + 0.016 > depth[at[:, 1] * pixels + at[:, 0]]
        light = np.maximum(0, target_normals @ d) * (0.75 + 0.25 * d[1])
        seen += light * free
        total += light
    return seen / np.maximum(total, 1e-6)
