"""Clothes. Loose ones are MakeHuman garments, cut shorter and painted again. Tight ones (wetsuits, swimwear) are
painted straight onto the body, which is pushed out a little where they are: `cover` says how many metres inside
the garment a point is, and is negative outside it."""
import numpy as np

import mesh
import paint
from makehuman import MakeHuman
from mesh import Piece, unit
from paint import cloth, clouds, decal, flowers, hexed, mix, noise, seam, step

BIG = 9.0
SOURCE = {}  # pictures, loaded once


# ---------------------------------------------------------------- tight things: where they end

def limb_end(look, points, on_arm, on_leg, arm=None, leg=None):
    """Sleeves and legs end at `arm`, `leg`: 0 shoulder or hip, 1 elbow or knee, 2 wrist or ankle."""
    out = np.full(len(points), BIG)
    for bones, how_far, on in ((look.arm, arm, on_arm), (look.leg, leg, on_leg)):
        if how_far is None:
            continue
        first = min(int(how_far), 1)
        a, b = bones[first], bones[first + 1]
        end, along = a + (b - a) * (how_far - first), unit(b - a)
        mirrored = points * np.where(points[:, :1] < 0, -1, 1) * [1, 0, 0] + points * [0, 1, 1]
        out = np.where(on > 0.4, np.minimum(out, (end - mirrored) @ along), out)
    return out


def neckline(look, points, up=0.0, dip=0.0):
    """Round neck. Higher at the back, `dip` metres lower in front."""
    front = step(-0.02, 0.08, points[:, 2] - look.neck[2])
    return look.neck[1] + up - 0.012 + 0.35 * (look.neck[2] - points[:, 2]) - dip * front - points[:, 1]


def tank(look, points, scoop_front=0.10, scoop_back=0.10, strap_in=0.055, strap_out=0.105):
    """The top of a swimsuit or a sports top: two straps, open at the neck and under the arms."""
    x, y = np.abs(points[:, 0]), points[:, 1]
    front = points[:, 2] > look.neck[2] - 0.03
    top = look.neck[1] - 0.02
    scoop = np.where(front, top - scoop_front, top - scoop_back)
    armpit = look.armpit
    open_neck = strap_in * np.clip((y - scoop) / (top - scoop), 0, 1) ** 0.55
    neck = x - open_neck + np.maximum(0, scoop - y)
    out = strap_out + np.clip((top - y) / (top - armpit), 0, 3) ** 3 * 0.075 - x
    return np.minimum(neck, np.where(y < armpit - 0.03, BIG, out))


def leg_opening(look, points, rise=0.115, cheeky=0.0):
    """The bottom of a swimsuit: from between the legs up to the hips."""
    x, y = np.abs(points[:, 0]), points[:, 1]
    back = step(0.0, -0.05, points[:, 2] - look.hip[2])
    front_line = look.crotch - 0.012 + rise * np.clip((x - 0.03) / 0.125, 0, 1.3) ** 0.8
    back_line = look.crotch - 0.03 + rise * np.clip((x - 0.05) / 0.115, 0, 1.3) ** (2.0 - cheeky)
    return y - (front_line * (1 - back) + back_line * back)


def inside_shape(x, y, corners):
    """How far inside a flat shape without dents a point is. `corners` go round it anti-clockwise."""
    out = np.full(len(x), BIG)
    for (ax, ay), (bx, by) in zip(corners, corners[1:] + corners[:1]):
        long = np.hypot(bx - ax, by - ay)
        out = np.minimum(out, ((bx - ax) * (y - ay) - (by - ay) * (x - ax)) / long)
    return out


def bikini_top(look, points, halter=False):
    """Two cups, a band round the back, and straps: over the shoulders, or tied behind the neck."""
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    base, top = look.chest[1] - 0.074, look.chest[1] + 0.082
    front = z > look.neck[2] + 0.035
    cups = np.where(front, inside_shape(x, y, [(0.010, base), (0.170, base), (0.163, base + 0.055), (0.094, top), (0.076, top), (0.014, base + 0.05)]), -1)
    band = 0.0085 - np.abs(y - base - 0.0085)
    # A strap is a line that wanders sideways on its way up.
    end = look.neck[1] + (0.030 if halter else 0.0)
    up = np.clip((y - top) / (end - top), 0, 1)
    strap = np.minimum(0.0062 - np.abs(x - 0.085 - ((0.052 - 0.085) * up ** 1.4 if halter else 0.004 * up)), y - top + 0.012)
    if halter:
        behind = np.where(z < look.neck[2] + 0.03, 0.0062 - np.abs(y - end + 0.004), -1)
        strap = np.maximum(np.where(front | (y > look.neck[1] - 0.02), np.minimum(strap, end + 0.004 - y), -1), np.where(x < 0.075, behind, -1))
    else:
        strap = np.where(front, strap, np.minimum(0.0062 - np.abs(x - 0.089 + 0.03 * np.clip((end - y) / (end - base), 0, 1)), y - base))
    return np.maximum(np.maximum(cups, band), strap)


def bikini_bottom(look, points, rise=0.088):
    """On the hips, a little lower in the middle and higher at the back."""
    waist = look.hip[1] + 0.018 + 0.022 * np.clip(np.abs(points[:, 0]) / 0.17, 0, 1) ** 2 + 0.036 * step(0, -0.05, points[:, 2] - look.hip[2])
    return np.minimum(leg_opening(look, points, rise), waist - points[:, 1])


class Tight:
    """A garment painted on the body."""
    def __init__(self, cover, fabric, thickness=0.0025, iron=0, hem=0.012, sand=0):
        self.cover, self.fabric, self.thickness, self.iron, self.hem, self.sand = cover, fabric, thickness, iron, hem, sand

    def dress(self, look, body):
        """Push the body out where the garment is."""
        inside = self.cover(look, body.points, body.on_arm, body.on_leg)
        if self.iron:  # tight cloth spans the hollows
            chest = step(0.0, 0.02, inside) * (body.on_arm < 0.3) * step(look.hip[1] - 0.05, look.hip[1] + 0.02, body.points[:, 1])
            body.points = mesh.smooth(body.points, body.tris, chest, self.iron)
            body.normals = mesh.corner_normals(body.points, body.tris)
        for _ in range(2 if self.sand else 0):  # firm cloth, nothing pokes through
            body.points = mesh.sand(body.points, body.normals, body.tris, step(0.0, 0.02, inside), self.sand)
            body.normals = mesh.corner_normals(body.points, body.tris)
        push = step(-0.002, 0.007, inside) * self.thickness
        body.points = body.points + body.normals * push[:, None]

    def paint(self, look, t, under):
        inside = self.cover(look, t.pos, t.on_arm, t.on_leg)
        on = step(-0.0008, 0.0008, inside)
        near = inside > -0.02
        t.inside = inside
        cloth_ = self.fabric(t)
        rgb = seam(cloth_, cloth_['rgb'], inside - self.hem, dark=0.7)
        rgb = rgb * (1 - 0.18 * np.exp(-(inside / 0.0025) ** 2))[:, None]
        shadow = 1 - 0.34 * np.exp(-np.clip(-inside, 0, 1) / 0.004) * near
        out = dict(under)
        out['rgb'] = mix(under['rgb'] * shadow[:, None], rgb, on)
        for name, plain in (('rough', 0.8), ('skin', 0), ('dye_a', 0), ('dye_b', 0), ('height', 0)):
            # Dye runs a hair further than the cloth, or a white line would show along the edge.
            here = step(-0.0035, -0.0015, inside) if name.startswith('dye') else on
            out[name] = under.get(name, 0) * (1 - here) + cloth_.get(name, plain) * here
        out['height'] = out['height'] + 0.0014 * step(-0.0015, 0.0015, inside)
        return out


# ---------------------------------------------------------------- loose things

def garment(mh, look, points, name, part, paint_, normal=None, density=520, care=0.9):
    """One garment of a MakeHuman outfit. `part(points)` picks the right one of the loose parts by its middle and size."""
    meta, arrays = mh.proxy(name)
    fitted = mh.fit(name, points)
    tris, uvtris = MakeHuman.triangles(arrays)
    bones, weights = look.weights_of(arrays)
    label = mesh.islands(tris, len(fitted))
    chosen = [k for k in np.unique(label[tris]) if part(fitted[label == k])]
    mask = np.isin(label[tris[:, 0]], chosen)
    piece = Piece(name, fitted, tris[mask], arrays['uvs'].reshape(-1, 2).astype(float), uvtris[mask], bones, weights,
                  paint=paint_, density=density, care=care, thick=True)
    piece.extra['normal'] = normal
    piece.rim = mesh.rim(fitted, piece.tris)
    return piece


def tee(mh, look, points, fabric, female=False, loose=0.0):
    name, normal = ('outfit_female_casualsuit02', 'outfit_female_casualsuit02_normal.jpg') if female else ('outfit_male_casualsuit06', 'outfit_male_casualsuit06_normal.jpg')
    top = lambda p: p[:, 1].max() > look.neck[1] - 0.1 and len(p) > 300
    piece = garment(mh, look, points, name, top, fabric, normal)
    normals = mesh.corner_normals(piece.points, piece.tris)
    low = step(look.armpit, look.hip[1], piece.points[:, 1])
    piece.points = piece.points + normals * (loose * (0.4 + low))[:, None]
    return piece


def boardshorts(mh, look, points, fabric, length=0.72, flare=0.016, waist=0.0):
    """Jeans, cut off between hip (0) and knee (1), and a bit wider at the bottom."""
    piece = garment(mh, look, points, 'outfit_male_casualsuit06', lambda p: p[:, 1].min() < look.leg[1][1], fabric, 'outfit_male_casualsuit06_normal.jpg')
    hem = look.leg[0][1] + (look.leg[1][1] - look.leg[0][1]) * length
    mesh.cut(piece, piece.points[:, 1] - hem)
    down = step(look.crotch + 0.06, hem, piece.points[:, 1])
    side = np.sign(piece.points[:, 0])
    t = np.clip((look.leg[0][1] - piece.points[:, 1]) / (look.leg[0][1] - look.leg[1][1]), 0, 1)[:, None]
    axis = look.leg[0] * (1 - t) + look.leg[1] * t
    away = piece.points - axis * np.stack([side, np.ones_like(side), np.ones_like(side)], axis=1)
    away[:, 1] = 0
    ripple = 1 + 0.35 * noise(piece.points, 0.045, 77)
    snug = waist * step(look.crotch + 0.05, look.waist - 0.03, piece.points[:, 1])  # negative: a narrower waistband
    piece.points = piece.points + mesh.corner_normals(piece.points, piece.tris) * snug[:, None] + unit(away) * ((flare * down + 0.003) * ripple)[:, None]
    piece.rim = mesh.rim(piece.points, piece.tris)
    return piece


def dress(mh, look, points, fabric):
    return garment(mh, look, points, 'outfit_toigo_bodice_dress_with_lace_ruffle_skirt', lambda p: True, fabric, None, density=430)


def straw_hat(mh, look, points, fabric, brim=1.45):
    piece = garment(mh, look, points, 'hat_fedora01', lambda p: True, fabric, 'outfit_fedora01_normal.jpg', density=420)
    p = piece.points
    middle = np.array([0, 0, (p[:, 2].min() + p[:, 2].max()) / 2])
    low = p[:, 1].min()
    r = np.linalg.norm((p - middle)[:, [0, 2]], axis=1)
    out = step(0.0, 0.045, r - 0.088) * step(0.075, 0.03, p[:, 1] - low)
    grow = 1 + (brim - 1) * out
    p = (p - middle) * np.stack([grow, np.ones_like(grow), grow], axis=1) + middle
    p[:, 1] -= 0.018 * out  # it hangs down a little
    piece.points = p
    return piece


def sarong(mh, look, points, fabric, length=1.45):
    """A thin cloth tied round the hips: the skirt of a dress. `length`: 1 = to the knee, 2 = to the ankle."""
    piece = garment(mh, look, points, 'outfit_toigo_halter_dress_with_fluted_skirt', lambda p: True, fabric, None, density=360)
    x, y = piece.points[:, 0], piece.points[:, 1]
    mesh.cut(piece, look.hip[1] + 0.045 + 0.10 * x - y)  # tied on one side
    knee, ankle = look.leg[1][1], look.leg[2][1]
    x, y = piece.points[:, 0], piece.points[:, 1]
    mesh.cut(piece, y - (knee + (ankle - knee) * (length - 1) + 0.55 * np.maximum(0, x + 0.02)))  # and open there
    piece.rim = mesh.rim(piece.points, piece.tris)
    # A skirt is one cloth round two legs: whatever one leg does, the cloth beside it does half of it.
    spots = np.unique(piece.points.round(5), axis=0, return_inverse=True)[1].reshape(-1)
    full = np.zeros((spots.max() + 1, len(look.names)))
    for k in range(4):
        np.add.at(full, (spots, piece.bones[:, k]), piece.weights[:, k])
    for s in 'LR':  # and it hangs from the hips, not from the shins
        thigh, shin = look.names.index(f'thigh{s}'), look.names.index(f'shin{s}')
        full[:, thigh] += 0.6 * full[:, shin]
        full[:, shin] *= 0.4
    full = mesh.smooth(full, spots[piece.tris], np.ones(len(full)), 60)
    piece.bones, piece.weights = strongest(full[spots])
    return piece


def strongest(full):
    """The four bones that count most."""
    bones = np.argsort(-full, axis=1)[:, :4]
    weights = np.take_along_axis(full, bones, axis=1)
    return bones, weights / np.maximum(weights.sum(axis=1, keepdims=True), 1e-9)


def ring(middle, across, up, wide, thick, n=20, m=6):
    """A thin round hoop: corners and triangles."""
    a, b = np.meshgrid(np.arange(n) / n * 2 * np.pi, np.arange(m) / m * 2 * np.pi, indexing='ij')
    out = np.cos(a)[..., None] * across + np.sin(a)[..., None] * up
    corners = middle + out * (wide + thick * np.cos(b))[..., None] + np.cross(across, up) * (thick * np.sin(b))[..., None]
    at = lambda i, k: (i % n) * m + k % m
    tris = [t for i in range(n) for k in range(m) for t in ([at(i, k), at(i + 1, k), at(i, k + 1)], [at(i, k + 1), at(i + 1, k), at(i + 1, k + 1)])]
    return corners.reshape(-1, 3), np.array(tris)


def earrings(look, wide=0.017):
    """Two gold hoops."""
    points, tris = [], []
    for side in (1, -1):
        corners, faces = ring(np.array([side * (look.ear[0] + 0.001), look.ear[1] - 0.030 - wide, look.ear[2] - 0.004]), np.array([0, 0, 1.0]), np.array([0, 1.0, 0]), wide, 0.0016)
        tris.append(faces + sum(len(p) for p in points))
        points.append(corners)
    points, tris = np.concatenate(points), np.concatenate(tris)
    uv = points[:, [2, 1]] + (points[:, :1] > 0) * [0.1, 0]
    n = len(points)
    gold = lambda t: dict(rgb=np.broadcast_to(hexed('#e9b84e'), (len(t.pos), 3)), rough=np.full(len(t.pos), 0.28))
    return Piece('earrings', points, tris, uv, tris.copy(), np.tile([look.names.index('head'), 0, 0, 0], (n, 1)), np.tile([1.0, 0, 0, 0], (n, 1)), paint=gold, density=260, care=2.0)


def necklace(look, points):
    """A thin chain on the skin: how far inside it is a point?"""
    x, y, z = np.abs(points[:, 0]), points[:, 1], points[:, 2]
    line = np.where(z > look.neck[2], look.neck[1] - 0.028 + 5.5 * x * x, look.neck[1] + 0.012)
    drop = 0.0052 - np.hypot(x, y - look.neck[1] + 0.033)  # and a small round pendant
    return np.where(x < 0.085, np.maximum(0.0023 - np.abs(y - line), np.where(z > look.neck[2], drop, -1)), -1)


def sunglasses(look, colour='#101014'):
    """Two dark lenses, a bridge and two arms, made to fit this face."""
    points, tris = [], []

    def add(corners, faces):
        base = sum(len(p) for p in points)
        points.append(np.array(corners, float))
        tris.extend([[base + i for i in f] for f in faces])

    eye, nose = look.eye, look.nose_bridge
    z = max(look.eye[2] + 0.036, nose[2] + 0.004)
    bend = lambda x: -4.2 * x * x  # wraps round the face
    for side in (1, -1):
        outline, n = [], 20
        for i in range(n):
            a = i / n * 2 * np.pi
            x = np.sign(np.cos(a)) * np.abs(np.cos(a)) ** 0.75 * 0.0265
            y = np.sign(np.sin(a)) * np.abs(np.sin(a)) ** 0.75 * (0.0205 if np.sin(a) > 0 else 0.0235)
            px = side * (eye[0] + 0.002 + x)
            outline.append([px, eye[1] - 0.001 + y, z + bend(px)])
        inner = [[p[0], p[1], p[2] - 0.0035] for p in outline]
        middle = [side * eye[0], eye[1], z + bend(eye[0]) + 0.003]
        faces = [[2 * n, i, (i + 1) % n] for i in range(n)] + [f for i in range(n) for f in ([i, n + i, (i + 1) % n], [(i + 1) % n, n + i, n + (i + 1) % n])]
        add(outline + inner + [middle], faces if side > 0 else [f[::-1] for f in faces])
        x0, x1 = eye[0] + 0.026, look.ear[0] - 0.006
        bar = []
        for x, zz in ((x0, z + bend(x0)), (x1, look.eye[2] + 0.004), (x1 - 0.002, look.ear[2] - 0.012)):
            bar += [[side * x, eye[1] + 0.010 + dy, zz] for dy in (-0.003, 0.003)] + [[side * (x - 0.0025), eye[1] + 0.010 + dy, zz] for dy in (-0.003, 0.003)]
        faces = []
        for k in (0, 4):
            faces += [[k, k + 4, k + 1], [k + 1, k + 4, k + 5], [k + 2, k + 3, k + 6], [k + 3, k + 7, k + 6], [k + 1, k + 5, k + 3], [k + 3, k + 5, k + 7], [k, k + 2, k + 4], [k + 2, k + 6, k + 4]]
        add(bar, faces)
    h = eye[1] + 0.007
    bridge = [[x, h + dy, z + 0.001 + dz] for x in (-eye[0] + 0.026, 0, eye[0] - 0.026) for dy, dz in ((-0.003, 0), (0.003, 0), (0, -0.004))]
    faces = []
    for k in (0, 3):
        for a, b in ((0, 1), (1, 2), (2, 0)):
            faces += [[k + a, k + 3 + a, k + b], [k + b, k + 3 + a, k + 3 + b]]
    add(bridge, faces)
    points, tris = np.concatenate(points), np.array(tris)
    uv = points[:, [0, 1]] + [0, 0]
    uv[:, 0] += np.where(points[:, 2] < z - 0.012, points[:, 2] * 2 * np.sign(points[:, 0]), 0)
    base = hexed(colour)

    def fabric(t):
        n = len(t.pos)
        lens = step(0.0275, 0.0255, np.linalg.norm((np.abs(t.pos[:, :2]) - eye[:2]) * [1, 1.15], axis=1))
        rgb = mix(np.broadcast_to(base, (n, 3)), hexed('#0a1a22') + 0.12 * step(eye[1] + 0.02, eye[1] - 0.03, t.pos[:, 1])[:, None], lens)
        return dict(rgb=rgb, rough=0.35 - 0.3 * lens)

    head = look.names.index('head')
    n = len(points)
    return Piece('sunglasses', points, tris, uv, tris.copy(), np.tile([head, 0, 0, 0], (n, 1)), np.tile([1.0, 0, 0, 0], (n, 1)), paint=fabric, density=700, care=5.0, thick=True)


# ---------------------------------------------------------------- patterns

def tee_print(base_trim, front=None, back=None, look=None, front_at=(0, -0.10), back_at=(0, -0.16), front_size=0.11, back_size=0.25, sleeves=None):
    """A T-shirt or rash vest: prints on chest and back, darker neck and hems, coloured sleeves."""
    def pattern(t, rgb, out):
        p = t.pos
        for picture, at, size, forward in ((front, front_at, front_size, True), (back, back_at, back_size, False)):
            if picture is None:
                continue
            middle = (at[0], look.neck[1] + at[1])
            colour, much = decal(t, picture, middle, size, forward)
            rgb = mix(rgb, colour, much * 0.96)
            for dye in ('dye_a', 'dye_b'):
                out[dye] = out[dye] * (1 - much)
            out['rough'] = out['rough'] - 0.12 * much
        arm = step(0.35, 0.65, t.on_arm)
        if sleeves:
            rgb = mix(rgb, hexed(sleeves), arm)
            for dye in ('dye_a', 'dye_b'):
                out[dye] = out[dye] * (1 - arm)
        rgb = seam(out, rgb, t.rim - 0.016, 0.7)
        shoulder = look.arm[0][0] * 0.93 - np.abs(p[:, 0]) + 0.25 * (look.arm[0][1] - p[:, 1])
        rgb = seam(out, rgb, np.where(p[:, 1] > look.armpit, shoulder, 1))
        side = np.where(arm < 0.5, p[:, 2] - look.hip[2] - 0.015, 1)
        rgb = seam(out, rgb, np.where(p[:, 1] < look.armpit, side, 1), 0.8)
        if base_trim:
            ring = step(0.0155, 0.0145, t.rim) * (p[:, 1] > look.armpit + 0.05) * (np.abs(p[:, 0]) < look.arm[0][0] - 0.02)
            rgb = mix(rgb, hexed(base_trim), ring)
        return rgb
    return pattern


def shorts_print(look, trim, style='plain', flower='#ffffff', seed=4):
    """Board shorts: waistband with a cord, side panels, and a print."""
    def pattern(t, rgb, out):
        p = t.pos
        x = np.abs(p[:, 0])
        if style == 'flowers':
            petal, heart, which = flowers(p, t.normal, 0.135, seed)
            rgb = mix(rgb, mix(np.broadcast_to(hexed(flower), rgb.shape), rgb * 1.25, 0.35 * which), petal * 0.9)
            rgb = mix(rgb, hexed(trim), heart * 0.8)
        if style == 'stripes':
            for low, high in ((0.10, 0.045), (0.035, 0.022)):
                band = step(0.0015, -0.0015, np.abs(p[:, 1] - (look.crotch - low)) - high / 2)
                rgb = mix(rgb, hexed(trim), band)
                out['dye_a'] = out['dye_a'] * (1 - band)
                out['dye_b'] = out['dye_b'] * (1 - band)
        if style == 'panel':
            side = step(0.0, 0.003, x - (look.leg[0][0] + 0.052) - 0.10 * np.clip(look.crotch - p[:, 1], 0, 1) + 0.012 * np.sin(p[:, 1] * 28))
            rgb = mix(rgb, hexed(trim), side)
            out['dye_a'] = out['dye_a'] * (1 - side)
            out['dye_b'] = out['dye_b'] * (1 - side)
        rgb = seam(out, rgb, np.where(p[:, 1] < look.crotch + 0.05, t.rim - 0.017, 1), 0.65)
        band = p[:, 1] - (look.waist - 0.036)
        rgb = seam(out, rgb, band, 0.6)
        front = step(0.0, 0.4, t.normal[:, 2])
        rgb = seam(out, rgb, np.where((p[:, 1] < look.waist - 0.036) & (p[:, 1] > look.crotch + 0.02) & (front > 0), p[:, 0] - 0.004, 1), 0.6)
        # The cord in front.
        cord = front * step(0.0032, 0.0018, np.minimum(np.abs(p[:, 0] - 0.012 - 0.6 * (look.waist - 0.018 - p[:, 1])), np.abs(p[:, 0] + 0.012 + 0.5 * (look.waist - 0.018 - p[:, 1]))))
        cord = cord * (p[:, 1] < look.waist - 0.016) * (p[:, 1] > look.waist - 0.085)
        rgb = mix(rgb, np.array([0.95, 0.93, 0.88]), cord)
        out['height'] += cord * 0.002
        return rgb
    return pattern


def wetsuit(look, panel, line, chest_print=None, seed=3):
    """Neoprene: smooth, with panels, taped seams and knee pads."""
    def fabric(t):
        p = t.pos
        n = len(p)
        rgb = np.broadcast_to(hexed('#17191d'), (n, 3)).copy()
        out = dict(rough=np.full(n, 0.55), height=np.zeros(n), dye_a=np.zeros(n), dye_b=np.zeros(n))
        x = np.abs(p[:, 0])
        side = x - (0.105 + 0.028 * np.sin((p[:, 1] - look.hip[1]) * 9)) - 0.35 * np.clip(p[:, 1] - look.chest[1] - 0.02, 0, 1)
        torso = (t.on_arm < 0.5) & (p[:, 1] > look.crotch + 0.05)
        panel_ = np.where(torso, side, np.where(t.on_arm >= 0.5, 0.0, -1))
        arm_line = (p[:, 1] - look.arm[0][1]) * 0.9 + (x - look.arm[0][0]) * 0.8 + 0.018  # stripe along the top of the sleeve
        panel_ = np.where(t.on_arm >= 0.5, arm_line, panel_)
        coloured = step(-0.0008, 0.0008, panel_)
        rgb = mix(rgb, hexed(panel), coloured)
        out['dye_a'] = coloured.copy()
        edge = np.where(np.abs(panel_) < 0.05, panel_, 1)
        tape = step(0.0032, 0.0022, np.abs(edge))
        rgb = mix(rgb, hexed(line), tape * 0.85)
        out['dye_a'] *= 1 - tape
        out['height'] += 0.0006 * tape
        # Knees and shins are ribbed.
        knee = step(0.085, 0.07, np.linalg.norm((np.stack([x, p[:, 1], p[:, 2]], axis=1) - look.leg[1] - [0, -0.01, 0.03]) * [1.1, 0.72, 0.7], axis=1)) * (t.normal[:, 2] > 0)
        ribs = np.sin(p[:, 1] * 6.283 / 0.009)
        out['height'] += knee * ribs * 0.0004
        rgb = rgb * (1 - 0.25 * knee * (ribs < -0.3))[:, None]
        if chest_print is not None:
            colour, much = decal(t, chest_print, (0.055, look.chest[1] + 0.09), 0.06, True)
            rgb = mix(rgb, colour, much)
            out['dye_a'] *= 1 - much
        # Folds where neoprene bends: waist, armpits, behind the knees.
        fold = clouds(p, 0.05, seed, 2, stretch=(2.2, 0.55, 2.2))
        where = np.exp(-((p[:, 1] - look.waist - 0.02) / 0.06) ** 2) + np.exp(-((p[:, 1] - look.leg[1][1]) / 0.07) ** 2) * (t.normal[:, 2] < 0) + np.exp(-((p[:, 1] - look.armpit) / 0.05) ** 2) * step(0.09, 0.15, x)
        ridge = (1 - np.abs(fold)) ** 3
        out['height'] += 0.0022 * ridge * np.clip(where, 0, 1)
        rgb = rgb * (1 + 0.06 * clouds(p, 0.12, seed + 5, 3))[:, None]
        out['rgb'] = rgb
        return out
    return fabric


def lycra(colour, pattern=None, dye='a', rough=0.5, seed=2):
    """Swimwear: smooth, a soft sheen, no folds."""
    plain = cloth(colour, pattern, dye, rough, folds=0, seed=seed, fade=0.04)
    return plain


def straw(colour='#dcb877', band='#3a2a4a'):
    def fabric(t):
        p = t.pos
        turn = np.arctan2(p[:, 0], p[:, 2] - 0.04)
        r = np.linalg.norm(p[:, [0, 2]] - [0, 0.04], axis=1)
        a, b = np.sin(turn * 95), np.sin((r + p[:, 1]) * 6.283 / 0.0052)
        woven = a * b
        rgb = hexed(colour) * (0.86 + 0.14 * woven + 0.1 * clouds(p, 0.03, 6))[:, None]
        low = p[:, 1] - t.piece.extra['band']
        ribbon = step(0.0, 0.002, low) * step(0.026, 0.024, low) * (r < 0.108)
        rgb = mix(rgb, hexed(band), ribbon)
        return dict(rgb=rgb, rough=0.85 - 0.2 * ribbon, height=0.0005 * woven * (1 - ribbon))
    return fabric


def apron(look, colour='#6d2bd8', trim='#ffd21f'):
    """Painted over a T-shirt and trousers: a bib, two straps, and a full front below the waist."""
    def over(t, out):
        p, x = t.pos, np.abs(t.pos[:, 0])
        top = look.chest[1] + 0.055
        bib = np.minimum(0.105 + 0.5 * np.clip(look.waist + 0.10 - p[:, 1], 0, 1) - x, top - p[:, 1])
        strap = 0.011 - np.abs(x - 0.093 + 0.12 * np.clip(p[:, 1] - top, 0, 1))
        tie = 0.012 - np.abs(p[:, 1] - look.waist - 0.03)  # round the back
        inside = np.where(p[:, 1] > top - 0.004, strap, np.where(t.normal[:, 2] > -0.15, bib, tie))
        inside = np.where(t.on_arm < 0.5, inside, -1)
        on = step(-0.0008, 0.0008, inside)
        fabric = cloth(colour, rough=0.85, folds=0.5, seed=12)(t)
        rgb = mix(fabric['rgb'], hexed(trim), step(0.0065, 0.0058, np.abs(inside - 0.0095)) * (p[:, 1] < top - 0.003) * (t.normal[:, 2] > -0.15))
        for name in ('dye_a', 'dye_b'):
            out[name] = out.get(name, 0) * (1 - on)
        out['rgb'] = mix(out['rgb'] * (1 - 0.3 * np.exp(-np.clip(-inside, 0, 1) / 0.004))[:, None], rgb, on)
        out['height'] = out['height'] * (1 - on) + fabric['height'] * on + 0.0016 * step(-0.0015, 0.0015, inside)
        return out
    return over
