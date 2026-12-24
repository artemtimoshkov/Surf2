/**
 * EVERY gameplay number lives here. Edit and save: Vite reloads instantly.
 * The debug panel (press T) edits this same object live, and its "Copy values"
 * button gives you JSON to paste back in here.
 *
 * Units: metres, seconds, radians (degrees only where the name says Deg).
 */
export const tuning = {
  /** Shape and motion of the wave. */
  wave: {
    height: 6.2, // crest height at the pocket
    peelSpeed: 10.5, // how fast the breaking point runs down the line. THE difficulty knob
    travelSpeed: 8, // how fast the wave rolls to the beach (seen as water streaming up the face)
    faceWidth: 10, // crest-to-trough distance at the pocket. Smaller = steeper
    faceCurve: 2.1, // 1 = straight ramp, 2+ = steep top and mellow bottom
    backLength: 11, // how gently the back of the wave falls away

    // Down the line: s = metres ahead of the breaking point
    shoulderStart: 12, // where the face starts to fade
    shoulderEnd: 85, // where it has fully faded
    shoulderHeight: 0.22, // height left out there (fraction of `height`)
    shoulderWidth: 17, // the face is wider, so gentler, out there

    // Behind the breaking point: whitewater
    breakLength: 9, // metres for the face to collapse into foam
    foamHeight: 0.55, // whitewater height (fraction of `height`)
    foamFadeStart: 30, // whitewater starts dying this far behind the break...
    foamFadeEnd: 75, // ...and is flat by here

    // The visible throwing lip
    lipStart: 3.5, // starts pitching this far ahead of the break
    lipThrow: 5.6, // how far out it lands

    chopFlat: 0.16, // small ripples on flat water
    chopFace: 0.05, // and on the face
  },

  /** The sweet spot, measured in metres ahead of the breaking point. */
  pocket: {
    center: 6, // best place to be
    reachAhead: 17, // how far the power reaches towards the shoulder
    reachBehind: 9, // how quickly it vanishes towards the foam
  },

  /** What makes the board go. */
  speed: {
    start: 13,
    startHeight: 0.35, // where you begin: 0 = crest, 1 = trough
    startAhead: 10, // and how far ahead of the breaking point
    min: 4,
    max: 27,
    gravity: 14, // strength of the height <-> speed trade
    pocketPower: 25, // wave push in the sweet spot (acceleration)
    shoulderPower: 4, // wave push out on the shoulder
    troughPower: 0.15, // fraction of the push left at the bottom of the face
    powerHeightCurve: 0.9, // higher = you must ride higher to feel the push
    drag: 0.044, // water drag, grows with speed squared. Sets top speed
    carveDrag: 0.08, // speed scrubbed by a full-lock turn
    flatDrag: 0.75, // extra drag once you are out on the flat
  },

  /** How the board turns. */
  steering: {
    turnRate: 2.9, // rad/s at full lock
    slowTurnFactor: 0.6, // fraction of turnRate available when crawling
    fullTurnSpeed: 9, // speed at which turning is fully responsive
    fullCarveSpeed: 16, // speed at which a full-lock turn counts as a maximum carve
    fastStiffness: 0.25, // how much turning tightens up at max speed (0 = none)
    attack: 9, // how fast a key press bites
    release: 7, // how fast it lets go
    maxHeadingDeg: 140, // 0 = down the line, 90 = straight up. Over 90 = cutback
    trimRate: 0.9, // hands off: how fast the board straightens down the line
    slip: 1.5, // sideways slide down the face, m/s on a steep wall
    noseDropSpeed: 8, // climbing slower than this lets the nose fall
    noseDropRate: 3.2, // how fast it falls
  },

  /** Soft walls that keep the milestone 1 ride endless. */
  bounds: {
    lipZone: 2.4, // within this distance of the crest you get turned back down
    lipTurnRate: 9, // how hard
    lipMin: 0.5, // closest you can get to the crest
    flatStart: 0.85, // the flat begins here (fraction of faceWidth)...
    flatFull: 1.3, // ...and is completely flat from here
    flatReturn: 5, // on the flat, the wave catches you up at this speed
    flatMax: 9, // furthest out in front of the face you can get
    foamPush: 7, // whitewater shoves you back out at this speed
    foamSpeed: 17, // and winds you back up to this speed
    foamStraighten: 3, // while swinging your nose back down the line this fast
    foamMax: 8, // deepest into the whitewater you can get
  },

  camera: {
    distance: 7.6, // behind the surfer
    height: 2.7, // above the surfer
    side: 4.2, // towards the beach, so we look onto the face
    faceBiasDeg: 11, // view turned towards the wave, to keep the lip and pocket in shot
    lookAhead: 8, // aim point down the line
    lookHeight: 0.7,
    yawFollow: 0.3, // how much the view turns with the board (0..1)
    crossFollow: 0.72, // how much it slides up/down the face with you (0..1)
    heightFollow: 0.72, // how much it rises and falls with you (0..1)
    followRate: 5.5, // position smoothing. Lower = lazier
    yawRate: 3.2, // turn smoothing
    fov: 62,
    fovSpeedKick: 17, // extra degrees at max speed
    fovRate: 3,
    speedPullback: 2.2, // drops back this far at max speed
    rollDeg: 5.5, // tilt at full carve
    rollRate: 4.5,
    clearance: 1.1, // never closer to the water than this
    lipClearance: 1.6, // stay this far in front of the falling lip
  },

  /** Spray and trail. */
  spray: {
    maxParticles: 700,
    carveRate: 260, // drops per second in a full-power carve
    cruiseRate: 26, // drops per second just riding fast
    pocketBoost: 0.9, // extra spray in the sweet spot
    lipHitRate: 260, // drops per second while smacking the lip
    foamRate: 60, // mist thrown up where the lip lands
    fan: 5.5, // sideways throw
    lift: 5, // upward throw
    inherit: 0.4, // fraction of the board's velocity the drops keep
    gravity: 13,
    life: 0.85,
    size: 0.17,
    trailLife: 2.4, // seconds the wake lasts
    trailDrift: 1.6, // wake is drawn up the face at this speed
    trailWidth: 0.34,
    trailSpread: 0.75, // extra width gained over its life
  },

  /** Surfer body language. Looks only: does not change the physics. */
  pose: {
    boardBankDeg: 30, // rail dug in at full carve
    bodyLean: 0.75, // body lean at full carve
    upright: 0.5, // 0 = square to the face, 1 = always vertical
    leanRate: 9,
    crouchSpeed: 0.45, // crouch from speed
    crouchCarve: 0.5, // crouch from turning
  },

  /** Physics is cut into steps no longer than this, so feel is the same at any FPS. */
  maxStep: 1 / 120,
  /** Longest frame we simulate, e.g. after switching tabs. */
  maxFrame: 0.1,
};

export type Tuning = typeof tuning;
