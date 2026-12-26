import './howTo.css';

/** Little pictures for the how-to-play cards, all drawn here. */
const WAVE = '<path d="M0 60V44C22 44 34 40 48 26C58 16 70 10 88 10H120V60Z" fill="#12b9c4"/>';
const board = (x: number, y: number, turn: number) =>
  `<g transform="translate(${x} ${y}) rotate(${turn})"><ellipse rx="12" ry="3.4" fill="#ff5a36"/><rect x="-3" y="-14" width="7" height="12" rx="3" fill="#ffd21f"/><circle cx="1" cy="-18" r="4.5" fill="#5b2d12"/></g>`;
const arrow = (path: string) => `<path d="${path}" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round"/>`;

const PICTURES = {
  paddle: `${WAVE}<g transform="translate(38 32) rotate(-32)"><ellipse rx="15" ry="3.6" fill="#ff5a36"/><rect x="-10" y="-8" width="18" height="6" rx="3" fill="#ffd21f"/><circle cx="-13" cy="-7" r="4.5" fill="#5b2d12"/></g>${arrow('M20 20L8 30M14 12L2 22')}`,
  popup: '<rect x="8" y="20" width="104" height="22" rx="11" fill="#0b5f7c" stroke="#fff" stroke-width="4"/><rect x="60" y="22" width="24" height="18" fill="#37e07b"/><rect x="69" y="15" width="6" height="32" rx="2" fill="#e8348b" stroke="#fff" stroke-width="2"/>',
  swing: `<path d="M0 14H120V60H0Z" fill="#12b9c4"/><path d="M0 14H120V20H0Z" fill="#fff"/>${arrow('M10 26C24 26 24 50 40 50S56 28 70 28S86 48 98 48')}${board(103, 44, -22)}`,
  jump: `<path d="M0 60V46C30 46 44 38 60 26H120V60Z" fill="#12b9c4"/>${arrow('M22 38C34 6 74 0 92 16M92 16L82 15M92 16L91 6')}${board(56, 22, -8)}`,
  barrel: `<path d="M0 60V50C40 50 58 44 58 30C58 20 46 16 36 24C38 8 60 0 84 4C104 8 120 20 120 34V60Z" fill="#12b9c4"/><path d="M36 24C38 8 60 0 84 4" fill="none" stroke="#fff" stroke-width="5" stroke-linecap="round"/>${board(46, 45, -10)}`,
  danger: '<path d="M0 44H120V60H0Z" fill="#12b9c4"/><path d="M50 4H70L60 19Z" fill="#ff2f4e"/><circle cx="84" cy="40" r="6" fill="#7ccb3f"/><path d="M38 46L30 52M76 46L84 53" stroke="#7ccb3f" stroke-width="6" stroke-linecap="round"/><path d="M36 46C38 22 76 22 80 46Z" fill="#8a6a55"/>',
};

/** Everything a new player needs, for keys or for thumbs. */
export function howToCards(touch: boolean): string {
  const key = (name: string) => `<kbd>${name}</kbd>`;
  const steps: [keyof typeof PICTURES, string, string][] = [
    ['paddle', 'Paddle', touch ? 'Tap the screen fast when a wave comes.' : `Tap ${key('W')} fast when a wave comes.`],
    ['popup', 'Pop up', touch ? 'Press the button in the green.' : `Press ${key('Space')} in the green.`],
    ['swing', 'Build speed', touch ? 'Hold right to climb, left to drop. Keep swinging.' : `${key('D')} climbs, ${key('A')} drops. Keep swinging.`],
    ['jump', 'Jump', touch ? 'Climb, then swipe up to fly. Spin, but land straight.' : `Climb, then ${key('Space')} to fly. Spin, but land straight.`],
    ['barrel', 'Get barrelled', touch ? 'Hold stall and let the wave cover you.' : `Hold ${key('S')} and let the wave cover you.`],
    ['danger', 'Red arrow', 'Go round it! A wipeout loses that wave’s points.'],
  ];
  return `<ol class="steps">${steps
    .map(([picture, name, text]) => `<li><svg viewBox="0 0 120 60" aria-hidden="true">${PICTURES[picture]}</svg><div><h3>${name}</h3><p>${text}</p></div></li>`)
    .join('')}</ol>`;
}
