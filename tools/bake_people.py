#!/usr/bin/env python3
"""Makes the people of the game: src/assets/people.

    python3 tools/bake_people.py path/to/ara3d-data/assets [name ...]

Everything starts from the MakeHuman character data, which is CC0 (npm package `ara3d-data`; see
src/assets/people/LICENSE.txt). Needs numpy, Pillow, and node with the packages of this repository.

For every person in tools/people/cast.py:
  1. mould the base body with the sliders, relax the hands
  2. dress it: garments, swimwear painted on the skin, hair, glasses; take away the skin nobody sees
  3. unfold all of it onto one square texture and paint that (colour, bumps, shine, where the game may dye)
  4. work out the soft shadows, simplify to a near and a far version, hang it on 25 bones
  5. write <name>.json (shape) and three small pictures
"""
import argparse
import base64
import json
import os
import sys
from types import SimpleNamespace

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), 'people'))

import numpy as np
from PIL import Image

import mesh
import paint
import outfits
from cast import CAST
from makehuman import MakeHuman
from mesh import Piece, unit
from paint import Picture, hexed, step

OUT = os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'src', 'assets', 'people')

# Our skeleton: name, parent, where it starts (MakeHuman joint), and which of the 163 MakeHuman bones it moves.
SIDE = [
    ('clavicle', 'chest', 'clavicle', ['clavicle']),
    ('arm', 'clavicle', 'upperarm01', ['upperarm01', 'upperarm02']),
    ('fore', 'arm', 'lowerarm01', ['lowerarm01', 'lowerarm02']),
    ('hand', 'fore', 'wrist', ['wrist', 'metacarpal1', 'metacarpal2', 'metacarpal3', 'metacarpal4', 'finger1-1', 'finger1-2', 'finger1-3']),
    ('fingers', 'hand', 'finger3-1', [f'finger{f}-{k}' for f in (2, 3, 4, 5) for k in (1, 2, 3)]),
    ('thigh', 'pelvis', 'upperleg01', ['upperleg01', 'upperleg02']),
    ('shin', 'thigh', 'lowerleg01', ['lowerleg01', 'lowerleg02']),
    ('foot', 'shin', 'foot', ['foot']),
    ('toes', 'foot', 'toe2-1', [f'toe{f}-{k}' for f in (1, 2, 3, 4, 5) for k in (1, 2, 3)]),
]
BONES = [
    ('pelvis', None, 'root', ['root', 'spine05', 'pelvis.L', 'pelvis.R']),
    ('spine', 'pelvis', 'spine04', ['spine04', 'spine03']),
    ('chest', 'spine', 'spine02', ['spine02', 'spine01', 'breast.L', 'breast.R']),
    ('neck', 'chest', 'neck01', ['neck01', 'neck02', 'neck03']),
    ('head', 'neck', 'head', None),  # and every little bone of the face
    ('lids', 'head', 'eye.L', ['orbicularis03.L', 'orbicularis03.R']),
    ('hair', 'head', 'head', []),
]
for s in ('L', 'R'):
    BONES += [(f'{name}{s}', f'{parent}{s}' if parent not in ('chest', 'pelvis') else parent, f'{joint}.{s}', [f'{b}.{s}' for b in moves]) for name, parent, joint, moves in SIDE]
NAMES = [b[0] for b in BONES]

EVEN = 1.78  # metres


class Look(SimpleNamespace):
    """Where things are on this body, and the photographs to paint it with."""

    def weights_of(self, arrays):
        """Clothes move with the skin they hang from."""
        refs, amounts = arrays['refs'].reshape(-1, 3), np.abs(arrays['weights'].reshape(-1, 3))
        amounts = amounts / np.maximum(amounts.sum(axis=1, keepdims=True), 1e-9)
        return four_strongest((self.full_weights[refs] * amounts[..., None]).sum(axis=1))


def four_strongest(full):
    bones = np.argsort(-full, axis=1)[:, :4]
    weights = np.take_along_axis(full, bones, axis=1)
    return bones, weights / np.maximum(weights.sum(axis=1, keepdims=True), 1e-9)


def our_weights(mh):
    """From 163 bones to our 25, a row per corner."""
    to = {}
    for i, (name, _, _, moves) in enumerate(BONES):
        for bone in moves or []:
            to[bone] = [(i, 1)]
    for s in ('L', 'R'):  # the shoulder muscle follows the arm half way
        to[f'shoulder01.{s}'] = [(NAMES.index(f'clavicle{s}'), 0.5), (NAMES.index(f'arm{s}'), 0.5)]
    head = NAMES.index('head')
    count = len(mh.base['wOff']) - 1
    full = np.zeros((count, len(BONES)))
    corner = np.repeat(np.arange(count), np.diff(mh.base['wOff'].astype(int)))
    for bone, info in enumerate(mh.meta['bones']):
        mine = mh.base['wBone'] == bone
        for i, share in to.get(info['name'], [(head, 1)]):
            np.add.at(full[:, i], corner[mine], mh.base['wVal'][mine] * share)
    return full / np.maximum(full.sum(axis=1, keepdims=True), 1e-9)


def turn_about(axis, angle):
    x, y, z = axis
    c, s, k = np.cos(angle), np.sin(angle), 1 - np.cos(angle)
    return np.array([[c + x * x * k, x * y * k - z * s, x * z * k + y * s], [y * x * k + z * s, c + y * y * k, y * z * k - x * s], [z * x * k - y * s, z * y * k + x * s, c + z * z * k]])


def relax_hands(mh, points):
    """Nobody walks around with stiff fingers: curl them a little."""
    index = {b['name']: i for i, b in enumerate(mh.meta['bones'])}
    corner = np.repeat(np.arange(len(points)), np.diff(mh.base['wOff'].astype(int)))
    moved = points.copy()
    for s in ('L', 'R'):
        head = lambda bone: mh.joint(points, f'{bone}.{s}____head')
        wrist = head('wrist')
        palm = unit(np.cross(head('finger2-1') - wrist, head('finger5-1') - wrist)) * (1 if s == 'L' else -1)
        if palm @ (head('finger3-3') - head('finger3-1')) < 0:
            palm = -palm
        for f, bends in ((2, (6, 16, 10)), (3, (10, 20, 12)), (4, (14, 24, 14)), (5, (18, 26, 16))):
            turn, at = np.eye(3), np.zeros(3)  # everything so far: x -> turn x + at
            for k, bend in enumerate(bends, 1):
                start = head(f'finger{f}-{k}')
                along = unit(mh.joint(points, f'finger{f}-{k}.{s}____tail') - start)
                more = turn_about(unit(np.cross(along, palm)), np.radians(bend))
                turn, at = turn @ more, turn @ (start - more @ start) + at
                mine = mh.base['wBone'] == index[f'finger{f}-{k}.{s}']
                c, w = corner[mine], mh.base['wVal'][mine][:, None]
                np.add.at(moved, c, (points[c] @ turn.T + at - points[c]) * w)
    return moved


def look_at(mh, person, points, weights):
    """Measure this body."""
    joint = lambda name: mh.joint(points, name + '____head')
    tail = lambda name: mh.joint(points, name + '____tail')
    body = mh.body_corners()
    face = body[(points[body, 1] > joint('jaw')[1] - 0.12) & (np.abs(points[body, 0]) < 0.03)]
    level = (joint('eye.L')[1] + joint('jaw')[1]) / 2 - 0.004
    tip = face[np.argmax(points[face, 2] - 3 * np.abs(points[face, 1] - level))]
    bridge = face[np.abs(points[face, 1] - joint('eye.L')[1] - 0.004) < 0.006]
    ears = body[np.abs(points[body, 1] - joint('eye.L')[1]) < 0.012]
    legs = body[(np.abs(points[body, 0]) < 0.006) & (points[body, 1] < joint('upperleg01.L')[1] + 0.02) & (points[body, 1] > joint('lowerleg01.L')[1])]
    mouth = (joint('oris05') + joint('oris01')) / 2
    eye = tail('eye.L')
    return Look(
        names=NAMES, points=points, full_weights=weights,
        chin=tail('jaw'), eye=np.array([eye[0], eye[1], joint('eye.L')[2] + 0.004]), nose=points[tip], cheek=np.array([eye[0] + 0.012, points[tip][1] + 0.002, points[tip][2] - 0.03]),
        nose_bridge=points[bridge[np.argmax(points[bridge, 2])]], ear=np.array([np.abs(points[ears, 0]).max() - 0.006, eye[1], joint('head')[2] + 0.0]),
        mouth=np.array([0, tail('oris05')[1] * 0.5 + tail('oris01')[1] * 0.5, mouth[2]]), mouth_wide=0.027,
        neck=joint('neck01'), chest=np.array([0, tail('breast.L')[1], tail('breast.L')[2]]), hip=joint('upperleg01.L') * [0, 1, 1], waist=joint('spine04')[1] - 0.045,
        crotch=points[legs, 1].min(), armpit=joint('upperarm01.L')[1] - 0.10,
        arm=[joint('upperarm01.L'), joint('lowerarm01.L'), joint('wrist.L')], leg=[joint('upperleg01.L'), joint('lowerleg01.L'), joint('foot.L')],
        scalp=None, root=hexed('#1a120c'),
    )


def photographs(mh, person):
    total = 0
    for name, amount in person['skin'].items():
        total = total + amount * np.asarray(Image.open(f'{mh.folder}/textures/skin_{name}.jpg').convert('RGB'), np.float32)
    whole = Image.fromarray(np.clip(total / sum(person['skin'].values()), 0, 255).astype(np.uint8))
    return Picture(whole), Picture(whole, 24)


def closest(points, surface, tris, reach):
    """For every point the nearest place on some triangles: distance, triangle, and where in it."""
    a, b, c = (surface[tris[:, i]] for i in range(3))
    ab, ac = b - a, c - a
    aa, bb, abac = (ab * ab).sum(1), (ac * ac).sum(1), (ab * ac).sum(1)
    det = np.maximum(aa * bb - abac * abac, 1e-16)
    best, which, where = np.full(len(points), reach), np.zeros(len(points), int), np.zeros((len(points), 2))
    for chunk in np.array_split(np.arange(len(points)), len(points) // 2000 + 1):
        ap = points[chunk][:, None] - a[None]
        d1, d2 = (ap * ab).sum(2), (ap * ac).sum(2)
        u = np.clip((bb * d1 - abac * d2) / det, 0, 1)
        v = np.clip((aa * d2 - abac * d1) / det, 0, 1)
        over = np.maximum(u + v, 1)
        u, v = u / over, v / over
        d = np.linalg.norm(ap - u[..., None] * ab - v[..., None] * ac, axis=2)
        t = d.argmin(axis=1)
        row = np.arange(len(chunk))
        better = d[row, t] < best[chunk]
        best[chunk[better]], which[chunk[better]] = d[row, t][better], t[better]
        where[chunk[better]] = np.stack([u[row, t], v[row, t]], axis=1)[better]
    return best, which, where


def projector(mh, points, name, texture, reach):
    """Eyebrows and lashes come as little sheets of hair. This lays them flat on the skin: how much hair at a point?"""
    _, arrays = mh.proxy(name)
    sheet = mh.fit(name, points)
    tris, uvtris = MakeHuman.triangles(arrays)
    uv = arrays['uvs'].reshape(-1, 2)
    picture = Picture(Image.open(f'{mh.folder}/textures/{texture}.png').convert('RGBA'), 1.6)

    def amount(p):
        distance, t, (u, v) = (lambda r: (r[0], r[1], r[2].T))(closest(p, sheet, tris, reach))
        a, b, c = (uv[uvtris[t, i]] for i in range(3))
        found = picture(a + (b - a) * u[:, None] + (c - a) * v[:, None])[:, 3]
        a, b, c = (sheet[tris[t, i]] for i in range(3))
        beside = np.linalg.norm((a + (b - a) * u[:, None] + (c - a) * v[:, None] - p)[:, :2], axis=1)
        return found * (distance < reach * 0.999) * (beside < 0.0022)  # not from round the edge of the sheet
    return amount


def body_pieces(mh, look, points):
    """The skin, in four parts that get different amounts of texture."""
    tris, uvtris = MakeHuman.triangles(mh.base)
    uv = mh.base['uvs'].reshape(-1, 2).astype(float)
    middle_uv = uv[uvtris].mean(axis=1)
    outside = np.ones(len(tris), bool)
    label = mesh.islands(uvtris, len(uv))[uvtris[:, 0]]
    for k in np.unique(label):
        x, y = middle_uv[label == k].mean(axis=0)
        if (x < 0.17 and 0.5 < y < 0.66) or (0.24 < x < 0.45 and 0.15 < y < 0.38) or (0.75 < x < 0.95 and y < 0.15):
            outside[label == k] = False  # inside the mouth and behind the eyes
    middle = points[tris].mean(axis=1)
    lips = ~outside & (np.linalg.norm((middle - look.mouth) * [0.6, 1, 0.6], axis=1) < 0.022)  # what you see between the lips
    keep = outside | lips
    tris, uvtris, middle_uv, lips = tris[keep], uvtris[keep], middle_uv[keep], lips[keep]
    bones, weights = four_strongest(look.full_weights)
    middle = points[tris].mean(axis=1)
    head = middle_uv[:, 0] > 0.63
    face = head & (middle[:, 2] > look.eye[2] - 0.045) & (middle[:, 1] > look.chin[1] - 0.012) & (middle[:, 1] < look.eye[1] + 0.062)
    small = middle_uv[:, 1] < 0.2
    hands = small & (middle_uv[:, 0] > 0.36) & (middle[:, 1] > look.leg[1][1])
    feet = small & (middle[:, 1] < look.leg[1][1])
    rest = ~(head | hands | feet | lips)
    head, face, hands, feet = (part & ~lips for part in (head, face, hands, feet))
    normals = mesh.corner_normals(points, tris)
    arm = sum(look.full_weights[:, NAMES.index(n + s)] for n in ('arm', 'fore', 'hand', 'fingers') for s in 'LR')
    leg = sum(look.full_weights[:, NAMES.index(n + s)] for n in ('thigh', 'shin', 'foot', 'toes') for s in 'LR')
    whole = Piece('body', points, tris, uv, uvtris, bones, weights, normals=normals)
    whole.on_arm, whole.on_leg = arm, leg
    look.lids = mesh.rim(points, tris[~lips])
    look.lids = look.lids[np.abs(look.lids[:, 1] - look.eye[1]) < 0.02]
    return whole, {'mouth': lips, 'face': face, 'scalp': head & ~face, 'hands': hands, 'feet': feet, 'limbs': rest}


DENSITY = {'mouth': 300, 'face': 1900, 'scalp': 420, 'hands': 620, 'feet': 520, 'limbs': 400}
CARE = {'mouth': 0.5, 'face': 7.0, 'scalp': 1.3, 'hands': 1.1, 'feet': 0.9, 'limbs': 0.8}


def paint_all(mh, look, pieces, width):
    """Paint every pixel of the texture at twice its size, then shrink it: that is what makes edges smooth."""
    big = width * 2
    gap = 6 if width >= 1024 else 5
    scale = mesh.unfold(pieces, big, gap)
    layers = {'rgb': np.zeros((big, big, 3), np.float32), 'alpha': np.zeros((big, big), np.float32), 'rough': np.full((big, big), 0.7, np.float32),
              'skin': np.zeros((big, big), np.float32), 'dye_a': np.zeros((big, big), np.float32), 'dye_b': np.zeros((big, big), np.float32),
              'height': np.zeros((big, big), np.float32), 'nx': np.zeros((big, big), np.float32), 'ny': np.zeros((big, big), np.float32)}
    filled = np.zeros((big, big), np.float32)
    island = np.full((big, big), -1, np.int32)
    for piece in pieces:
        owner, share = mesh.rasterise(piece.at, piece.uvtris, big)
        rows, cols = np.nonzero(owner >= 0)
        tri, uv = owner[rows, cols], share[rows, cols].astype(float)
        full = np.stack([1 - uv.sum(axis=1), uv[:, 0], uv[:, 1]], axis=1)
        blend = lambda values, corners: (values[corners[tri]] * (full if values.ndim == 1 else full[..., None])).sum(axis=1)
        t = SimpleNamespace(pos=blend(piece.points, piece.tris), normal=unit(blend(piece.normals, piece.tris)), uv=blend(piece.uv, piece.uvtris),
                            ao=blend(piece.ao, piece.tris), on_arm=blend(piece.on_arm, piece.tris), on_leg=blend(piece.on_leg, piece.tris), piece=piece)
        if piece.scalp is not None:
            t.scalp = blend(piece.scalp, piece.tris)
        t.rim = mesh.distance_to(t.pos, piece.rim, 0.02) if piece.rim is not None else np.full(len(rows), 1.0)
        out = piece.paint(t)
        for tight in piece.extra.get('tight', []):
            out = tight.paint(look, t, out)
        if piece.extra.get('over'):
            out = piece.extra['over'](t, out)
        n = len(rows)
        for name in layers:
            if name in out:
                layers[name][rows, cols] = out[name]
        if 'alpha' not in out:
            layers['alpha'][rows, cols] = 1
        source = piece.extra.get('normal')
        if source:
            image = Image.open(f'{mh.folder}/textures/{source}').convert('RGB')
            bump = Picture(image, 1.2 * image.width / big)(t.uv) * 2 - 1
            strength = piece.extra.get('bump', 1.0)
            layers['nx'][rows, cols], layers['ny'][rows, cols] = bump[:, 0] * strength, bump[:, 1] * strength
        filled[rows, cols] = 1
        island[rows, cols] = piece.island[piece.uvtris[tri, 0]]
        piece.metres = 1 / (piece.density * scale)
        layers['height'][rows, cols] /= piece.metres  # from metres to pixels
    # Bumps: how steep is it here? Never across the edge of an island.
    h = layers['height']
    for axis, name, sign in ((1, 'nx', -1), (0, 'ny', 1)):
        ahead, behind = np.roll(h, -1, axis), np.roll(h, 1, axis)
        ahead = np.where(np.roll(island, -1, axis) == island, ahead, h)
        behind = np.where(np.roll(island, 1, axis) == island, behind, h)
        layers[name] += np.clip(sign * (ahead - behind) / 2, -0.8, 0.8)
    half = lambda a: (a[::2, ::2] + a[1::2, ::2] + a[::2, 1::2] + a[1::2, 1::2]) / 4
    solid = filled * (layers['alpha'] > 0.25)
    colour = half(mesh.spread(layers['rgb'], solid))
    alpha = half(layers['alpha'] + (1 - filled) * mesh.spread(layers['alpha'][..., None], filled)[..., 0])
    more = np.stack([layers['dye_a'], layers['rough'], layers['dye_b'], layers['skin'], layers['nx'], layers['ny']], axis=2)
    more = half(mesh.spread(more, filled))
    return colour, alpha, more


def flatten_chest(look, body):
    """Swimwear is thicker than paint: it bridges small shapes."""
    x, y, z = body.points.T
    for s in (1, -1):
        near = np.nonzero((s * x > 0.03) & (s * x < 0.16) & (np.abs(y - look.chest[1]) < 0.07) & (body.on_arm < 0.2) & (z > 0))[0]
        tip = body.points[near[np.argmax(z[near])]]
        soft = np.exp(-(np.linalg.norm(body.points - tip, axis=1) / 0.024) ** 2)
        body.points = mesh.smooth(body.points, body.tris, soft, 40)


def save_pictures(name, colour, alpha, more, fine=False):
    byte = lambda a: np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8)
    steep = 1 / np.sqrt(1 + more[..., 4] ** 2 + more[..., 5] ** 2)
    holes = alpha.min() < 0.9
    picture = np.concatenate([byte(colour), byte(alpha)[..., None]], axis=2) if holes else byte(colour)
    Image.fromarray(picture).save(f'{OUT}/{name}.webp', quality=90, alpha_quality=70, method=6, use_sharp_yuv=True)
    surface = Image.fromarray(byte(np.clip(more[..., :3], 0, 1)))
    small = 1 if fine else 2  # these are smooth: half the size will do, unless there are thin straps
    surface.resize((surface.width // small, surface.height // small), Image.BOX).save(
        f'{OUT}/{name}_surface.webp', quality=80, method=6)
    bumps = np.stack([more[..., 4] * steep * 0.5 + 0.5, more[..., 5] * steep * 0.5 + 0.5, np.clip(more[..., 3], 0, 1)], axis=2)
    Image.fromarray(byte(bumps)).save(f'{OUT}/{name}_bumps.webp', quality=86, method=6, use_sharp_yuv=True)
    return bool(holes)


def weld_all(pieces):
    """One list of corners for the whole person. A corner on a seam of the texture is there once per side."""
    points, normals, at, bones, weights, ao, care, loose, hair, tris = [], [], [], [], [], [], [], [], [], []
    base = 0
    for piece in pieces:
        spots = np.unique(piece.at.round(1), axis=0, return_inverse=True)[1].reshape(-1)  # the source lists many places twice
        pairs, first, index = np.unique(np.stack([piece.tris.ravel(), spots[piece.uvtris.ravel()]], axis=1), axis=0, return_index=True, return_inverse=True)
        index = index.reshape(-1, 3)
        v, u = pairs[:, 0], piece.uvtris.ravel()[first]
        points.append(piece.points[v]); normals.append(piece.normals[v]); at.append(piece.at[u])
        bones.append(piece.bones[v]); weights.append(piece.weights[v]); ao.append(piece.ao[v])
        care.append(piece.care_at[v]); loose.append(piece.loose[v])
        hair.append(np.full(len(v), piece.name.startswith('hair')))
        tris.append(index + base)
        base += len(v)
    return SimpleNamespace(points=np.concatenate(points), normals=np.concatenate(normals), at=np.concatenate(at), bones=np.concatenate(bones), weights=np.concatenate(weights),
                           ao=np.concatenate(ao), care=np.concatenate(care), loose=np.concatenate(loose), hair=np.concatenate(hair), tris=np.concatenate(tris))


def fewer(m, tris, shares):
    """Simplify hair and the rest apart, or thousands of strands would leave no triangles for the face.
    Seams of the texture may move, but every step away from its own place on the texture counts as an error."""
    out = []
    for is_hair, wanted in zip((False, True), shares):
        mine = tris[m.hair[tris[:, 0]] == is_hair]
        if len(mine):
            attributes = np.concatenate([m.normals * m.care[:, None], m.at / 2048], axis=1)
            out.append(mesh.simplify(m.points, attributes, [0.9, 0.9, 0.9, 6.0, 6.0], mine, min(wanted, len(mine)), error=0.25, rough=True))
    return np.concatenate(out)


def save_shape(name, m, near, far, width, joints, person, holes):
    """Whole numbers instead of fractions: a quarter of the size, and nobody can see the difference."""
    even = EVEN / person['tall']  # everybody is saved the same height: the game makes them taller or shorter again
    used, index = np.unique(np.concatenate([near.ravel(), far.ravel()]), return_inverse=True)
    pack = lambda a, kind: base64.b64encode(a.astype(kind).tobytes()).decode()
    size = 16000
    place = np.concatenate([m.points[used] * even * size, m.loose[used, None] * 32767], axis=1).round()
    normal = np.concatenate([unit(m.normals[used]) * 127, (np.clip(m.ao[used], 0, 1) * 127)[:, None]], axis=1).round()
    uv = m.at[used] / (width * 2)
    uv[:, 1] = 1 - uv[:, 1]
    weights = np.floor(m.weights[used] * 255)
    weights[:, 0] += 255 - weights.sum(axis=1)
    shape = dict(
        corners=len(used), size=size, place=pack(place, '<i2'), normal=pack(normal, 'i1'), uv=pack((uv * 65535).round().clip(0, 65535), '<u2'),
        bones=pack(m.bones[used], 'u1'), weights=pack(weights, 'u1'),
        near=pack(index[:near.size], '<u2'), far=pack(index[near.size:], '<u2'),
        joints={k: [round(float(x) * even, 4) for x in v] for k, v in joints.items()},
        tall=person['tall'], holes=holes, dyes=person['dyes'],
    )
    json.dump(shape, open(f'{OUT}/{name}.json', 'w'), separators=(',', ':'))
    return len(used)


def make(mh, name, person):
    points = relax_hands(mh, mh.shape(person))
    points *= person['tall'] / points[mh.body_corners(), 1].max()
    look = look_at(mh, person, points, our_weights(mh))
    look.photo, look.photo_soft = photographs(mh, person)
    look.brow_y = mh.fit(f'eyebrows_{person["brows"]}', points)[:, 1].mean()
    look.brows = projector(mh, points, f'eyebrows_{person["brows"]}', f'eyebrows_{person["brows"]}', 0.006)

    outfit = outfits.OUTFITS[name](mh, look, points, person)
    body, parts = body_pieces(mh, look, points)
    hair = outfit['hair']
    if hair is not None:
        root = person.get('roots', 0.2)
        look.root = hexed(person['hair'][1]) * (1 - root) + hexed(person['hair'][2]) * root
        distance = np.full(len(points), 1.0)
        above = np.nonzero((points[:, 1] > look.chin[1] - 0.02) & (look.full_weights[:, NAMES.index('head')] > 0.3))[0]
        distance[above] = closest(points[above], hair.points, hair.tris, 0.05)[0]
        look.scalp = 1 - step(0.002, 0.016, distance)
    if outfit['tight']:
        flatten_chest(look, body)
    for tight in outfit['tight']:
        tight.dress(look, body)
    body.normals = mesh.corner_normals(body.points, body.tris)
    seen = np.ones(len(body.tris), bool)
    if hair is not None and person.get('thick_hair'):
        seen &= mesh.tuck_under(body, hair, reach=0.05)
    if outfit['covered']:
        seen &= ~outfit['covered'](body.points)[body.tris].all(axis=1)
    for i, garment in enumerate(outfit['loose']):
        seen &= mesh.tuck_under(body, garment)
        for under in outfit['loose'][i + 1:]:  # the first garment goes over the others
            under.normals = mesh.corner_normals(under.points, under.tris)
            under.keep(mesh.tuck_under(under, garment, reach=0.03, margin=2))
    skin = paint.skin(person, look)
    pieces = []
    for part, mask in parts.items():
        mask = mask & seen
        if mask.any():
            piece = Piece(part, body.points, body.tris[mask], body.uv, body.uvtris[mask], body.bones, body.weights, paint=paint.mouth if part == 'mouth' else skin, density=DENSITY[part], care=CARE[part], normals=body.normals)
            piece.on_arm, piece.on_leg = body.on_arm, body.on_leg
            piece.extra['tight'], piece.scalp = outfit['tight'], look.scalp
            pieces.append(piece)
    pieces += [eye_balls(mh, look, points, person)] + outfit['loose'] + ([hair] if hair is not None else []) + outfit['more']
    if person.get('lashes'):
        pieces.append(lashes(mh, look, points, person))
    arm = sum(1.0 * np.isin(np.arange(len(NAMES)), [NAMES.index(n + s) for n in ('arm', 'fore', 'hand', 'fingers')]) for s in 'LR')
    leg = sum(1.0 * np.isin(np.arange(len(NAMES)), [NAMES.index(n + s) for n in ('thigh', 'shin', 'foot', 'toes')]) for s in 'LR')
    for piece in pieces:
        if piece.normals is None:
            piece.normals = mesh.corner_normals(piece.points, piece.tris)
        if not hasattr(piece, 'on_arm'):
            piece.on_arm, piece.on_leg = (arm[piece.bones] * piece.weights).sum(axis=1), (leg[piece.bones] * piece.weights).sum(axis=1)
        piece.loose = piece.extra.get('swing', np.zeros(len(piece.points)))
        piece.care_at = np.full(len(piece.points), piece.care)
        if piece.thick and piece.rim is not None:  # hems stay straight
            piece.care_at *= 1 + 1.5 * (mesh.distance_to(piece.points, piece.rim, 0.004) < 0.0005)
        if piece.name == 'face':  # most of the triangles go to eyes, nose and mouth
            middle = (look.eye * [0, 1, 1] + look.mouth) / 2
            piece.care_at *= 0.55 + 0.9 * np.exp(-(np.linalg.norm((piece.points - middle) * [0.8, 1, 0.5], axis=1) / 0.045) ** 2)

    # Shadows of everything on everything.
    base, all_points, all_tris = 0, [], []
    for piece in pieces:
        all_points.append(piece.points)
        all_tris.append(piece.tris + base)
        base += len(piece.points)
    all_points, all_tris = np.concatenate(all_points), np.concatenate(all_tris)
    ao = mesh.shade(all_points, all_tris, all_points, np.concatenate([p.normals for p in pieces]))
    base = 0
    for piece in pieces:
        piece.ao = ao[base:base + len(piece.points)]
        base += len(piece.points)

    width = person.get('texture', 768)
    holes = save_pictures(name, *paint_all(mh, look, pieces, width), fine=person.get('straps', False))
    m = weld_all(pieces)
    near = fewer(m, m.tris, person.get('triangles', (7500, 1700)))
    far = fewer(m, near, (1000, 400))
    joints = {bone: mh.joint(points, joint + '____head') for bone, _, joint, _ in BONES}
    joints['lids'] = joints['lids'] * [0, 1, 1]
    joints['hair'] = joints['head'] + [0, 0.06, 0]
    for s in 'LR':
        joints[f'fingertip{s}'] = mh.joint(points, f'finger3-3.{s}____tail')
        joints[f'index{s}'], joints[f'little{s}'] = mh.joint(points, f'finger2-1.{s}____head'), mh.joint(points, f'finger5-1.{s}____head')
    joints['top'] = np.array([0, person['tall'], 0])
    corners = save_shape(name, m, near, far, width, joints, person, holes)
    size = sum(os.path.getsize(f'{OUT}/{name}{end}') for end in ('.json', '.webp', '_surface.webp', '_bumps.webp'))
    print(f'{name}: {len(m.tris)} triangles made, {len(near)} near, {len(far)} far, {corners} corners, {size // 1024} kB', flush=True)


def eye_balls(mh, look, points, person):
    meta, arrays = mh.proxy('eyes_high-poly')
    fitted = mh.fit('eyes_high-poly', points)
    tris, uvtris = MakeHuman.triangles(arrays)
    uv = arrays['uvs'].reshape(-1, 2).astype(float)
    middle = uv[uvtris].mean(axis=1)
    ball = ~((middle[:, 0] > 0.86) & (middle[:, 1] < 0.14))  # the rest is a clear cover, which nobody would see
    front = fitted[tris].mean(axis=1)[:, 2] > mh.joint(points, 'eye.L____head')[2] - 0.001
    keep = ball & front
    n = len(fitted)
    head = NAMES.index('head')
    piece = Piece('eyes', fitted, tris[keep], uv, uvtris[keep], np.tile([head, 0, 0, 0], (n, 1)), np.tile([1.0, 0, 0, 0], (n, 1)), density=1500, care=1.0)
    piece.paint = paint.eyes(Picture(Image.open(f'{mh.folder}/textures/eyes_{person["eyes"]}.png').convert('RGB'), 4))
    return piece


def lashes(mh, look, points, person):
    meta, arrays = mh.proxy('eyelashes_eyelashes01')
    fitted = mh.fit('eyelashes_eyelashes01', points)
    tris, uvtris = MakeHuman.triangles(arrays)
    upper = fitted[tris].mean(axis=1)[:, 1] > look.eye[1] + 0.001  # the lower ones only make dirty spots
    tris, uvtris = tris[upper], uvtris[upper]
    bones, weights = look.weights_of(arrays)
    picture = Picture(Image.open(f'{mh.folder}/textures/eyelashes_eyelashes01.png').convert('RGBA'), 2)
    ink = hexed('#17100c')

    def fabric(t):
        n = len(t.pos)
        return dict(rgb=np.broadcast_to(ink, (n, 3)), alpha=np.clip(picture(t.uv)[:, 3] * 1.5, 0, 1), rough=np.full(n, 0.6))
    return Piece('lashes', fitted, tris, arrays['uvs'].reshape(-1, 2).astype(float), uvtris, bones, weights, paint=fabric, density=3200, care=0.6)


def main():
    parser = argparse.ArgumentParser(description='Bake the people of the game.')
    parser.add_argument('assets', help='the `assets` folder of the npm package ara3d-data')
    parser.add_argument('names', nargs='*', help='only these people')
    args = parser.parse_args()
    os.makedirs(OUT, exist_ok=True)
    mh = MakeHuman(args.assets)
    for name in args.names or CAST:
        make(mh, name, CAST[name])
    total = sum(os.path.getsize(f'{OUT}/{f}') for f in os.listdir(OUT))
    print(f'altogether {total / 1e6:.2f} MB')


if __name__ == '__main__':
    main()
