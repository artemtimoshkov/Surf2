"""Who is who. Every number here is a slider of the MakeHuman body: play with them and bake again.

`face` sliders run from -1 to 1 and are named after the shapes in the MakeHuman data. `skin` mixes several
photographed skins. None of these people exist.
"""

CAST = {
    'you': dict(
        male=1, age=25, muscle=0.66, weight=0.44, height=0.5, proportions=0.85, origin={'caucasian': 0.7, 'asian': 0.3},
        skin={'young_caucasian_male': 0.65, 'young_asian_male': 0.35}, tan='#f3c9a4',
        face={'head/head-oval': 0.3, 'head/head-rectangular': 0.25, 'chin/chin-width': 0.25, 'chin/chin-prominent': 0.25, 'nose/nose-scale-vert': -0.15,
              'nose/nose-width2': -0.2, 'nose/nose-hump': 0.15, 'mouth/mouth-scale-horiz': 0.3, 'eyes/eye-scale': 0.15, 'cheek/cheek-bones': 0.3,
              'mouth/mouth-angles': 0.24, 'eyebrows/eyebrows-angle': 0.35},
        eyes='brownlight', brows='eyebrow001', brow_color='#3d2614', smile=0.25, tall=1.78, hair=('culturalibre_hair_05', '#2c190d', '#b98149'), streaks=0.7,
        thick_hair=True, texture=1024, triangles=(8500, 4500), lashes=True, dyes=['#ffffff', '#ffffff']),
    'kai': dict(
        male=1, age=30, muscle=0.8, weight=0.5, height=0.55, proportions=0.9, origin={'asian': 0.45, 'african': 0.35, 'caucasian': 0.2},
        skin={'young_asian_male': 0.45, 'young_african_male': 0.4, 'young_caucasian_male': 0.15}, tan='#ffe4cc',
        face={'head/head-square': 0.45, 'chin/chin-width': 0.4, 'nose/nose-width3': 0.25, 'nose/nose-scale-horiz': 0.2, 'mouth/mouth-lowerlip-volume': 0.35,
              'mouth/mouth-scale-horiz': 0.35, 'eyebrows/eyebrows-trans': -0.2, 'neck/neck-scale-horiz': 0.35, 'cheek/cheek-bones': 0.4, 'mouth/mouth-angles': 0.28, 'eyebrows/eyebrows-angle': 0.5},
        eyes='darkbrown', brows='eyebrow003', brow_color='#15100d', smile=0.23,
        tall=1.80, hair=('short01', '#0c0908', '#3a2a1f'), dyes=['#1f8fb0', '#ffffff']),
    'maya': dict(
        male=0, age=26, muscle=0.62, weight=0.42, height=0.5, proportions=0.9, origin={'african': 0.85, 'caucasian': 0.15},
        skin={'young_african_female': 0.8, 'young_caucasian_female': 0.2}, tan='#ffe9d6',
        face={'head/head-oval': 0.5, 'eyes/eye-scale': 0.25, 'cheek/cheek-bones': 0.35, 'nose/nose-width2': -0.2, 'nose/nose-scale-horiz': -0.1, 'mouth/mouth-scale-horiz': 0.2,
              'mouth/mouth-angles': 0.28, 'chin/chin-width': -0.2, 'forehead/forehead-scale-vert': 0.2, 'eyebrows/eyebrows-angle': 0.4},
        eyes='brown', brows='eyebrow006', brow_color='#120c0a', smile=0.27,
        tall=1.71, hair=('ponytail01', '#0f0a08', '#54382a'), dyes=['#ff7a3d', '#ffffff'], liner=0.2),
    'finn': dict(
        male=1, age=25, muscle=0.58, weight=0.38, height=0.68, proportions=0.8, origin={'caucasian': 1},
        skin={'young_caucasian_male2': 1}, tan='#f7d3b4', freckles=0.6,
        face={'head/head-rectangular': 0.4, 'head/head-scale-vert': 0.15, 'chin/chin-height': 0.25, 'chin/chin-cleft': 0.5, 'nose/nose-curve': 0.3, 'nose/nose-point': 0.25,
              'nose/nose-scale-depth': 0.2, 'eyes/eye-trans': -0.15, 'mouth/mouth-scale-horiz': 0.35, 'mouth/mouth-upperlip-volume': -0.2, 'ears/ear-wing': 0.4, 'mouth/mouth-angles': 0.28, 'eyebrows/eyebrows-angle': 0.4},
        eyes='lightblue', brows='eyebrow002', brow_color='#8a6236', smile=0.32,
        tall=1.86, hair=('short02', '#6a4220', '#e8b569'), streaks=0.6, roots=0.55, dyes=['#1c6fb4', '#ffffff']),
    'lani': dict(
        male=0, age=25, muscle=0.58, weight=0.4, height=0.42, proportions=0.85, origin={'asian': 0.75, 'african': 0.1, 'caucasian': 0.15},
        skin={'young_asian_female': 0.75, 'young_african_female': 0.25}, tan='#ffeeda',
        face={'head/head-round': 0.45, 'cheek/cheek-volume': 0.2, 'nose/nose-scale-vert': -0.25, 'nose/nose-point': 0.15, 'mouth/mouth-lowerlip-volume': 0.3, 'mouth/mouth-upperlip-volume': 0.2,
              'eyes/eye-scale': 0.2, 'chin/chin-width': -0.1, 'mouth/mouth-angles': 0.28, 'eyebrows/eyebrows-angle': 0.5},
        eyes='darkbrown', brows='eyebrow004', brow_color='#1a1210', smile=0.27,
        tall=1.62, hair=('braid01', '#0d0a0b', '#40302b'), dyes=['#e2407a', '#ffffff'], liner=0.2),
    'rosa': dict(
        male=0, age=38, muscle=0.6, weight=0.47, height=0.45, proportions=0.8, origin={'caucasian': 0.7, 'african': 0.15, 'asian': 0.15},
        skin={'middleage_caucasian_female': 0.6, 'young_african_female': 0.25, 'young_caucasian_female': 0.15}, tan='#ffe6d0',
        face={'head/head-diamond': 0.45, 'cheek/cheek-bones': 0.5, 'nose/nose-hump': 0.35, 'nose/nose-scale-depth': 0.2, 'mouth/mouth-scale-horiz': 0.35, 'chin/chin-prominent': 0.2,
              'eyes/eye-trans': 0.15, 'mouth/mouth-angles': 0.28, 'eyebrows/eyebrows-trans': 0.2, 'eyebrows/eyebrows-angle': 0.4},
        eyes='brownlight', brows='eyebrow008', brow_color='#24170f', smile=0.32,
        tall=1.66, hair=('rehmanpolanski_hair_bun_brown', '#1f130c', '#7a4a2a'), dyes=['#f2c14e', '#ffffff'], liner=0.22),
    'otto': dict(
        male=1, age=62, muscle=0.62, weight=0.6, height=0.5, proportions=0.6, origin={'caucasian': 1},
        skin={'middleage_caucasian_male': 0.75, 'old_caucasian_male': 0.25}, tan='#f0bd96', stubble='#d8d2c8',
        face={'head/head-square': 0.4, 'nose/nose-volume': 0.3, 'nose/nose-scale-horiz': 0.3, 'ears/ear-scale': 0.4, 'chin/chin-jaw-drop': 0.2, 'mouth/mouth-scale-horiz': 0.4,
              'eyes/eye-scale': -0.1, 'eyebrows/eyebrows-trans': -0.3, 'mouth/mouth-angles': 0.32, 'eyebrows/eyebrows-angle': 0.4},
        eyes='blue', brows='eyebrow003', brow_color='#a49c90', smile=0.36,
        tall=1.77, hair=('short04', '#8d8880', '#f1ede4'), roots=0.45, dyes=['#e9e4d6', '#c9543c'], beard=0.3),
    'zoe': dict(
        male=0, age=27, muscle=0.5, weight=0.38, height=0.6, proportions=0.95, origin={'caucasian': 1},
        skin={'young_caucasian_female': 1}, tan='#fbe0cc', freckles=1.0,
        face={'head/head-triangular': 0.2, 'head/head-scale-vert': 0.1, 'nose/nose-point': 0.35, 'nose/nose-scale-vert': -0.1, 'nose/nose-curve': -0.25, 'chin/chin-width': -0.3, 'mouth/mouth-scale-horiz': 0.3,
              'mouth/mouth-lowerlip-volume': 0.3, 'eyes/eye-scale': 0.25, 'mouth/mouth-angles': 0.28, 'cheek/cheek-bones': 0.3, 'eyebrows/eyebrows-angle': 0.3},
        eyes='bluegreen', brows='eyebrow005', brow_color='#7c4324', smile=0.27,
        tall=1.73, hair=('long01', '#7a3a18', '#e09a56'), dyes=['#e4572e', '#ffffff'], liner=0.25),
    'sam': dict(
        male=1, age=34, muscle=0.6, weight=0.55, height=0.62, proportions=0.75, origin={'african': 1},
        skin={'young_african_male': 0.8, 'middleage_african_male': 0.2}, tan='#ffeede', stubble='#17100c',
        face={'head/head-rectangular': 0.2, 'head/head-fat': 0.2, 'nose/nose-scale-horiz': 0.1, 'mouth/mouth-scale-horiz': 0.3, 'eyes/eye-scale': 0.15, 'chin/chin-height': 0.15,
              'mouth/mouth-angles': 0.35, 'cheek/cheek-volume': 0.2, 'eyebrows/eyebrows-angle': 0.4},
        eyes='darkbrown', brows='eyebrow002', brow_color='#0e0a08', smile=0.36,
        tall=1.84, hair=('culturalibre_hair_02', '#0b0807', '#2c1f18'), dyes=['#2a9d8f', '#ffffff']),
    'ines': dict(
        male=0, age=31, muscle=0.55, weight=0.45, height=0.52, proportions=0.9, origin={'caucasian': 0.9, 'asian': 0.1},
        skin={'young_caucasian_female2': 0.8, 'young_african_female': 0.2}, tan='#ffe2c6',
        face={'head/head-invertedtriangular': 0.35, 'nose/nose-scale-vert': 0.1, 'nose/nose-width2': -0.3, 'mouth/mouth-lowerlip-volume': 0.4, 'mouth/mouth-upperlip-volume': 0.35, 'cheek/cheek-bones': 0.45,
              'eyes/eye-corner2': 0.4, 'chin/chin-prominent': 0.2, 'mouth/mouth-angles': 0.21, 'eyebrows/eyebrows-angle': 0.3},
        eyes='grey', brows='eyebrow010', brow_color='#5f4228', smile=0.36,
        tall=1.70, hair=('toigo_blunt_bob', '#3c2413', '#b98350'), dyes=['#126782', '#ffffff'], liner=0.22, straps=True, texture=1024),
    'ravi': dict(
        male=1, age=44, muscle=0.5, weight=0.6, height=0.45, proportions=0.6, origin={'caucasian': 0.6, 'african': 0.2, 'asian': 0.2},
        skin={'middleage_caucasian_male': 0.35, 'young_african_male': 0.45, 'young_asian_male': 0.2}, tan='#ffe6cc', stubble='#1a1310',
        face={'head/head-round': 0.35, 'nose/nose-hump': 0.5, 'nose/nose-scale-depth': 0.35, 'nose/nose-width3': 0.15, 'chin/chin-width': 0.3, 'eyes/eye-bag': 0.2, 'eyebrows/eyebrows-trans': -0.15,
              'mouth/mouth-scale-horiz': 0.2, 'mouth/mouth-angles': 0.28, 'eyebrows/eyebrows-angle': 0.4},
        eyes='brown', brows='eyebrow003', brow_color='#120d0a', smile=0.23,
        tall=1.72, hair=('short01', '#0c0908', '#3a2a20'), dyes=['#e09f3e', '#ffffff'], beard=0.85),
    'moana': dict(
        male=0, age=45, muscle=0.5, weight=0.58, height=0.48, proportions=0.7, origin={'asian': 0.5, 'african': 0.3, 'caucasian': 0.2},
        skin={'middleage_asian_female': 0.6, 'middleage_african_female': 0.4}, tan='#ffe8d2',
        face={'head/head-round': 0.5, 'cheek/cheek-volume': 0.4, 'nose/nose-scale-horiz': 0.25, 'mouth/mouth-scale-horiz': 0.45, 'mouth/mouth-lowerlip-volume': 0.3, 'eyes/eye-scale': 0.15,
              'mouth/mouth-angles': 0.45, 'eyebrows/eyebrows-angle': 0.7},
        eyes='brown', brows='eyebrow004', brow_color='#1d1310', smile=0.41,
        tall=1.65, hair=('toigo_curled_under_bob_with_bangs', '#35106b', '#a45cf0'), dyes=['#ffffff', '#ffffff'], liner=0.22),
    'sofia': dict(
        male=0, age=31, muscle=0.6, weight=0.43, height=0.58, proportions=0.95, origin={'caucasian': 0.8, 'african': 0.1, 'asian': 0.1},
        skin={'young_caucasian_female': 0.55, 'young_african_female': 0.3, 'young_caucasian_female2': 0.15}, tan='#ffe0c0',
        face={'head/head-oval': 0.4, 'cheek/cheek-bones': 0.5, 'nose/nose-hump': 0.15, 'nose/nose-width2': -0.25, 'mouth/mouth-lowerlip-volume': 0.35, 'mouth/mouth-upperlip-volume': 0.3, 'mouth/mouth-scale-horiz': 0.3,
              'eyes/eye-scale': 0.2, 'chin/chin-width': -0.15, 'mouth/mouth-angles': 0.45, 'eyebrows/eyebrows-angle': 0.7},
        eyes='brown', brows='eyebrow010', brow_color='#1c110b', smile=0.46, lips=[1.06, 0.62, 0.62],
        tall=1.74, hair=('long01', '#1a0f0a', '#6a4028'), dyes=['#d7263d', '#ffffff'], liner=0.16, straps=True, texture=1024),
    'amara': dict(
        male=0, age=29, muscle=0.62, weight=0.42, height=0.62, proportions=0.95, origin={'african': 1},
        skin={'young_african_female': 1}, tan='#fff0e0',
        face={'head/head-diamond': 0.35, 'cheek/cheek-bones': 0.55, 'nose/nose-scale-horiz': -0.1, 'mouth/mouth-lowerlip-volume': 0.3, 'mouth/mouth-upperlip-volume': 0.3, 'mouth/mouth-scale-horiz': 0.35,
              'eyes/eye-scale': 0.25, 'eyes/eye-corner2': 0.25, 'chin/chin-width': -0.2, 'mouth/mouth-angles': 0.45, 'eyebrows/eyebrows-angle': 0.7},
        eyes='darkbrown', brows='eyebrow006', brow_color='#0e0907', smile=0.46, lips=[1.06, 0.78, 0.8],
        tall=1.76, hair=('afro01', '#0e0907', '#4a2f20'), dyes=['#ffd166', '#ef6f3c'], liner=0.16, straps=True, texture=1024),
    'freya': dict(
        male=0, age=33, muscle=0.58, weight=0.41, height=0.6, proportions=0.9, origin={'caucasian': 1},
        skin={'young_caucasian_female2': 0.7, 'young_caucasian_female': 0.3}, tan='#f9d8bc', freckles=0.35,
        face={'head/head-oval': 0.3, 'head/head-scale-vert': 0.1, 'nose/nose-point': 0.2, 'nose/nose-scale-vert': -0.15, 'nose/nose-width2': -0.2, 'mouth/mouth-scale-horiz': 0.35, 'mouth/mouth-lowerlip-volume': 0.25,
              'eyes/eye-scale': 0.2, 'cheek/cheek-bones': 0.35, 'mouth/mouth-angles': 0.45, 'eyebrows/eyebrows-angle': 0.7},
        eyes='blue', brows='eyebrow005', brow_color='#8f6a3e', smile=0.46, lips=[1.04, 0.76, 0.76],
        tall=1.77, hair=('long01', '#a8743a', '#f6dc9c'), streaks=0.5, roots=0.5, dyes=['#1f7fb8', '#ffffff'], liner=0.2, straps=True, texture=1024),
    'mei': dict(
        male=0, age=32, muscle=0.55, weight=0.42, height=0.48, proportions=0.9, origin={'asian': 1},
        skin={'young_asian_female': 1}, tan='#fff0e0',
        face={'head/head-invertedtriangular': 0.25, 'cheek/cheek-bones': 0.35, 'nose/nose-scale-vert': -0.1, 'nose/nose-width2': -0.35, 'nose/nose-scale-horiz': -0.25, 'mouth/mouth-scale-horiz': -0.1, 'mouth/mouth-lowerlip-volume': 0.3, 'mouth/mouth-upperlip-volume': 0.25,
              'eyes/eye-scale': 0.2, 'chin/chin-width': -0.2, 'mouth/mouth-angles': 0.45, 'eyebrows/eyebrows-angle': 0.7},
        eyes='darkbrown', brows='eyebrow010', brow_color='#17100d', smile=0.36, lips=[1.05, 0.7, 0.72],
        tall=1.66, hair=('toigo_inverted_bob', '#0b0909', '#3d3030'), dyes=['#e2408a', '#ffffff'], liner=0.16, straps=True, texture=1024),
    # He plays petanque all day, and hardly ever loses.
    'henri': dict(
        male=1, age=74, muscle=0.5, weight=0.55, height=0.46, proportions=0.6, origin={'caucasian': 1},
        skin={'old_caucasian_male': 0.8, 'middleage_caucasian_male': 0.2}, tan='#eab690', stubble='#ece7de',
        face={'head/head-rectangular': 0.3, 'nose/nose-volume': 0.35, 'nose/nose-hump': 0.4, 'nose/nose-scale-vert': 0.2, 'ears/ear-scale': 0.55, 'chin/chin-prominent': 0.2, 'mouth/mouth-scale-horiz': 0.3,
              'eyes/eye-bag': 0.3, 'eyebrows/eyebrows-trans': -0.2, 'mouth/mouth-angles': 0.35, 'eyebrows/eyebrows-angle': 0.45, 'cheek/cheek-bones': 0.3},
        eyes='brownlight', brows='eyebrow003', brow_color='#dcd6cb', smile=0.32,
        tall=1.72, hair=('short04', '#c9c4bb', '#fbf8f1'), roots=0.3, dyes=['#ffffff', '#b9a27c'], beard=0.7),
    # He sits at a chess board and thinks. An invented face, like all the others: strong jaw, high forehead, hair that never lies down.
    'lars': dict(
        male=1, age=29, muscle=0.6, weight=0.5, height=0.55, proportions=0.8, origin={'caucasian': 1},
        skin={'young_caucasian_male': 1}, tan='#fbdcc2', stubble='#a98a66',
        face={'head/head-square': 0.45, 'head/head-rectangular': 0.35, 'chin/chin-width': 0.5, 'chin/chin-prominent': 0.35, 'nose/nose-width2': 0.1, 'nose/nose-scale-vert': 0.05,
              'mouth/mouth-scale-horiz': 0.35, 'mouth/mouth-upperlip-volume': -0.15, 'eyes/eye-scale': -0.05, 'eyebrows/eyebrows-trans': -0.35, 'eyebrows/eyebrows-angle': 0.1,
              'cheek/cheek-bones': 0.3, 'mouth/mouth-angles': 0.12},
        eyes='brownlight', brows='eyebrow001', brow_color='#6b4826', smile=0.2,
        tall=1.80, hair=('culturalibre_hair_05', '#6b4526', '#deb27a'), streaks=0.65, thick_hair=True, triangles=(7000, 4500), dyes=['#ffffff', '#ffffff'], texture=1024),
    # The yoga class. Sports tops are not pointed.
    'asha': dict(
        male=0, age=36, muscle=0.62, weight=0.41, height=0.52, proportions=0.92, origin={'caucasian': 0.5, 'african': 0.25, 'asian': 0.25},
        skin={'young_african_female': 0.5, 'middleage_caucasian_female': 0.3, 'young_asian_female': 0.2}, tan='#ffe6cc',
        face={'breast/breast-point': -1, 'head/head-oval': 0.45, 'cheek/cheek-bones': 0.45, 'nose/nose-hump': 0.2, 'nose/nose-width2': -0.2, 'mouth/mouth-lowerlip-volume': 0.3, 'mouth/mouth-scale-horiz': 0.25,
              'eyes/eye-scale': 0.25, 'chin/chin-width': -0.15, 'mouth/mouth-angles': 0.35, 'eyebrows/eyebrows-angle': 0.5},
        eyes='brown', brows='eyebrow010', brow_color='#150e0a', smile=0.3, lips=[1.05, 0.7, 0.7],
        tall=1.71, hair=('elvs_reverse_french_braid_bun', '#120b08', '#4a2c1e'), dyes=['#fff1dc', '#1f7a78'], liner=0.18),
    'nora': dict(
        male=0, age=27, muscle=0.58, weight=0.4, height=0.55, proportions=0.93, origin={'caucasian': 1},
        skin={'young_caucasian_female': 0.7, 'young_caucasian_female2': 0.3}, tan='#fbdcc0', freckles=0.4,
        face={'breast/breast-point': -1, 'head/head-oval': 0.25, 'nose/nose-point': 0.25, 'nose/nose-scale-vert': -0.15, 'nose/nose-width2': -0.15, 'mouth/mouth-lowerlip-volume': 0.3, 'mouth/mouth-scale-horiz': 0.25,
              'eyes/eye-scale': 0.2, 'cheek/cheek-bones': 0.3, 'chin/chin-width': -0.2, 'mouth/mouth-angles': 0.35, 'eyebrows/eyebrows-angle': 0.5},
        eyes='bluegreen', brows='eyebrow005', brow_color='#7d5730', smile=0.3, lips=[1.04, 0.74, 0.74],
        tall=1.72, hair=('ponytail01', '#7a4d22', '#efc987'), streaks=0.5, roots=0.4, dyes=['#e2608f', '#33406b'], liner=0.2),
    'luna': dict(
        male=0, age=30, muscle=0.55, weight=0.46, height=0.46, proportions=0.88, origin={'asian': 0.5, 'caucasian': 0.5},
        skin={'young_asian_female': 0.5, 'young_caucasian_female2': 0.5}, tan='#ffe6d0',
        face={'breast/breast-point': -1, 'head/head-round': 0.3, 'cheek/cheek-bones': 0.3, 'nose/nose-scale-vert': -0.15, 'nose/nose-width2': -0.2, 'mouth/mouth-lowerlip-volume': 0.35, 'mouth/mouth-upperlip-volume': 0.2,
              'eyes/eye-scale': 0.2, 'chin/chin-width': -0.15, 'mouth/mouth-angles': 0.4, 'eyebrows/eyebrows-angle': 0.6},
        eyes='brown', brows='eyebrow004', brow_color='#1f130d', smile=0.32, lips=[1.05, 0.7, 0.72],
        tall=1.65, hair=('elvs_double_mh_braid', '#24130b', '#7b4a2c'), dyes=['#f0b13c', '#5d3a78'], liner=0.18),
    'iris': dict(
        male=0, age=34, muscle=0.58, weight=0.43, height=0.54, proportions=0.9, origin={'african': 0.6, 'caucasian': 0.4},
        skin={'young_african_female': 0.65, 'young_caucasian_female2': 0.35}, tan='#ffe9d4',
        face={'breast/breast-point': -1, 'head/head-diamond': 0.3, 'cheek/cheek-bones': 0.4, 'nose/nose-scale-horiz': 0.1, 'mouth/mouth-lowerlip-volume': 0.35, 'mouth/mouth-upperlip-volume': 0.25, 'mouth/mouth-scale-horiz': 0.3,
              'eyes/eye-scale': 0.2, 'chin/chin-width': -0.15, 'mouth/mouth-angles': 0.4, 'eyebrows/eyebrows-angle': 0.6},
        eyes='brown', brows='eyebrow006', brow_color='#130c09', smile=0.32, lips=[1.05, 0.74, 0.75],
        tall=1.69, hair=('elvs_french_braid_variation', '#140c09', '#5b3826'), dyes=['#4fb3c9', '#24303f'], liner=0.18),
}
