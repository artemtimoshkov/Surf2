import propsUrl from '../assets/beach/props.webp';
import propsBumpsUrl from '../assets/beach/props_bumps.jpg';
import { texture } from './assets';
import { beachMaterial } from './beachMaterial';

/** One material for all that people built or brought to the beach: a single texture sheet, see atlas.ts. */
export const propsMaterial = beachMaterial({ map: texture(propsUrl, { colour: true, repeat: false }), bumps: texture(propsBumpsUrl, { repeat: false }), moves: 'cloth', glows: true });
