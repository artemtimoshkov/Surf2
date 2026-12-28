"""Reads the MakeHuman character data (CC0): the base body, its body shapes, and everything that fits on it.

The files are gzipped: the letters MHP1, a length, a JSON header, then plain arrays of numbers.
We only ever read numbers from them.
"""
import functools
import gzip
import json
import struct

import numpy as np

TYPES = {'Uint32Array': '<u4', 'Float32Array': '<f4', 'Uint8Array': 'u1', 'Uint16Array': '<u2',
         'Int16Array': '<i2', 'Int32Array': '<i4', 'Int8Array': 'i1'}


def load(path):
    data = open(path, 'rb').read()
    if data[:2] == b'\x1f\x8b':
        data = gzip.decompress(data)
    if data[:4] != b'MHP1':
        raise ValueError(f'{path} is not a pack')
    length = struct.unpack('<I', data[4:8])[0]
    header = json.loads(data[8:8 + length])
    start = (8 + length + 3) // 4 * 4
    arrays = {a['name']: np.frombuffer(data, TYPES[a['type']], a['length'], start + a['offset']) for a in header['arrays']}
    return header['meta'], arrays


def between(value, low, middle, high):
    """A slider from 0 to 1 as a mix of the three shapes it goes through."""
    if value < 0.5:
        return [(low, 1 - 2 * value), (middle, 2 * value)]
    return [(middle, 2 - 2 * value), (high, 2 * value - 1)]


class MakeHuman:
    def __init__(self, folder):
        self.folder = folder
        self.meta, self.base = load(f'{folder}/base.pack')
        target_meta, self.targets = load(f'{folder}/targets.pack')
        self.target_list = target_meta['targets']
        t = self.targets
        wide = lambda axis: ((t[f'{axis}hi'].astype(np.uint16) << 8) | t[f'{axis}lo']).astype(np.int16)
        self.moves = np.stack([wide('x'), wide('y'), wide('z')], axis=1)

    @functools.lru_cache(maxsize=None)
    def proxy(self, name):
        return load(f'{self.folder}/proxies/{name}.pack')

    def shape(self, person):
        """Corner positions (in metres) for one person. All sliders run from 0 to 1, `face` sliders from -1 to 1."""
        weights = {}

        def add(name, amount):
            if abs(amount) > 1e-4:
                weights[name] = weights.get(name, 0) + amount

        sex = [('female', 1 - person['male']), ('male', person['male'])]
        age = (person['age'] - 25) / 65  # 0 young, 1 old
        ages = [('young', 1 - age), ('old', age)]
        muscles = between(person['muscle'], 'minmuscle', 'averagemuscle', 'maxmuscle')
        sizes = between(person['weight'], 'minweight', 'averageweight', 'maxweight')
        height = person['height'] * 2 - 1
        ideal = person['proportions'] * 2 - 1
        for s, sw in sex:
            for a, aw in ages:
                for origin, ow in person['origin'].items():
                    add(f'macrodetails/{origin}-{s}-{a}', sw * aw * ow)
                for m, mw in muscles:
                    for w, ww in sizes:
                        both = sw * aw * mw * ww
                        add(f'macrodetails/universal-{s}-{a}-{m}-{w}', both)
                        add(f'macrodetails/height/{s}-{a}-{m}-{w}-{"max" if height > 0 else "min"}height', both * abs(height))
                        add(f'macrodetails/proportions/{s}-{a}-{m}-{w}-{"ideal" if ideal > 0 else "uncommon"}proportions', both * abs(ideal))
                        if s == 'female':
                            for c, cw in between(person.get('cup', 0.45), 'mincup', 'averagecup', 'maxcup'):
                                for f, fw in between(0.75, 'minfirmness', 'averagefirmness', 'maxfirmness'):
                                    if (c, f) != ('averagecup', 'averagefirmness'):
                                        add(f'breast/{s}-{a}-{m}-{w}-{c}-{f}', both * cw * fw)
        for origin, ow in person['origin'].items():
            unit = f'expression/units/{origin}'
            add(f'{unit}/mouth-corner-puller', person.get('smile', 0) * ow)
            for side in ('left', 'right'):  # a real smile reaches the eyes
                add(f'{unit}/eye-{side}-slit', person.get('smile', 0) * 0.25 * ow)
        for slider, amount in person.get('face', {}).items():
            self.add_slider(add, slider, amount)

        points = self.base['positions'].reshape(-1, 3).astype(np.float64).copy()
        for name, amount in weights.items():
            if name not in self.target_list:
                raise KeyError(f'no body shape called {name}')
            start, count, scale = self.target_list[name]
            index = np.cumsum(self.targets['idx'][start:start + count].astype(np.int64))
            # Each number is stored as the difference to the one before it, going round at 16 bits.
            move = np.cumsum(self.moves[start:start + count].astype(np.int64), axis=0).astype(np.int16)
            np.add.at(points, index, move * (scale * amount))
        points *= 0.1
        points[:, 1] -= points[self.body_corners(), 1].min()
        return points

    def add_slider(self, add, slider, amount):
        """`nose/nose-hump` finds the pair of shapes for less and for more. Sliders with sides move both."""
        opposites = [('decr', 'incr'), ('down', 'up'), ('in', 'out'), ('backward', 'forward'), ('concave', 'convex'), ('compress', 'uncompress')]
        for side in (['l-', 'r-'] if f'{slider.split("/")[0]}/l-{slider.split("/")[1]}-incr' in self.target_list
                     or any(f'{slider.split("/")[0]}/l-{slider.split("/")[1]}-{b}' in self.target_list for _, b in opposites) else ['']):
            group, name = slider.split('/')
            full = f'{group}/{side}{name}'
            if full in self.target_list:
                add(full, amount)
                continue
            for less, more in opposites:
                if f'{full}-{more}' in self.target_list:
                    add(f'{full}-{more if amount > 0 else less}', abs(amount))
                    break
            else:
                raise KeyError(f'no slider called {slider}')

    @functools.lru_cache(maxsize=None)
    def body_corners(self):
        return np.unique(self.base['faceVerts'])

    def joint(self, points, name):
        return points[self.meta['joints'][name]].mean(axis=0)

    def fit(self, name, points):
        """Put clothes, hair or eyes on a body: every corner hangs from three corners of the body."""
        meta, arrays = self.proxy(name)
        refs = arrays['refs'].reshape(-1, 3)
        weights = arrays['weights'].reshape(-1, 3)
        offsets = arrays['offsets'].reshape(-1, 3)
        size = np.array([abs(points[s[0]][axis] - points[s[1]][axis]) / s[2] if s else 0.1 for axis, s in enumerate(meta['scale'])])
        return (points[refs] * weights[..., None]).sum(axis=1) + offsets * size

    @staticmethod
    def triangles(arrays):
        """Faces with four corners become two triangles. Returns corner numbers and texture corner numbers."""
        verts, uvs = arrays['faceVerts'].astype(np.int64), arrays['faceUVs'].astype(np.int64)
        sizes = arrays.get('faceSizes')
        if sizes is None:
            sizes = np.full(len(verts) // 4, 4)
        sizes = sizes.astype(np.int64)
        start = np.concatenate([[0], np.cumsum(sizes)[:-1]])
        fan = [np.stack([start[sizes > k], start[sizes > k] + k - 1, start[sizes > k] + k], axis=1) for k in range(2, sizes.max())]
        corner = np.concatenate(fan)
        return verts[corner], uvs[corner]
