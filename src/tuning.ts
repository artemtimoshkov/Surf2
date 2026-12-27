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
    foamHeight: 0.5, // whitewater height (fraction of `height`)
    foamLength: 215, // the wall of whitewater is never longer than this
    foamSpread: 5, // it also spreads back the other way along the coast, m/s
    backShoulderClean: 80, // before it breaks, this side slopes away gently
    backShoulder: 20, // the unbroken water beyond that takes this long to settle

    // The visible throwing lip
    lipStart: 3.5, // starts pitching this far ahead of the break
    lipThrow: 2.7, // how far it crumbles down the face. Barrels have their own, see `barrel`

    chopFlat: 0.16, // small ripples on flat water
    chopFace: 0.05, // and on the face
  },

  waveLife: {
    breakTime: 1.3, // seconds from starting to break to breaking at full power
    noJumps: 0.55, // once it has shrunk to this fraction there is nothing left to jump off
    rideIn: 0.75, // and from here the board swings round to face the beach
    rideInDeg: -62, // that way. -90 = straight at it
  },

  /**
   * The coast, in world X: metres from the reef where waves break, towards the
   * beach. The reef and everything around it repeats every `spotGap` metres.
   */
  coast: {
    shore: 240, // the waterline. Further = longer rides, and a longer swim out
    spotGap: 320, // from one surf spot to the next
    breakAt: 6, // a wave nobody catches breaks here
    growFrom: -210, // swells start to feel the bottom here...
    growTo: -45, // ...and are full size here
    swell: 0.3, // size far out at sea (fraction)
    dieFrom: 62, // metres before the shore where waves start to shrink
    atShore: 0.24, // how much is left when they reach the waterline
    runUp: 15, // and they run this far up the sand
    // The line-up: where you can catch waves, and where the other surfers float
    lineupFrom: -64,
    lineupTo: 4,
    lineupWide: 42, // metres each way along the coast
    lineupMiddle: -30,
    crowdX: -38, // the other surfers float from here...
    crowdDeep: 15, // ...to this much further out
    crowdFrom: -14, // and from here to there along the coast, measured from the middle of the spot
    crowdTo: 38,
    demoAt: 40, // where the wave behind the title screen breaks
  },

  /** The train of waves. */
  sea: {
    spacing: 128, // metres from one wave to the next. 128 = one every 16 seconds
    reach: 420, // waves exist this far each way from you
    betweenHeight: 1.7, // lower swells halfway between
    betweenThickness: 9,
    patchLength: 0.021, // how quickly those rise and fall along their length
  },

  /** Swimming about on your board. */
  swim: {
    speed: 5, // m/s. Waves do 8, so they always leave you behind
    backSpeed: 1.5,
    startStop: 2.2, // how quickly you get going and glide to a stop
    turnRate: 1.9, // rad/s
    sitAfter: 0.7, // seconds of doing nothing before you sit up
    diveDown: 0.33, // seconds to get under
    diveUp: 0.4, // and to come back up
    breath: 7, // seconds you can stay down. Then you pop up by yourself
    diveDepth: 2.6,
    offBottom: 0.7, // but never closer to the sand than this
    diveSpeed: 1, // extra speed while under
    safeDepth: 0.7, // whitewater cannot touch you below this
    hitFoam: 0.4, // how white the water has to be to knock you over
    hitHeight: 1.3, // and how high the wave, m. Smaller ones are harmless
    hitReach: 0.55, // the foam hits you this far down the face (0 crest, 1 trough)
    immune: 2.6, // seconds after a fall or a ride in which nothing hits you
    washTime: 2.1, // seconds it carries you along if it does hit you
    warnTime: 2.6, // "wave coming" this long before it hits...
    diveNow: 0.9, // ...and "dive!" from here
    firstWave: 20, // when you start, the nearest wave is this far out from you, so the next one is a while off
  },

  /** Fish, turtles and dolphins. */
  life: {
    shoalSpeed: 0.7, // m/s, how fast a whole shoal drifts about
    fishSpeed: 1.6,
    fishFear: 4.5, // metres. Closer than this and they dart away...
    fishDash: 9, // ...this fast
    outOfSight: 62, // metres. Under water you cannot see this far
    turtleSpeed: 1.2,
    turtleSees: 11, // swim this close to one, and it comes along
    turtleGap: 2.6, // but keeps this far from you
    turtleAir: 22, // seconds between breaths, about
    dolphinsFirst: 9, // seconds of riding until the first visit...
    dolphinsMin: 25, // ...and until the next ones
    dolphinsMax: 60,
    dolphinsStay: 9, // seconds they stay
    dolphinsUntil: 200, // they turn back when the wave gets this close to the beach (world x)
    dolphinJump: 3.1, // metres
    dolphinEvery: 1.9, // seconds from one leap to the next
  },

  /** Time of day and storms. */
  sky: {
    startHour: 8, // you begin on a fine morning
    hoursPerMinute: 2.7, // how fast the day goes by
    eveningPace: 0.55, // from 17 to 20 o'clock it goes this much slower: sunsets are worth it
    nightPace: 1.5, // and at night faster
    firstStorm: 110, // seconds until the first clouds gather
    gather: 28, // seconds for a storm to come in, and to clear
    stormMin: 50, // seconds it then lasts
    stormMax: 100,
    calmMin: 190, // seconds of fine weather after it
    calmMax: 330,
    stormWaves: 1.22, // waves born in a storm are this much bigger
    stormChop: 2.2, // and the water this much rougher
    flashMin: 9, // seconds between flashes of lightning
    flashMax: 24,
  },

  /** The Magic Shake, and what comes after it. */
  trip: {
    duration: 120, // seconds from the first sip until you are yourself again
    kickIn: 20, // of which this long to come up...
    fadeOut: 30, // ...and this long to come down
    drinkTime: 2.4, // seconds of slurping
    reach: 4, // metres from the counter where you can order
    // How strong each part is. 1 = full, 0 = off
    bend: 1, // the world wobbles
    melt: 1, // the whole picture swims and swirls
    colour: 1, // purple, and colours that drift
    sky: 1, // the kaleidoscope up there
    maxPixels: 1.6e6, // big screens melt at a lower resolution, which nobody will notice
    trails: 0.11, // seconds a moving thing leaves its ghost behind
    sound: 1, // echoes and the hum
  },

  /** The other surfers. */
  crowd: {
    perSpot: 8,
    swimSpeed: 5,
    walkSpeed: 4,
    diveTime: 1.5, // seconds under a wall of whitewater
    // Who gets which wave
    decideAt: -88, // decided when the wave is here, some 6 seconds before it arrives
    takes: 0.95, // chance that somebody takes a wave you are not waiting for
    joins: 0.4, // chance that a second one joins them
    rivals: 0.4, // chance that somebody wants yours
    rivalFrom: 34, // only from this close by, m
    rivalGap: 6, // they paddle in this far down the line from you...
    rivalClose: 1.3, // ...and come closer at this speed, m/s
    shoveLean: 0.25, // steer at least this hard towards them to win the shove
    shovedSpeed: 0.55, // speed you have left when they shove you
    lookFrom: 6, // they pull back from here if you are already up
    standAt: 3.2, // metres in front of the crest where they pop up
    // Paddling out right across your line while you ride
    crossGapMin: 10, // seconds of riding between one and the next
    crossGapMax: 28,
    crossTime: 8, // they set off this many seconds before you get there
    crossSpeed: 2.5, // tired arms. Slower also keeps them more in front of you than beside you
    crossSeen: 5.5, // the camera glances at them from this many seconds before
    crossMiss: 4, // metres they are off your line at most
    crossAhead: 11, // your line: this far ahead of the breaking point
    crossNearShore: 70, // nobody any more this close to the beach
    // Riding
    ahead: 9, // metres ahead of the breaking point
    aheadSecond: 8, // the second rider stays this much further ahead
    aheadShared: 15, // the same when you are on the wave as well
    shareMax: 9, // seconds they stay on your wave
    rideMin: 7,
    rideMax: 22,
    toBeach: 0.3, // chance they ride it all the way
    falls: 0.25, // chance of simply falling off
    airs: 0.45, // chance of a jump each time they are near the lip
    badLandings: 0.18,
    swingRate: 1.9, // rad/s, up and down the face
    low: 0.62, // lowest line (0 crest, 1 trough)
    high: 0.13,
    // Bumping into each other, metres between you
    room: 1.7, // floating
    crashReach: 1.15, // straight into somebody in the water: you both go down
    brushReach: 2.1, // a near miss makes you wobble
    bumpReach: 2, // on the same wave: you knock them off
    shoveReach: 2.2, // paddling for the same wave: you shove them out of it
    jumpOver: 1.5, // higher than this and you sail over them
    slowed: 0.8, // speed left after a bump
    warnTime: 2.2, // "surfer ahead" this many seconds before
    warnReach: 3,
  },

  /** On your own two feet, board under your arm. */
  walk: {
    speed: 6.5, // m/s, a cheerful jog
    backSpeed: 2.5,
    startStop: 6, // how quickly you get going and stop
    turnRate: 2.6, // rad/s
    kneeDeep: 0.6, // metres of water. Come in to here and you hop off and pick up the board
    swimDeep: 1.05, // wade out to here and you are swimming again
    wadeSlow: 0.45, // how much deep water slows your legs
    shove: 3.5, // whitewater pushes you up the beach at this speed
    furthest: 44, // metres from the water where the jungle stops you
    startInland: 9, // you begin the game here
    step: 1.25, // metres per step: sound, splashes and legs
    pickUp: 4.5, // how fast the board goes from under your feet to under your arm
  },

  /** Every wave is a little different. These scale the numbers in `wave` above. */
  variety: {
    minSize: 0.85,
    maxSize: 1.22,
    widthWithSize: 0.55, // 1 = big waves are just scaled up, 0 = big waves are much steeper
    minPace: 0.92, // multiplies peelSpeed
    maxPace: 1.08,
    bigSize: 1.1, // from here up it is announced as a big one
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

  /** Barrels: now and then the lip throws right over and makes a tunnel. */
  barrel: {
    first: 6, // seconds of riding before the very first one
    gapMin: 8, // and between one and the next. With the swim out, that is about one a minute
    gapMax: 20,
    notBefore: 4.5, // seconds a wave must have been breaking first
    formTime: 1.8, // your warning
    openTime: 6.5,
    closeTime: 2.2,
    shutAt: 0.45, // still holding S when it is this nearly closed: wipeout
    throw: 9.4, // how far out the roof reaches, m. The size of the tunnel
    taller: 0.12, // the wave stands up this much more
    reach: 17, // the mouth is this far ahead of the break
    fullReach: 11, // and it is a full tunnel from here back
    landing: 0.96, // where the falling water meets the face (fraction of the throw)
    coveredAt: 0.8, // lip progress that counts as a roof over your head
    // Hold S: in you go
    enterAt: 0.35, // S works once it is open this far
    enterFrom: 30, // and from this far in front of the mouth
    line: 0.45, // where you ride in there (0 crest, 1 the falling water)
    wander: 1.1, // metres A and D move you
    slideRate: 4,
    slideSpeed: 13, // m/s
    shallow: 8, // metres ahead of the break when you first get in
    deep: 3, // and after holding S for `deepTime`
    deepTime: 5,
    // Let go: out you come
    push: 10, // m/s
    exitSpeed: 17, // and you come out going at least this fast
    clear: 3, // you are left this far in front of the mouth
    pocketAhead: 13, // the wave's best push moves this far ahead too
    minTime: 0.5, // shorter visits do not count
    grace: 4, // seconds after a barrel in which you cannot lose the wave: it pushed you out there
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
    // Upward launch speed = baseLift + climbing speed x (speedLift + driveLift x drive).
    // Height grows steadily with how fast you hit the lip: a cold one is a hop,
    // and only a fast climb after several good swings gets near the top.
    baseLift: 2.2,
    speedLift: 0.24,
    driveLift: 0.36,
    jumpLift: 0.8, // plus this for using Space
    maxLift: 12, // m/s. With this gravity: 4.4 m above the lip
    gravity: 16.5, // lower = floatier
    landSmall: 0.14, // a tiny hop brings you back to here on the face (0 crest, 1 trough)
    landBig: 0.55, // and the biggest jump to here
    keepUp: 0.84, // least speed down the line, as a fraction of the pocket's. Below 1, airs cost you ground
    spinRate: 6.8, // rad/s
    flipRate: 6.2,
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
  },

  /** Paddling in. */
  paddle: {
    startDistance: 17, // metres in front of the crest when it is time to paddle
    startAhead: 10, // metres down the line from where it will break
    tooLate: 10, // turn round when it is closer than this and it just rolls under you
    peakFrom: 60, // from this far away...
    peakRate: 2.5, // ...the peak shifts along to suit you, this quickly
    readyTime: 3, // from this many seconds before that, W starts you paddling
    maxSpeed: 5, // holding W
    getGoing: 1.5, // how quickly you reach it. Lower = you must start earlier
    strokeEvery: 0.42, // seconds between strokes: splash and sound only
    startHeadingDeg: -62, // -90 = straight at the beach, 0 = down the line
    minHeadingDeg: -90,
    maxHeadingDeg: -15,
    turnRate: 1.6,
    selfTurn: 1.5, // how quickly the board swings to startHeadingDeg when you are not aiming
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
    // Swimming: straight behind you
    swimDistance: 8.5,
    swimHeight: 3.4,
    swimLook: 6,
    drinkDeg: 5, // it looks this way along the beach while you drink a shake, to see you from the side
    swimYawRate: 3,
    walkLift: 0.5, // on your feet you are taller
    swimRate: 2.6, // how fast it blends in and out
    diveCloser: 2.5, // under water it comes this much nearer
    diveHeight: 0.5, // just above you
    diveLookUp: 0.6, // looking up a little, at the wave going over
    distance: 7.6, // behind the surfer
    height: 2.7, // above the surfer
    side: 4.2, // towards the beach, so we look onto the face
    faceBiasDeg: 11, // view turned towards the wave, to keep the lip and pocket in shot
    glanceDeg: -30, // extra turn towards the beach when somebody is paddling out across your line
    glanceRate: 1.8,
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
    // A barrel is coming up: swing round in front of you for a moment, to look into its mouth
    showBiasDeg: 104,
    showBack: 5.5,
    showSide: -2,
    showAhead: 9,
    showTime: 1.6, // seconds it stays there once the barrel is open. S cuts it short
    showRate: 2.6,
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

  /** Click and drag to look around. */
  look: {
    speed: 0.0055, // radians per pixel
    minPitch: -0.5, // how far down you can bring the camera, radians
    maxPitch: 1.1, // and how far up
    returnAfter: 1.2, // seconds after letting go before it swings back, if you are moving
    returnRate: 2.5, // how fast it does
  },

  /** Touch controls. */
  touch: {
    dragFull: 70, // swimming: pixels sideways for the sharpest turn
    swipeDistance: 42, // pixels upwards that count as a swipe
    swipeTime: 0.4, // and it must happen within this many seconds
    newButtonDelay: 0.25, // a button that just appeared ignores you this long, so you cannot hit it by accident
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
    wind: 0.32, // in a storm
    rain: 0.16,
    hum: 0.2, // dreamy chord after a Magic Shake
    echo: 0.5,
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
    divePitch: 0.7, // how steeply the nose goes down and up, radians
    squash: 0.2, // squash and stretch on pop-ups and landings
    squashSpring: 190, // how fast it springs back
    squashDamping: 11, // how soon it settles
    tuck: 0.6, // crouch in the air and in the barrel
    stride: 0.42, // how far the legs swing when walking
    kneeLift: 0.26,
    runLean: 0.16, // leaning into a jog
    absorbRate: 4, // how fast the knees recover after a landing or a driving turn
  },

  fadeTime: 0.5, // seconds to fade in when you start over
  newsTime: 2.6, // seconds the HUD keeps telling you how the last wave ended

  /** Physics is cut into steps no longer than this, so feel is the same at any FPS. */
  maxStep: 1 / 120,
  /** Longest frame we simulate, e.g. after switching tabs. */
  maxFrame: 0.1,
};

export type Tuning = typeof tuning;
