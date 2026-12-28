"""What everybody wears. One function per person: it returns the tight things, the loose things, the hair, and extras."""
from functools import reduce

import numpy as np
from PIL import Image

import wardrobe as w
from mesh import corner_normals, cut, islands
from paint import Picture, cloth, flowers, hair, hexed, mix, print_palms, print_sun_wave, spots, step
from wardrobe import Tight


def style_hair(mh, look, points, person, density=430, care=0.55, swing=0.0, strands=None, under=None):
    """Hair of the MakeHuman set, dyed. `swing` is how far down it is loose: 0 not at all.
    `under` is the height of a hat's band: no hair above it."""
    name, dark, light = person['hair']
    file = f'{mh.folder}/textures/hair_{name}.'
    if strands:
        picture = Picture(Image.new('RGB', (4, 4), '#808080'))
    else:
        picture = Picture(Image.open(file + 'png').convert('RGBA'), 2)
    piece = w.garment(mh, look, points, f'hair_{name}', lambda p: True, hair(picture, dark, light, person.get('streaks', 0.35), strands), None, density, care)
    piece.share = strands is None
    piece.rim = None
    if strands:
        fill_in(piece)
        comb(piece)
    if under:
        cut(piece, under - piece.points[:, 1])
    n = len(piece.points)
    head, loose = look.names.index('head'), look.names.index('hair')
    free = np.zeros(n)
    if swing:
        root = look.neck + [0, 0.13, -0.02]
        free = step(0.02, swing, root[1] - piece.points[:, 1] + 0.4 * np.maximum(0, root[2] - 0.08 - piece.points[:, 2]))
    piece.bones = np.tile([head, loose, 0, 0], (n, 1))
    piece.weights = np.stack([1 - free * 0.85, free * 0.85, 0 * free, 0 * free], axis=1)
    piece.extra['swing'] = 0.6 * free
    return piece


def fill_in(piece):
    """A few locks have no place in the source picture: all their corners lie on one spot. Give them one, as seen from behind."""
    def size(at, tris):
        a, b, c = (at[tris[:, i]] for i in range(3))
        return np.linalg.norm(np.cross(np.pad(b - a, ((0, 0), (0, 3 - at.shape[1]))), np.pad(c - a, ((0, 0), (0, 3 - at.shape[1])))), axis=1) / 2
    real, flat = size(piece.points, piece.tris), size(piece.uv, piece.uvtris)
    scale = np.sqrt(flat.sum() / real.sum())
    lost = flat < real * scale ** 2 * 0.01
    corners, index = np.unique(piece.tris[lost], return_inverse=True)
    piece.uvtris = piece.uvtris.copy()
    piece.uvtris[lost] = index.reshape(-1, 3) + len(piece.uv)
    piece.uv = np.concatenate([piece.uv, piece.points[corners][:, :2] * scale])


def comb(piece):
    """Turn the picture of every lock of hair so that the strands run along the lock."""
    lock, patch = islands(piece.tris, len(piece.points)), islands(piece.uvtris, len(piece.uv))
    corner, spot = piece.tris.ravel(), piece.uvtris.ravel()
    for k in np.unique(patch[spot]):
        mine = patch[spot] == k
        whole = piece.points[np.unique(corner[lock[corner] == lock[corner[mine][0]]])]
        along = np.linalg.svd(whole - whole.mean(axis=0), full_matrices=False)[2][0]
        uv, height = piece.uv[spot[mine]], piece.points[corner[mine]] @ along
        way = np.linalg.lstsq(uv - uv.mean(axis=0), height - height.mean(), rcond=None)[0]
        way = way / max(np.linalg.norm(way), 1e-9)
        own = np.unique(spot[mine])
        piece.uv[own] = piece.uv[own] @ np.array([[way[0], -way[1]], [way[1], way[0]]])


def wears(tight=(), loose=(), hair=None, more=(), covered=None):
    """`covered(points)`: skin that nobody can ever see, however thin the cloth on top of it is."""
    return dict(tight=list(tight), loose=list(loose), hair=hair, more=list(more), covered=covered)


def hem_swing(piece, top, bottom, much):
    """The lower, the looser."""
    piece.extra['swing'] = much * step(top, bottom, piece.points[:, 1])
    return piece


def you(mh, look, points, person):
    """Yellow rash vest, pink board shorts."""
    art = print_sun_wave(sun='#ff5a36', wave='#fffaf0', deep='#0d6f8a')
    shirt = w.tee(mh, look, points, cloth('#ffc814', w.tee_print('#e2540f', art, art, look, (0.075, -0.115), (0, -0.20), 0.062, 0.25), rough=0.72, seed=2, fade=0.05), loose=0.001)
    shorts = w.boardshorts(mh, look, points, cloth('#e8348b', w.shorts_print(look, '#ffd21f', 'flowers', '#ff9ccb'), rough=0.78, seed=5, fade=0.06), length=0.74, waist=-0.008)
    return wears(loose=[hem_swing(shirt, look.armpit, look.hip[1], 0.12), hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)], hair=style_hair(mh, look, points, person, density=900, swing=0.16, strands=(3.0, 330)))


def both(*covers):
    """A tight garment that is only where all of these say it is."""
    return lambda look, p, on_arm, on_leg: reduce(np.minimum, [cover(look, p, on_arm, on_leg) for cover in covers])


def ends(arm=None, leg=None):
    return lambda look, p, on_arm, on_leg: w.limb_end(look, p, on_arm, on_leg, arm, leg)


def neck(up=0.0, dip=0.0):
    return lambda look, p, on_arm, on_leg: np.where(on_arm > 0.4, w.BIG, w.neckline(look, p, up, dip))


def straps(**shape):
    return lambda look, p, on_arm, on_leg: np.where((on_arm > 0.6) | (p[:, 1] > look.neck[1] + 0.03), -1, w.tank(look, p, **shape))


def legs_free(rise=0.115):
    return lambda look, p, on_arm, on_leg: np.where(on_arm > 0.3, -1, w.leg_opening(look, p, rise))


def above(height):
    return lambda look, p, on_arm, on_leg: p[:, 1] - height(look)


def below(height):
    return lambda look, p, on_arm, on_leg: height(look) - p[:, 1]


def undyed(out, where):
    for dye in ('dye_a', 'dye_b'):
        out[dye] = out[dye] * (1 - where)


def side_panels(look, colour, stripe=None):
    """Swimwear with darker sides and sleeves, which makes a body look quick."""
    def pattern(t, rgb, out):
        x = np.abs(t.pos[:, 0])
        side = np.where(t.on_arm > 0.5, 0.02, x - 0.088 - 0.03 * np.sin((t.pos[:, 1] - look.waist) * 8))
        dark = step(-0.0008, 0.0008, side)
        undyed(out, dark)
        rgb = mix(rgb, hexed(colour), dark)
        if stripe:
            line = step(0.0045, 0.0037, np.abs(side)) * (t.on_arm < 0.5)
            undyed(out, line)
            rgb = mix(rgb, hexed(stripe), line)
        return rgb
    return pattern


def printed(look, flower, heart, size=0.10, seed=8):
    """Flowers all over."""
    def pattern(t, rgb, out):
        petal, middle, which = flowers(t.pos, t.normal, size, seed)
        undyed(out, petal * 0.9)
        rgb = mix(rgb, hexed(flower) * (0.85 + 0.15 * which)[:, None], petal * 0.9)
        return mix(rgb, hexed(heart), middle * 0.9)
    return pattern


def kai(mh, look, points, person):
    shorts = w.boardshorts(mh, look, points, cloth('#f4f4f4', w.shorts_print(look, '#fff3dc', 'stripes'), dye='a', rough=0.8, seed=7), length=0.8)
    return wears(loose=[hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)], hair=style_hair(mh, look, points, person))


def maya(mh, look, points, person):
    suit = Tight(both(ends(arm=1.93), neck(0.012), legs_free(0.10)), w.lycra('#f6f6f6', side_panels(look, '#1b2233', '#fff1d6')), iron=7)
    return wears(tight=[suit], hair=style_hair(mh, look, points, person, density=520))


def finn(mh, look, points, person):
    suit = Tight(both(ends(arm=1.92, leg=1.88), neck(0.03)), w.wetsuit(look, '#f4f4f4', '#f3e7cf', print_sun_wave('#f3e7cf', '#17191d', '#f3e7cf')), thickness=0.004)
    return wears(tight=[suit], hair=style_hair(mh, look, points, person))


def lani(mh, look, points, person):
    suit = Tight(both(ends(arm=0.62, leg=0.42), neck(0.025)), w.wetsuit(look, '#f4f4f4', '#ffd9e6', seed=6), thickness=0.0035, iron=6)
    return wears(tight=[suit], hair=style_hair(mh, look, points, person, swing=0.2))


def rosa(mh, look, points, person):
    vest = Tight(both(ends(arm=1.9), neck(0.018), above(lambda k: k.hip[1] - 0.03)), w.lycra('#f6f6f6', w.tee_print(None, look=look, sleeves='#243a5e')), iron=7)
    shorts = w.boardshorts(mh, look, points, cloth('#27406a', w.shorts_print(look, '#ffb45e', 'flowers', '#6fb7c9', seed=9), rough=0.8, seed=9), length=0.36, flare=0.012, waist=-0.006)
    return wears(tight=[vest], loose=[hem_swing(shorts, look.crotch, look.leg[1][1], 0.1)], hair=style_hair(mh, look, points, person))


def otto(mh, look, points, person):
    palms = print_palms('#23415c', '#ffb03a')
    shirt = w.tee(mh, look, points, cloth('#f4f4f4', w.tee_print(None, palms, palms, look, (0.07, -0.12), (0, -0.21), 0.07, 0.26), dye='a', rough=0.8, seed=3))
    shorts = w.boardshorts(mh, look, points, cloth('#f4f4f4', w.shorts_print(look, '#2b3550', 'panel'), dye='b', rough=0.85, seed=11), length=0.88, waist=-0.008)
    return wears(loose=[hem_swing(shirt, look.armpit, look.hip[1], 0.14), hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)], hair=style_hair(mh, look, points, person))


def henri(mh, look, points, person):
    """A sailor's shirt, sand-coloured shorts and a straw hat."""
    shirt = w.tee(mh, look, points, cloth('#f8f5ec', striped('#22355c', 0.042), rough=0.85, seed=31))
    shorts = w.boardshorts(mh, look, points, cloth('#f4f4f4', w.shorts_print(look, '#8f7b58'), dye='b', rough=0.9, seed=32), length=0.95, waist=-0.008)
    hat = w.straw_hat(mh, look, points, w.straw(band='#22355c'))
    band = hat.extra['band'] = hat.points[:, 1].min() + 0.032
    hat.care = 2.0
    return wears(loose=[hem_swing(shirt, look.armpit, look.hip[1], 0.14), hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)],
                 hair=style_hair(mh, look, points, person, under=band + 0.004), more=[hat])


def lars(mh, look, points, person):
    """A blazer and an open white shirt, and with it light trousers and bare feet: it is still a beach."""
    name = 'outfit_toigo_suit_with_dinner_jacket'
    size = lambda p: p.max(axis=0) - p.min(axis=0)
    bow = lambda p: p[:, 1].min() > look.armpit + 0.1 and size(p)[0] < 0.07
    trousers = lambda p: p[:, 1].max() < look.waist + 0.1 and size(p)[1] > 0.6
    shirt = lambda p: p[:, 1].min() > look.armpit - 0.1 and 0.12 < size(p)[0] < 0.3
    jacket = lambda p: not (bow(p) or trousers(p) or shirt(p))
    photo = Picture(Image.open(f'{mh.folder}/textures/{name}.jpg').convert('RGB'), 2)

    def lapels(t, rgb, out):
        """The lapels are black in the photograph and the rest is white."""
        return rgb * (1 - 0.3 * step(0.45, 0.25, photo(t.uv)[:, :3].mean(axis=1)))[:, None]
    coat = w.garment(mh, look, points, name, jacket, cloth('#2c4470', lapels, rough=0.88, seed=41, fade=0.04), None, density=460)
    # They lie on the coat, not in it.
    dark = np.zeros(len(coat.points))
    np.maximum.at(dark, coat.tris.ravel(), step(0.45, 0.25, photo(coat.uv[coat.uvtris.ravel()])[:, :3].mean(axis=1)))
    coat.points = coat.points + corner_normals(coat.points, coat.tris) * 0.004 * dark[:, None]
    white = w.garment(mh, look, points, name, shirt, cloth('#f7f5ef', rough=0.8, seed=42, fade=0.02), None, density=460)
    legs = w.garment(mh, look, points, name, trousers, cloth('#d9c6a2', rough=0.9, seed=43, fade=0.05), None, density=330)
    covered = lambda p: (p[:, 1] < look.neck[1] - 0.045) & (p[:, 1] > look.leg[2][1] + 0.05) & (np.abs(p[:, 0]) < look.arm[2][0] - 0.045)
    return wears(loose=[coat, white, legs], hair=style_hair(mh, look, points, person, density=900, strands=(3.0, 330)), covered=covered)


def lace(mh, fabric):
    """The dress keeps the holes of its lace."""
    holes = Picture(Image.open(f'{mh.folder}/textures/outfit_toigo_bodice_dress_with_lace_ruffle_skirt.png').convert('RGBA'), 2)

    def paint(t):
        out = fabric(t)
        out['alpha'] = holes(t.uv)[:, 3]
        return out
    return paint


def zoe(mh, look, points, person):
    gown = w.dress(mh, look, points, lace(mh, cloth('#f5f5f5', printed(look, '#fff6e2', '#ffb42e', 0.085), dye='a', rough=0.85, seed=13)))
    hat = w.straw_hat(mh, look, points, w.straw())
    band = hat.extra['band'] = hat.points[:, 1].min() + 0.032
    hat.care = 2.0
    return wears(loose=[hem_swing(gown, look.waist, look.leg[1][1], 0.5)], hair=style_hair(mh, look, points, person, swing=0.2, under=band + 0.004), more=[hat])


def sam(mh, look, points, person):
    palms = print_palms('#fff3dc', '#ff8a4c')
    shirt = w.tee(mh, look, points, cloth('#f4f4f4', w.tee_print('#fff3dc', palms, None, look, (0, -0.16), front_size=0.2), dye='a', rough=0.85, seed=14), loose=0.002)
    shorts = w.boardshorts(mh, look, points, cloth('#c9b48e', w.shorts_print(look, '#c9b48e'), rough=0.9, seed=15), length=0.86, waist=-0.008)
    return wears(loose=[hem_swing(shirt, look.armpit, look.hip[1], 0.16), hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)], hair=style_hair(mh, look, points, person))


def ines(mh, look, points, person):
    fabric = w.lycra('#f6f6f6', printed(look, '#fff1dc', '#ffb42e', 0.07, 5))
    return wears(tight=bikini(fabric), hair=style_hair(mh, look, points, person, swing=0.2), more=[w.sunglasses(look)])


def bikini(top, bottoms=None, halter=False, jewels=True):
    """Two pieces, and a thin gold chain."""
    where = lambda cover, off: lambda look, p, on_arm, on_leg: np.where(on_arm > off, -1, cover(look, p))
    chain = lambda t: dict(rgb=np.broadcast_to(hexed('#efbf55'), (len(t.pos), 3)), rough=np.full(len(t.pos), 0.3), height=np.zeros(len(t.pos)))
    return [
        Tight(where(lambda look, p: w.bikini_top(look, p, halter), 0.6), top, iron=6, hem=0.006),
        Tight(where(w.bikini_bottom, 0.3), bottoms or top, hem=0.007),
    ] + ([Tight(where(w.necklace, 0.4), chain, thickness=0, hem=1)] if jewels else [])


def striped(colour, wide=0.024):
    """Stripes from side to side."""
    def pattern(t, rgb, out):
        line = step(-0.06, 0.06, np.sin(t.pos[:, 1] * 6.283 / wide))
        undyed(out, line)
        return mix(rgb, hexed(colour), line)
    return pattern


def dotted(colour, size=0.026):
    def pattern(t, rgb, out):
        dots = spots(t.pos, size, 33, 0.3)
        undyed(out, dots)
        return mix(rgb, hexed(colour), dots)
    return pattern


def sofia(mh, look, points, person):
    """Long dark waves, big sunglasses, one bold colour."""
    return wears(tight=bikini(w.lycra('#f6f6f6', rough=0.42)), hair=style_hair(mh, look, points, person, density=520, swing=0.24), more=[w.sunglasses(look, '#3a1d12'), w.earrings(look, 0.02)])


def amara(mh, look, points, person):
    """Natural curls, gold hoops, and a long sarong."""
    wrap = w.sarong(mh, look, points, cloth('#f5f5f5', printed(look, '#ffe2a0', '#ffffff', 0.12, 21), dye='b', rough=0.8, seed=21))
    return wears(tight=bikini(w.lycra('#f6f6f6', rough=0.42), halter=True), loose=[hem_swing(wrap, look.hip[1], look.leg[1][1], 0.7)],
                 hair=style_hair(mh, look, points, person, swing=0.2), more=[w.earrings(look, 0.024)])


def freya(mh, look, points, person):
    """Long and blonde under a wide straw hat."""
    hat = w.straw_hat(mh, look, points, w.straw(band='#f4f0e6'), brim=1.7)
    band = hat.extra['band'] = hat.points[:, 1].min() + 0.032
    hat.care = 2.0
    return wears(tight=bikini(w.lycra('#f6f6f6', striped('#fff8ea'))), hair=style_hair(mh, look, points, person, density=520, swing=0.24, under=band + 0.004), more=[hat])


def mei(mh, look, points, person):
    """A sleek bob and polka dots."""
    return wears(tight=bikini(w.lycra('#f6f6f6', dotted('#fff8ea')), halter=True),
                 hair=style_hair(mh, look, points, person, swing=0.2), more=[w.earrings(look, 0.012)])


def yoga(mh, look, points, person, **top):
    """A sports top and long leggings with a high waist."""
    not_arms = lambda k, p, on_arm, on_leg: np.where(on_arm > 0.3, -1, w.BIG)
    bra = Tight(both(straps(**top), above(lambda k: k.chest[1] - 0.115)), w.lycra('#f6f6f6'), thickness=0.004, iron=12, hem=0.012, sand=0.022)
    leggings = Tight(both(ends(leg=1.86), below(lambda k: k.waist + 0.015), not_arms), w.lycra('#f6f6f6', dye='b', rough=0.6), thickness=0.003, iron=4, hem=0.014)
    return wears(tight=[bra, leggings], hair=style_hair(mh, look, points, person, density=520))


def asha(mh, look, points, person):
    return yoga(mh, look, points, person, scoop_front=0.085, scoop_back=0.12)


def nora(mh, look, points, person):
    return yoga(mh, look, points, person, scoop_front=0.1, scoop_back=0.1)


def luna(mh, look, points, person):
    return yoga(mh, look, points, person, scoop_front=0.09, scoop_back=0.13, strap_in=0.05)


def iris(mh, look, points, person):
    return yoga(mh, look, points, person, scoop_front=0.09, scoop_back=0.11)


def ravi(mh, look, points, person):
    shorts = w.boardshorts(mh, look, points, cloth('#f4f4f4', w.shorts_print(look, '#ffe9b8', 'flowers', '#ffffff', seed=12), dye='a', rough=0.8, seed=16), length=0.6)
    return wears(loose=[hem_swing(shorts, look.crotch, look.leg[1][1], 0.12)], hair=style_hair(mh, look, points, person))


def moana(mh, look, points, person):
    """She runs the Magic Shake shack: purple hair to match the drink."""
    shirt = w.tee(mh, look, points, cloth('#fff4e2', w.tee_print('#ff7a4c', look=look), rough=0.85, seed=17), female=True)
    shirt.extra['over'] = w.apron(look)
    shorts = w.boardshorts(mh, look, points, cloth('#3a5a80', w.shorts_print(look, '#3a5a80'), rough=0.9, seed=18), length=0.9)
    shorts.extra['over'] = w.apron(look)
    return wears(loose=[shirt, hem_swing(shorts, look.crotch, look.leg[1][1], 0.1)], hair=style_hair(mh, look, points, person, swing=0.2))


OUTFITS = dict(you=you, kai=kai, maya=maya, finn=finn, lani=lani, rosa=rosa, otto=otto, zoe=zoe, henri=henri, lars=lars, sam=sam, ines=ines, ravi=ravi, moana=moana,
               sofia=sofia, amara=amara, freya=freya, mei=mei, asha=asha, nora=nora, luna=luna, iris=iris)
