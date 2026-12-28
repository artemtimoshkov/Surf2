import { load, save } from '../utils/storage';
import './looks/fonts.css';
import './looks/console.css';
import './looks/poster.css';
import './looks/arcade.css';
import './looks/magic.css';

/**
 * FOUR LOOKS FOR THE BUTTONS AND WORDS
 *
 * All of them share the same page and the same places on the screen (hud.css, menus.css).
 * A look only decides about letters, colours, shapes and how much things move. Which one
 * is on is written on <html data-look="...">, and each file in looks/ only speaks up for its own.
 */
export const LOOKS = [
  { id: 'console', name: 'Console' },
  { id: 'poster', name: 'Poster' },
  { id: 'arcade', name: 'Arcade' },
  { id: 'magic', name: 'Magic' },
] as const;

let current = 0;

export function wear(index: number) {
  current = LOOKS[index] ? index : 0;
  document.documentElement.dataset.look = LOOKS[current].id;
  save('look', current);
}
export const worn = () => current;

wear(load('look', 0));
