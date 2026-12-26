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
    height: 7.6, // crest height at the pocket
    peelSpeed: 10.5, // how fast the breaking point runs down the line. THE difficulty knob
    travelSpeed: 8, // how fast the wave rolls to the beach (seen as water streaming up the face)
    faceWidth: 11.8, // crest-to-trough distance at the pocket. Smaller = steeper
    faceCurve: 2.1, // 1 = straight ramp, 2+ = steep top and mellow bottom
    backLength: 11, // how gently the back of the wave falls away

    // Down the line: s = metres ahead of the breaking point
    shoulderStart: 12, // where the face starts to fade
    shoulderEnd: 85, // where it has fully faded
    shoulderHeight: 0.22, // height left out there (fraction of `height`)
    shoulderWidth: 19, // the face is wider, so gentler, out there

    // Behind the breaking point: whitewater
    breakLength: 9, // metres for the face to collapse into foam
    foamHeight: 0.55, // whitewater height (fraction of `height`)
    foamFadeStart: 30, // whitewater starts dying this far behind the break...
    foamFadeEnd: 75, // ...and is flat by here

    // The visible throwing lip
    lipStart: 3.5, // starts pitching this far ahead of the break
    lipThrow: 6.6, // how far out it lands

    chopFlat: 0.16, // small ripples on flat water
    chopFace: 0.05, // and on the face
  },

  /** The life of one wave: swell -> breaking -> dying. */
  waveLife: {
    riseTime: 2.5, // seconds for a new swell to stand up
    breakTime: 1.3, // seconds from catching it to it breaking at full power
    dieTime: 3.2, // seconds to fade away at the end
    endHeight: 0.4, // the ride is over once it has shrunk to this fraction
  },

  /** Every wave is a little different. These scale the numbers in `wave` above. */
  variety: {
    minSize: 0.85,
    maxSize: 1.22,
    widthWithSize: 0.55, // 1 = big waves are just scaled up, 0 = big waves are much steeper
    minPace: 0.92, // multiplies peelSpeed
    maxPace: 1.08,
    minDuration: 24, // seconds before the wave dies out
    maxDuration: 34,
    bigSize: 1.1, // at or above this it is announced as a big one
    leftChance: 0, // chance of a wave peeling the other way, which also swaps climb and drop. 0 = never
    barrelGapSmall: 11, // seconds between barrels on the smallest waves
    barrelGapBig: 6.5, // and on the biggest
  },

  /** The wait between waves, sitting on your board. */
  waiting: {
    minTime: 7, // seconds before you need to paddle
    maxTime: 11,
    firstTime: 6, // shorter for the very first wave
    retryTime: 5, // and when you just missed one
    readyTime: 3, // seconds of "get ready" at the end
  },

  /** Other swells rolling in around yours. Scenery: they lift you but never break on you. */
  ocean: {
    // Each is [metres in front of your wave (minus = behind), height, thickness]
    swells: [[-62, 4.6, 9], [-115, 5.2, 10], [-180, 6, 12], [48, 2.1, 6], [88, 2.9, 6.5]],
    patchLength: 0.021, // how quickly they rise and fall along their length
  },

  /**
   * Building speed: every time you drop down the face and swing back up you gain
   * some `drive`. Drive makes you faster near the pocket, and above all it is what
   * turns a hop into a huge air (see `air.driveLift`).
   */
  drive: {
    perTurn: 0.27, // gained by each full down-and-up. 1 = maximum
    downDeg: 18, // you must have been pointing at least this far down
    upDeg: 14, // and then this far up
    minDepth: 0.38, // the turn must be at least this far down the face (0 crest, 1 trough)
    rhythm: 3.2, // seconds you have to make the next swing before drive starts to fade
    fade: 0.35, // lost per second once you break the rhythm
    keptAfterAir: 0.55, // fraction left after a jump
    dragCut: 0.4, // drag removed at full drive, in the pocket. Fades on the shoulder, or you would outrun the wave
    climbHelp: 0.3, // climbing costs this much less at full drive
  },

  /** Barrel sections: for a few seconds the lip pitches much further ahead. */
  barrel: {
    firstDelay: 5, // seconds of riding before the first one
    formTime: 1.6, // your warning
    openTime: 4.6,
    closeTime: 1.4,
    reach: 13, // the lip starts pitching this far ahead of the break
    fullReach: 7.5, // and has come all the way down by here
    throwScale: 1.35, // a barrel throws this much wider than a normal lip
    closeSurge: 1.25, // the pocket speeds up this much while closing. Get out!
    landing: 0.93, // where the curtain meets the face (fraction of the throw)
    coveredAt: 0.85, // lip progress that counts as a roof over your head
    curtain: 0.45, // half-thickness of the falling water, m
    clipTime: 0.28, // seconds inside the curtain before it knocks you off
    line: 0.5, // hands off, you settle this far down inside the tube (0 crest, 1 curtain)
    lineAssist: 5, // how firmly
    minTime: 0.5, // shorter visits do not count
  },

  /** S to stall. */
  stall: {
    drag: 1.5, // how hard S brakes
    spill: 0.7, // fraction of the wave's push you give up while stalling
    speed: 6.5, // S will not take you below this
    grip: 0.8, // how much stalling stops you sliding down the face (0..1)
  },

  /** Leaving the lip. */
  air: {
    minUpSpeed: 4.5, // climbing slower than this at the lip does not launch
    jumpZone: 4, // Space jumps within this distance of the crest
    jumpBuffer: 0.25, // seconds an early press of Space is remembered
    // Upward launch speed = baseLift + (climbing speed squared) x (speedLift + driveLift x drive).
    // So arriving cold is a hop, and arriving after a few good swings is enormous.
    baseLift: 1.8,
    speedLift: 0.018,
    driveLift: 0.075,
    jumpLift: 1.2, // plus this for using Space
    maxLift: 15,
    gravity: 11.5, // lower = floatier
    landSmall: 0.14, // a tiny hop brings you back to here on the face (0 crest, 1 trough)
    landBig: 0.55, // and the biggest jump to here
    keepUp: 0.84, // least speed down the line, as a fraction of the pocket's. Below 1, airs cost you ground
    spinRate: 6, // rad/s
    flipRate: 5.2,
    rotateResponse: 9, // how quickly rotation starts and stops
    alignAssist: 1.9, // hands off, you straighten up this fast, rad/s
    cleanDeg: 35, // landing this straight is clean
    sketchyDeg: 70, // up to here you survive, wobbling. Beyond = wipeout
    foamCrash: 0.3, // landing in whitewater deeper than this = wipeout
    cleanSpeed: 14, // you leave a clean landing at least this fast
    sketchySpeed: 10,
    sketchyWobble: 0.8,
    landHeadingDeg: -24,
    kickOutTime: 0.15, // hold climb + S this long at the lip to leave over the back
  },

  /** One run of the game. */
  session: {
    seconds: 180,
    clockWhileWaiting: false, // does the clock run while you sit waiting for a wave?
    lastSeconds: 10, // the clock turns red and ticks
    overPause: 0.7, // seconds before Space works on the end screen
  },

  /** Things to dodge, bonk and jump through. Radii in metres. */
  toys: {
    firstAfter: 30, // metres of wave before the first one appears
    gapMin: 42, // metres of wave between one group and the next
    gapMax: 66,
    spawnAhead: 95, // how far ahead of the pocket they appear
    swallowedAt: -1, // the whitewater eats them this far ahead of the break
    turtlesFrom: 2, // first wave of a run with turtles
    surfersFrom: 3, // and with other surfers
    // How often each one comes up, relative to the others
    weights: { balls: 3, slalom: 2.5, ring: 3, turtle: 2, surfer: 1.8 },
    laneMin: 0.22, // lanes on the face: 0 = crest, 1 = trough
    laneMax: 0.8,
    slalomHigh: 0.25,
    slalomLow: 0.72,
    buoyGap: 17,
    ballGap: 6,
    hitRadius: { buoy: 1.1, ball: 1.9, turtle: 1.4, surfer: 1.5 },
    nearRadius: { buoy: 3.4, ball: 0, turtle: 3.4, surfer: 3.6 }, // passing this close is a near miss
    ringRadius: 2.3,
    ringForgive: 0.9, // you may be this far outside it and still count
    ringHeight: 2.4, // above the crest
    ringOut: 2.2, // in front of the crest
    surferPace: 0.55, // fraction of the wave's speed they manage
    surferWander: 0.14, // how far they drift up and down, in lanes
    turtleWander: 0.08,
    warnDistance: 34, // shout about a hazard from here
    warnWidth: 5,
    buoySlow: 0.72, // clipping a buoy leaves you this much of your speed
    buoyWobble: 0.7,
    kickUp: 11, // how things fly when hit
    kickOut: 6,
    gravity: 15,
    flyTime: 2.5, // seconds before a hit toy disappears
  },

  /** Points. All of them go into the ride's pot, multiplied when you bank it. */
  score: {
    perSecond: 10,
    perMetre: 1,
    pocketPerSecond: 25,
    barrelPerSecond: 400, // doubled at the deepest point
    barrelExit: 500,
    airPerSecond: 100,
    spin360: 300,
    flip: 450,
    cleanLanding: 100,
    sketchyFactor: 0.5, // fraction of a trick's points kept on a sketchy landing
    repeatFactor: 0.4, // the same trick twice running pays this much, and does not grow the multiplier
    maxMultiplier: 10,
    buoy: 60, // first buoy, then double, then triple
    slalom: 300,
    ball: 80,
    ring: 400,
    nearMiss: 200,
  },

  /** Paddling in. */
  paddle: {
    startDistance: 17, // metres in front of the crest when it is time to paddle
    startAhead: 10, // metres down the line from where it will break
    minAhead: 5, // how close to the peak you may paddle
    maxAhead: 20, // and how far from it
    stroke: 0.88, // speed gained by each tap of W
    maxSpeed: 5.2,
    drag: 1.35, // how quickly you slow down between strokes
    startHeadingDeg: -62, // -90 = straight at the beach, 0 = down the line
    minHeadingDeg: -90,
    maxHeadingDeg: -15,
    turnRate: 1.6,
    catchPull: 3, // how hard the face pulls you along. Higher = easier to catch
  },

  /**
   * The pop-up. Hit the green or the wave rolls on without you. Timing is a
   * fraction of `duration`: 0 = just caught it, 1 = too late.
   */
  popup: {
    duration: 1.25, // seconds for the marker to cross the bar
    sweetStart: 0.5, // the green zone. 0.15 wide = about a fifth of a second
    sweetEnd: 0.65,
    dropTo: 0.5, // how far down the face you slide meanwhile (0 crest, 1 trough)
    dropRate: 1.6,
    speed: 18, // you stand up going this fast
    headingDeg: -28, // pointing down the face as you stand
    standRate: 9, // animation speed
  },

  /** What ends a ride. */
  danger: {
    foamTime: 0.75, // seconds of full whitewater before it knocks you off
    foamRecover: 0.7, // seconds to shake it off once clear
    loseStart: 15, // metres ahead where you begin to lose the wave
    loseFull: 32, // and where you lose it fastest
    loseTime: 2, // seconds to lose it at the fastest
    flatWeight: 0.8, // sitting on the flat also loses it, at this rate
    loseRecover: 1.2, // seconds back on the power to recover fully
    warnAt: 0.3, // warn the player once a meter passes this
    wobbleSteer: 0.45, // steering lost while wobbling
    wobbleTime: 1.2, // seconds a full wobble takes to settle
  },

  wipeout: {
    duration: 1.3, // seconds of tumbling before you paddle again
    launchUp: 8.5,
    launchOut: 3.5, // towards the beach
    keepSpeed: 0.45, // fraction of riding speed kept
    gravity: 17,
    spin: 9, // rad/s
    bounce: 0.42,
    waterDrag: 2.6,
    boardUp: 11,
    boardSide: 3.5,
  },

  rideEnd: {
    duration: 1.8, // seconds before the next wave comes by itself
    missedDuration: 2.2, // if you never stood up: long enough to watch it roll away
    coastDrag: 1.4,
  },
  /** Seconds before Space can skip a wipeout or ride summary. */
  skipAfter: 0.4,
  /** White-out between waves, each way, in seconds. */
  fadeTime: 0.22,

  /** The sweet spot, measured in metres ahead of the breaking point. */
  pocket: {
    center: 6, // best place to be
    reachAhead: 17, // how far the power reaches towards the shoulder
    reachBehind: 9, // how quickly it vanishes towards the foam
  },

  /** What makes the board go. */
  speed: {
    min: 4,
    max: 30,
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

  /** Soft walls that keep you on the wave. */
  bounds: {
    lipZone: 2.4, // within this distance of the crest you get turned back down
    lipTurnRate: 9, // how hard
    lipMin: 0.5, // closest you can get to the crest
    flatStart: 0.85, // the flat begins here (fraction of faceWidth)...
    flatFull: 1.3, // ...and is completely flat from here
    flatReturn: 5, // on the flat, the wave catches you up at this speed
    flatMax: 9, // furthest out in front of the face you can get
    foamPush: 5, // whitewater shoves you back out at this speed
    foamSpeed: 13, // and winds you back up to this speed
    foamStraighten: 2, // while swinging your nose back down the line this fast
    foamMax: 7, // deepest into the whitewater you can get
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
    minWideFov: 58, // tall, narrow screens zoom out until they see at least this wide
    maxFov: 96,
    /** C switches between these. They multiply distance and height. */
    views: [{ name: 'near', distance: 1, height: 1 }, { name: 'far', distance: 1.75, height: 2 }],
    fovSpeedKick: 17, // extra degrees at max speed
    fovRate: 3,
    speedPullback: 2.2, // drops back this far at max speed
    // In the air: back a little to show the whole trick
    airDistance: 2.6,
    airRate: 3,
    // In the barrel: tucked in close behind the surfer, under the lip
    barrelDistance: 4.2,
    barrelHeight: 0.75,
    barrelSide: 0.5,
    barrelLook: 6,
    barrelRate: 4.5,
    barrelClearance: 0.45, // from the water below and the roof above
    // Pulled back while paddling, turned to show the wave coming
    paddleDistance: 3.5, // extra metres back
    paddleHeight: 1.6, // extra metres up
    paddleBiasDeg: 24, // extra turn towards the wave
    paddleRate: 2.2, // how fast it blends in and out
    shake: 0.55, // metres, wipeouts only
    shakeTime: 0.45,
    rollDeg: 5.5, // tilt at full carve
    rollRate: 4.5,
    clearance: 1.1, // never closer to the water than this
    lipClearance: 1.6, // stay this far in front of the falling lip
  },

  /** Touch controls. */
  touch: {
    swipeDistance: 42, // pixels upwards that count as a swipe
    swipeTime: 0.4, // and it must happen within this many seconds
    newButtonDelay: 0.25, // a button that just appeared ignores you this long, so paddling taps cannot press it
  },

  /** Draws fewer pixels if the device cannot keep up. See render/quality.ts. */
  quality: {
    maxPixelRatio: 2, // phones report 3 or more, but nobody can see the difference
    lowFps: 50, // below this, lower the resolution
    step: 0.8, // each step keeps this much of the width and height
    minScale: 0.5, // never blurrier than this
    worthIt: 1.1, // the lowest resolution must be this much faster, or we go back to full
    window: 1.5, // seconds measured before deciding
    settle: 1, // seconds ignored after loading and after each change
  },

  /** Volumes, 0 to 1. */
  audio: {
    master: 0.8,
    ocean: 0.34,
    roar: 0.4,
    hiss: 0.22,
    whoosh: 0.5,
    effects: 0.6,
    menuVolume: 0.35, // the wave behind the menus
    openHz: 18000, // everything passes this filter...
    muffledHz: 480, // ...which closes to here inside a barrel
  },

  /** Spray and trail. */
  spray: {
    maxParticles: 700,
    carveRate: 260, // drops per second in a full-power carve
    cruiseRate: 26, // drops per second just riding fast
    pocketBoost: 0.9, // extra spray in the sweet spot
    stallRate: 110, // drops per second while stalling
    lipHitRate: 260, // drops per second while smacking the lip
    foamRate: 60, // mist thrown up where the lip lands
    fan: 5.5, // sideways throw
    lift: 5, // upward throw
    inherit: 0.4, // fraction of the board's velocity the drops keep
    gravity: 13,
    life: 0.85,
    size: 0.17,
    splashDrops: 70, // in a full-size splash
    splashSpeed: 6.5,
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
    strokeRate: 8, // paddling arm speed
    squash: 0.2, // squash and stretch on pop-ups and landings
    squashSpring: 190, // how fast it springs back
    squashDamping: 11, // how soon it settles
    tuck: 0.6, // crouch in the air and in the barrel
    absorbRate: 4, // how fast the knees recover after a landing or a driving turn
  },

  /** Physics is cut into steps no longer than this, so feel is the same at any FPS. */
  maxStep: 1 / 120,
  /** Longest frame we simulate, e.g. after switching tabs. */
  maxFrame: 0.1,
};

export type Tuning = typeof tuning;
