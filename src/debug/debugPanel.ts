import GUI from 'lil-gui';
import { isTyping } from '../input/input';
import { tuning } from '../tuning';
import type { Game } from '../game/game';

type Range = [min: number, max: number, step: number];

/** The sliders worth having. Anything not listed can still be edited in tuning.ts. */
const SLIDERS: { [G in keyof typeof tuning]?: Partial<Record<keyof (typeof tuning)[G], Range>> } = {
  paddle: { getGoing: [0.2, 8, 0.1], maxSpeed: [1, 10, 0.1], catchPull: [0, 10, 0.1] },
  popup: { duration: [0.4, 3, 0.05], sweetStart: [0, 1, 0.01], sweetEnd: [0, 1, 0.01], speed: [5, 27, 0.5] },
  audio: { master: [0, 1, 0.01], ocean: [0, 1, 0.01], roar: [0, 1, 0.01], hiss: [0, 1, 0.01], effects: [0, 1, 0.01] },
  swim: { speed: [2, 25, 0.5], turnRate: [0.5, 5, 0.1], breath: [1, 30, 0.5], washTime: [0.5, 5, 0.1], hitHeight: [0, 8, 0.1] },
  walk: { speed: [1, 20, 0.5], turnRate: [0.5, 6, 0.1], kneeDeep: [0.2, 1, 0.05], shove: [0, 12, 0.5] },
  crowd: { rivals: [0, 1, 0.05], takes: [0, 1, 0.05], joins: [0, 1, 0.05], crossGapMin: [1, 60, 1], crossGapMax: [1, 120, 1], shareMax: [0, 30, 0.5], crashReach: [0, 4, 0.05], brushReach: [0, 5, 0.05], swimSpeed: [1, 12, 0.5] },
  life: { fishFear: [0, 15, 0.1], fishDash: [2, 20, 0.5], turtleSees: [0, 30, 0.5], turtleAir: [4, 60, 1], dolphinsMin: [1, 200, 1], dolphinsMax: [1, 200, 1], dolphinsStay: [2, 30, 0.5], dolphinJump: [1, 8, 0.1], dolphinEvery: [0.8, 4, 0.1] },
  sky: { hoursPerMinute: [0, 60, 0.1], eveningPace: [0.1, 2, 0.05], nightPace: [0.1, 4, 0.1], stormWaves: [1, 1.5, 0.01], stormChop: [1, 5, 0.1], gather: [1, 90, 1], calmMin: [10, 900, 10], calmMax: [10, 900, 10] },
  trip: { duration: [20, 300, 5], kickIn: [1, 60, 1], fadeOut: [1, 60, 1], bend: [0, 3, 0.05], melt: [0, 1.5, 0.05], colour: [0, 1.5, 0.05], sky: [0, 1.5, 0.05], trails: [0.01, 0.5, 0.01], sound: [0, 2, 0.05] },
  danger: { foamTime: [0.1, 4, 0.05], loseStart: [5, 50, 0.5], loseFull: [16, 80, 0.5], loseTime: [0.3, 8, 0.1] },
  air: {
    minUpSpeed: [0, 15, 0.1], baseLift: [0, 12, 0.1], speedLift: [0, 1, 0.01], driveLift: [0, 1, 0.01], jumpLift: [0, 8, 0.1],
    gravity: [3, 30, 0.1], spinRate: [1, 14, 0.1], flipRate: [1, 14, 0.1], alignAssist: [0, 10, 0.1],
    cleanDeg: [5, 90, 1], sketchyDeg: [10, 170, 1], keepUp: [0.3, 1.3, 0.01],
  },
  barrel: {
    gapMin: [3, 120, 1], gapMax: [3, 120, 1], formTime: [0.3, 4, 0.1], openTime: [1, 15, 0.1], closeTime: [0.3, 5, 0.1],
    throw: [4, 16, 0.1], taller: [0, 0.6, 0.01], reach: [6, 40, 0.5], fullReach: [3, 30, 0.5], push: [0, 25, 0.5],
  },
  stall: { drag: [0, 6, 0.1], spill: [0, 1, 0.01], grip: [0, 1, 0.01] },
  drive: { perTurn: [0, 1, 0.01], rhythm: [0.5, 8, 0.1], fade: [0, 2, 0.01], keptAfterAir: [0, 1, 0.01], dragCut: [0, 0.9, 0.01] },
  variety: { minSize: [0.3, 1.5, 0.01], maxSize: [0.5, 2, 0.01] },
  wipeout: { duration: [0.4, 3, 0.1], launchUp: [0, 20, 0.5], launchOut: [-5, 15, 0.5], spin: [0, 25, 0.5] },
  wave: {
    height: [2, 12, 0.1], peelSpeed: [4, 22, 0.1], travelSpeed: [0, 20, 0.1], faceWidth: [6, 16, 0.1],
    faceCurve: [1, 3.5, 0.05], lipThrow: [0, 9, 0.1], shoulderEnd: [30, 150, 1],
  },
  pocket: { center: [0, 20, 0.1], reachAhead: [4, 50, 0.5], reachBehind: [2, 20, 0.5] },
  speed: {
    max: [15, 45, 0.5], gravity: [0, 30, 0.1], pocketPower: [0, 60, 0.5], shoulderPower: [0, 20, 0.1],
    troughPower: [0, 1, 0.01], drag: [0.01, 0.12, 0.001], carveDrag: [0, 1, 0.01], flatDrag: [0, 3, 0.05],
  },
  steering: {
    turnRate: [0.5, 6, 0.05], attack: [1, 25, 0.5], release: [1, 25, 0.5], fastStiffness: [0, 0.9, 0.01],
    trimRate: [0, 5, 0.05], slip: [0, 8, 0.1], maxHeadingDeg: [60, 170, 1],
  },
  bounds: { lipZone: [0.6, 5, 0.1], lipTurnRate: [0, 20, 0.5], flatReturn: [0, 15, 0.1], foamPush: [0, 20, 0.5] },
  camera: {
    swimDistance: [3, 20, 0.5], swimHeight: [1, 12, 0.1],
    distance: [3, 18, 0.1], height: [0.5, 10, 0.1], side: [-5, 10, 0.1], faceBiasDeg: [-20, 45, 1], lookAhead: [0, 30, 0.5],
    yawFollow: [0, 1, 0.01], crossFollow: [0, 1, 0.01], heightFollow: [0, 1, 0.01], followRate: [0.5, 20, 0.1],
    yawRate: [0.5, 20, 0.1], airDistance: [0, 10, 0.1], barrelDistance: [1.5, 9, 0.1], barrelHeight: [0, 3, 0.05], barrelSide: [-3, 3, 0.1], fov: [40, 100, 1], fovSpeedKick: [0, 45, 1], rollDeg: [0, 25, 0.5],
  },
  spray: {
    carveRate: [0, 700, 5], cruiseRate: [0, 200, 1], fan: [0, 15, 0.1], lift: [0, 15, 0.1],
    size: [0.03, 0.5, 0.01], life: [0.2, 2.5, 0.05], trailLife: [0.3, 6, 0.1],
  },
  pose: { boardBankDeg: [0, 60, 1], bodyLean: [0, 1.4, 0.01], upright: [0, 1, 0.01] },
};

/** Press T to show or hide. Visible from the start in dev, hidden in production. */
export class DebugPanel {
  private gui = new GUI({ title: 'Tuning (T to hide)' });
  private readout = document.createElement('div');
  private visible = import.meta.env.DEV;
  private frames = 0;
  private elapsed = 0;

  constructor(
    private game: Game,
    onRestart: () => void,
  ) {
    for (const [group, sliders] of Object.entries(SLIDERS)) {
      const folder = this.gui.addFolder(group);
      const target = tuning[group as keyof typeof tuning] as Record<string, number>;
      for (const [key, [min, max, step]] of Object.entries(sliders as Record<string, Range>)) {
        folder.add(target, key, min, max, step);
      }
      if (group !== 'speed' && group !== 'steering') folder.close();
    }
    // Not a setting but the thing itself: drag the sun, or call a storm.
    const { weather } = game;
    const sky = this.gui.addFolder('weather');
    sky.add(weather, 'hour', 0, 23.99, 0.01).listen().name('time of day');
    sky.add({ storm: () => weather.turn(true) }, 'storm').name('Bring a storm');
    sky.add({ clear: () => weather.turn(false) }, 'clear').name('Clear up');
    const actions = {
      restart: onRestart,
      copy: () => void navigator.clipboard.writeText(JSON.stringify(tuning, null, 2)),
      defaults: () => void this.gui.reset(),
    };
    this.gui.add(actions, 'restart').name('Start over');
    this.gui.add(actions, 'copy').name('Copy values');
    this.gui.add(actions, 'defaults').name('Back to defaults');

    this.readout.id = 'readout';
    document.body.appendChild(this.readout);
    window.addEventListener(
      'keydown',
      (e) => {
        if (e.code !== 'KeyT' || e.repeat || isTyping(e)) return;
        this.visible = !this.visible;
        this.applyVisibility();
      },
      { capture: true }, // see the note in input.ts
    );
    this.applyVisibility();
  }

  /** `realDt` is the true frame time, so the FPS number is honest. */
  update(realDt: number) {
    this.frames++;
    this.elapsed += realDt;
    if (this.elapsed < 0.25) return;
    if (this.visible) {
      const p = this.game.player;
      const zone = p.ahead < 0 ? 'WHITEWATER' : p.pocket > 0.7 ? 'IN THE POCKET' : 'shoulder';
      const { size, pace } = this.game.wave.spec;
      this.readout.textContent = [
        `state   ${this.game.state}`,
        `barrel  ${this.game.wave.barrelPhase} ${p.inBarrel ? 'INSIDE' : ''}`,
        `wave    size ${size.toFixed(2)} pace ${pace.toFixed(2)}`,
        `fps     ${Math.round(this.frames / this.elapsed)}`,
        `speed   ${p.speed.toFixed(1)} m/s  drive ${Math.round(p.drive * 100)}%`,
        `world   x ${p.x.toFixed(0)} z ${p.z.toFixed(0)}  waves ${this.game.sea.waves.length}`,
        `ahead   ${p.ahead.toFixed(1)} m  ${zone}`,
        `power   ${Math.round(p.pocket * 100)}%`,
        `danger  foam ${Math.round(p.foamDanger * 100)}% lose ${Math.round(p.loseDanger * 100)}%`,
        `heading ${Math.round((p.heading * 180) / Math.PI)} deg`,
      ].join('\n');
    }
    this.frames = 0;
    this.elapsed = 0;
  }

  private applyVisibility() {
    this.gui.show(this.visible);
    this.readout.style.display = this.visible ? 'block' : 'none';
  }
}
