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
    startAt: -28, // you begin the game here
    lineupFrom: -64,
    lineupTo: 30, // inside of where waves break, but one waits for you if you swim for it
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
    breath: 3, // seconds you can stay down. Then you pop up by yourself
    diveDepth: 2.6,
    offBottom: 0.7, // but never closer to the sand than this
    diveSpeed: 1, // extra speed while under
    safeDepth: 0.7, // whitewater cannot touch you below this
    hitFoam: 0.75, // only solid white water knocks you over
    hitHeight: 1.3, // and how high the wave, m. Smaller ones are harmless
    hitReach: 0.55, // the foam hits you this far down the face (0 crest, 1 trough)
    immune: 2.6, // seconds after a fall or a ride in which nothing hits you
    washTime: 2.1, // seconds it carries you along if it does hit you
    diveNow: 0.9, // ...and "dive!" from here
    firstWave: 100, // when you start, the first wave is this far out: about 12 seconds away
    backWave: 50, // the same after you press R: you know the way by now
  },

  /** Fish, turtles and dolphins. */
  life: {
    // Everybody keeps away from people
    shoalSees: 13, // metres. Come closer and the whole shoal swims off...
    shoalFlee: 6.5, // ...this fast, m/s
    fishFear: 5.5, // closer than this and each fish darts away...
    fishDash: 9, // ...this fast
    turtleSees: 11,
    turtleFlee: 7, // you swim 5
    // With nobody about
    shoalSpeed: 0.7,
    fishSpeed: 1.6,
    turtleSpeed: 1.2,
    turtleAir: 22, // seconds between breaths, about
    outOfSight: 62, // metres. Under water you cannot see this far
    // Dolphins
    dolphinsFirst: 45, // seconds of riding until the first visit...
    dolphinsMin: 80, // ...and until the next ones. A whole ride is about 30
    dolphinsMax: 170,
    dolphinsStay: 10.5, // seconds they surf with you
    dolphinsUntil: 200, // they turn back when the wave gets this close to the beach (world x)
    dolphinWeave: 1.1, // how quickly they swing up and down the face, rad/s
    dolphinJump: 2.4, // metres
    dolphinLeap: 1.25, // seconds in the air
  },

  /** Time of day. */
  sky: {
    startHour: 8, // you begin on a fine morning
    hoursPerMinute: 2.7, // how fast the day goes by
    eveningPace: 0.55, // from 17 to 20 o'clock it goes this much slower: sunsets are worth it
    nightPace: 1.5, // and at night faster
    wind: 0.0009, // how fast the clouds drift, in half turns round the horizon per second
    mackerel: 0.55, // little high clouds that come out for the sunset. 0 = none
    stars: 2600,
    milkyWay: 0.45, // how bright. 0 = none
  },

  /** The Magic Shake, and what comes after it. */
  trip: {
    keyBlur: 3, // the beach ball key after a shake: pixels of blur...
    keyDrift: 48, // ...and how many pixels it wanders about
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
    bumpReach: 2, // somebody else on a wave: you both go down
    shoveReach: 2.2, // paddling for the same wave: you shove them out of it
    jumpOver: 1.5, // higher than this and you sail over them
    slowed: 0.8, // speed left after a bump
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
    ballWin: 20000, // winning the beach ball game. A good wave is worth about 12,000
    ballWinMagic: 50000, // winning it after a Magic Shake
    petanqueWin: 20000, // beating Henri at pétanque...
    petanqueWinMagic: 50000, // ...and after a Magic Shake
    chessWin: 10000, // a chess puzzle at the first try...
    chessWinMagic: 25000, // ...and after a Magic Shake
    chessMistake: 0.6, // every wrong move leaves you this much of it
    ringsWin: 10000, // rings on enough pegs...
    ringsWinMagic: 25000,
    yogaPose: 1500, // for one yoga pose, held calmly from beginning to end
    yogaPerfect: 8000, // on top, for a whole class without falling over
    yogaMagic: 3, // yoga is worth this many times as much after a Magic Shake
  },

  /** Paddling in. */
  paddle: {
    // Catching a wave: swim for the beach when it arrives behind you
    aim: 0.4, // how much you must face the beach: 1 = straight at it, 0 = along it
    catchPull: 6, // how hard the face pulls you along. Higher = easier to catch
    letGo: 3, // how quickly that pull is gone when you stop swimming
    holdFrom: 30, // from this close by, a wave waits for you before it breaks
    peakFrom: 110, // from this far away...
    peakRate: 1.2, // ...the peak shifts along to suit you, this quickly
    startAhead: 10, // metres down the line from where it will break
    // The other surfers
    startDistance: 17, // metres in front of the crest when they start to paddle
    maxSpeed: 5,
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
    swimDistance: 9.8,
    swimHeight: 4,
    swimLook: 6,
    drinkDeg: 5, // it looks this way along the beach while you drink a shake, to see you from the side
    swimYawRate: 3,
    walkLift: 0.5, // on your feet you are taller
    swimRate: 2.6, // how fast it blends in and out
    diveCloser: 2.5, // under water it comes this much nearer
    diveHeight: 0.5, // just above you
    diveLookUp: 0.6, // looking up a little, at the wave going over
    distance: 10, // behind the surfer
    height: 3.8, // above the surfer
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
  /** What the camera makes of all the light. See render/picture.ts. */
  picture: {
    exposure: 1, // brighter or darker, like the opening of a lens
    shoulder: 0.58, // the film is honest up to here, and rolls off towards white above it
    blacks: 0.012, // how much the darkest shadows sink
    contrast: 0.12, // 0 = soft, 1 = harsh
    saturation: 1.12, // 1 = as it is, 0 = black and white
    shadows: '#f1fbff', // a breath of teal in the dark parts...
    highlights: '#fffaf0', // ...and of warmth in the bright ones
    nightEyes: 0.45, // by moonlight we hardly see colours, only blue. 0 = we do
    bloom: 0.4, // how much very bright things glow...
    bloomFrom: 1.3, // ...and how bright they must be. 1 = white paper in the sun
    corners: 0.25, // darker corners
    fill: 1, // soft light from everywhere. The sky's reflections do the rest
    reflections: 1, // how strongly things mirror the sky
    reflectEvery: 0.2, // hours of game time between two pictures of the sky for that
    shadowReach: 34, // metres of shadow each way from the surfer
    shadowPixels: 2048,
    shadowSoft: 1.8, // how blurred the edges of shadows are, in shadow pixels
    rim: 0.55, // the low sun shining round everybody from behind
    fogNear: 70, // metres. Things start to turn into haze here...
    fogFar: 1350, // ...and from here on there is nothing else. The sea ends a little before that, which leaves a clean horizon
    samples: 4, // smooth edges. 0 = jagged but faster
    bloomSteps: 5, // how wide the glow spreads. Each step is twice as wide as the one before
    cheapBelow: 0.7, // slow machines draw fewer pixels. Below this part of the full sharpness the picture also gets...
    cheapSamples: 2, // ...rougher edges...
    cheapBloomSteps: 3, // ...and a smaller glow
  },

  /** The hills far away. See render/mountains.ts. */
  mountains: {
    haze: 0.06, // how much of them the air swallows per kilometre
    sun: 1.25, // they get a little more sun than the beach. 1 = the same...
    lowSun: 2, // ...and this much at the end of the day, when they glow
    cloudShadows: 0.6, // how dark the shadows of the clouds on them are. 0 = none
  },

  /** The beach. Looks only: where things stand is decided in wave/beach.ts. Metres, unless it says otherwise. */
  beach: {
    dry: '#d2b78a', // the colour of dry sand...
    wet: '#8a6f4d', // ...and of wet sand
    mirrorTo: 6.5, // sand is so wet that it mirrors the sky up to about here...
    wetTo: 10.5, // ...and dry from here
    inTheWay: 6.5, // the shack is not drawn while the camera is this close to the middle of it
    footprints: 70, // so many of your own footprints are kept...
    printTime: 45, // ...for this many seconds
    printDepth: 0.55, // how dark they are. 1 = very
    contact: 0.62, // darkness where things touch the sand
    lampLight: 26, // how strongly the shack lights up the sand in front of it at night...
    lampDay: 0.12, // ...and how much of that is left by day
    lampReach: 17, // how far that light gets
    cupTurn: 0.5, // rad/s, the big cup on the roof
  },

  /** When the sea starts telling you things. Seconds. See game/cues.ts. */
  cues: {
    catchFrom: 9, // a wave this far off starts to show you where to be...
    catchNow: 3, // ...and from here it says: swim
    diveFrom: 4, // white water starts to look dangerous
    closingFrom: 1.4, // a barrel warns you this long before it falls shut
    ease: 6, // how quickly each sign fades in and out
  },

  quality: {
    maxPixelRatio: 2, // phones report 3 or more, but nobody can see the difference
    lowFps: 50, // below this, lower the resolution
    step: 0.8, // each step keeps this much of the width and height
    minScale: 0.5, // never blurrier than this...
    minPixelRatio: 0.8, // ...and never fewer real pixels than this per pixel of the page. 1 = as sharp as the text on an ordinary screen
    retry: 8, // smooth seconds until it tries to be sharper again. Doubles every time that was too much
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
    hum: 0.2, // dreamy chord after a Magic Shake
    echo: 0.5,
    menuVolume: 0.35, // the wave behind the menus
    openHz: 18000, // everything passes this filter...
    muffledHz: 480, // ...which closes to here inside a barrel
  },

  /** Water in the air, and foam behind you. Looks only. */
  spray: {
    handRate: 130, // drops per second from the hand you trail through a barrel
    /**
     * Four kinds of water in the air. See render/particles.ts.
     *   max: how many at once | gravity: m/s^2 | drag: how quickly the air has hold of it
     *   life: seconds | size, grow: metres across at first, and at the end this many times more
     *   stretch: how long flying pulls it | thick: 0..1 | soft: does it melt into the water, or fall back in?
     */
    kinds: {
      drops: { max: 460, gravity: 13, drag: 1.1, life: 0.85, size: 0.85, grow: 1.8, stretch: 0.09, thick: 0.9, soft: false },
      threads: { max: 150, gravity: 12, drag: 0.9, life: 0.6, size: 0.8, grow: 1.7, stretch: 0.1, thick: 0.75, soft: false },
      mist: { max: 130, gravity: 0.7, drag: 2.4, life: 1.7, size: 1.3, grow: 3, stretch: 0, thick: 0.32, soft: true },
      bursts: { max: 150, gravity: 7, drag: 1.5, life: 0.85, size: 1.4, grow: 2.2, stretch: 0.07, thick: 0.75, soft: true },
    },
    breeze: 4, // m/s. It blows out to sea, so it lifts spray off the back of a wave
    rim: 2.2, // how brightly spray shines with the sun behind it
    gold: 0.9, // and the warm light on it in the pocket

    // From the board. `Rate` = puffs per second
    carveRate: 170, // in a full-power carve
    cruiseRate: 16, // just riding fast
    pocketBoost: 0.7, // extra in the sweet spot
    stallRate: 45,
    lipHitRate: 120, // while smacking the lip
    fan: 7, // sideways throw, m/s
    lift: 9, // upward throw
    inherit: 0.4, // fraction of the board's velocity the water keeps
    boardMist: 0.4, // mist left behind by splashes is thin...
    boardMistLife: 0.5, // ...and soon gone, so no grey clouds stay on the face
    curtainLife: 0.9, // seconds the crown round a splash hangs in the air
    curtainGravity: 9.5,

    // Splashes
    splashSpeed: 9, // m/s, for the biggest
    splashDrops: 34,

    // The waves themselves
    feather: 110, // puffs per second blown off the top of the next wave
    crest: 12, // and off your own, near the breaking point
    lipLanding: 55, // where the lip hits the water
    front: 24, // explosions per second along the white water
    frontReach: 46, // metres each way from you
    barrelMist: 9,
    spit: 130, // blown out past you as a barrel shuts
    spitSpeed: 15, // m/s
    drips: 45, // from the ceiling
    bead: 80, // along the lip when you can jump

    // The wake
    trailLife: 2.1, // seconds the wake lasts
    trailDrift: 1.6, // it is drawn up the face at this speed
    trailWidth: 0.3, // half as wide as this at the board, metres
    trailSpread: 1.25, // and this much wider at the end
    trailFoam: 0.95, // 0..1 how much foam
    trailGlow: 0.4, // 0..1 how light the water with bubbles in it gets
    swimWake: 0.55, // how strong all that is while you swim

    // The beach
    swashFoam: 0.62, // 0..1 how much foam on the front of the water
    swashLinger: 5, // seconds the line it leaves behind stays on the sand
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
    tubeRate: 5, // how quickly you fold up when the barrel closes over you
    arm: 0.72, // in there a hand reaches this far for the water...
    armDown: 0.6, // ...this much down...
    armBack: 0.3, // ...and this much back
    stride: 0.4, // how far the legs swing when walking
    kneeLift: 0.3,
    runLean: 0.16, // leaning into a jog
    absorbRate: 4, // how fast the knees recover after a landing or a driving turn
  },

  /** How people look. Their shapes come from tools/bake_people.py. */
  people: {
    size: 1.4, // bigger than life, so that you read well from the camera
    near: 20, // metres: closer than this people get their good shape, and a shadow
    behind: 9, // metres behind the camera before we stop drawing somebody
    sitDeep: 0.17, // metres a board sinks when you sit on it
    dryTime: 25, // seconds on the sand until clothes and hair are dry
    blinkEvery: 3.6, // seconds, more or less
    blinkTime: 0.16,
    hairSwing: 0.5, // how far loose hair swings behind a moving head, radians at most
    hairSpring: 60,
    hairDamping: 7,
    landingShadow: 0.42, // how dark the spot is where you will land
  },

  /** Throwing things, see game/throwing.ts. Metres, seconds, radians. */
  throwing: {
    turnRate: 0.16, // how quickly A and D turn your aim...
    turnMax: 0.6, // ...and how far
    fill: 1.55, // seconds of holding W for a throw with all your strength
    shortest: 0.12, // shorter than this was no throw
    tremble: 0.011, // how much your aim wanders by itself
    magic: 3, // times that after a Magic Shake
    gravity: 9.8,
    slope: 0.55, // how much a rolling boule feels the slopes of the beach. 1 = all of it
    handAhead: 0.55, // where it leaves your hand
    handRight: 0.32,
    handHigh: 1.25,
    // The camera: behind you...
    viewBack: 4.6,
    viewSide: 1.9,
    viewUp: 3.5,
    // ...and where it lands
    watchBack: 4.2,
    watchUp: 3.4,
    fade: 0.8, // the white flash when a game starts, 0..1
    viewRate: 3.2, // how quickly it goes from one to the other
    line: [1.4, 4.2], // the line on the sand that shows your aim, from and to
  },
  /** The chess player on the beach. See game/chess.ts. */
  chess: {
    reach: 3.2, // metres from the table: close enough to sit down
    square: 0.09, // metres, one square of the board
    yourMove: 0.62, // seconds from picking a square to the piece standing there
    hisMove: 1.25,
    show: 1.1, // seconds you see a new puzzle before he makes his move
    shake: 1.35, // seconds he shakes his head at a wrong move
    solved: 4.2, // seconds for the handshake, then comes the next puzzle
    standUp: 1.5, // metres behind your seat: there you are when you leave, with the sunbed in front of you
    think: 7, // seconds between his moves while he plays alone
    // The camera: a little above your eyes. Metres from the middle of the board, back and up
    viewBack: 0.78,
    viewUp: 1.2,
    viewFrom: 0.44, // it sees the table from here on: metres from the middle, towards you
    viewFov: 60, // degrees from top to bottom, or more...
    viewWide: 0.84, // ...until so many metres fit in from left to right. On a phone held upright
  },
  petanque: {
    reach: 5.5, // metres from the middle line: close enough to join in
    each: 3, // boules for each player
    points: 3, // so many win
    size: 0.2, // a boule, across
    jackSize: 0.11,
    jackWeight: 0.2, // a boule weighs 1
    bounce: 0.55, // of boules against each other
    boule: { speed: [4.6, 9.4], up: 0.66, keep: 0.42, drag: 2.3 }, // m/s at no strength and at all of it, how steep, what is left of it after landing, and what the sand takes away
    jack: { speed: [4, 9], up: 0.6, keep: 0.3, drag: 1.6 },
    sweet: 0.03, // half of the green part on the bar
    apart: 1.7, // between the two of you
    length: 13, // of the pitch
    width: 4.2,
    jackFrom: 6.4, // the jack is between here...
    jackTo: 9.2, // ...and here
    jackSide: 0.9, // and this far to the left or right
    // How good the others are: how far off they aim (radians) and how far off their strength is. Smaller = better
    henri: [0.006, 0.008],
    idle: [0.03, 0.045], // while you are not playing
    shootAt: 0.17, // closer than this to the jack, and Henri may try to knock your boule away...
    shootChance: 0.6, // ...this often
    countTime: 2.6, // seconds to look at the result
    pickTime: 2.2,
    overTime: 3.4,
  },
  // Three in a row with rings, see game/ringToss.ts
  rings: {
    reach: 5.5, // metres from the middle: close enough to join in
    near: 3.6, // from you to the first row of pegs
    apart: 1.1, // from one peg to the next
    players: 2.5, // between you and Kai
    middle: 3, // from where you throw to the middle of the whole place
    pegHigh: 0.42,
    inner: 0.2, // the hole of a ring: how far off you can be
    outer: 0.29,
    thick: 0.06,
    pool: 16, // rings: nine for the pegs, and so many that missed stay on the sand
    up: 0.8, // radians, how steeply they fly
    ring: { speed: [4, 9], up: 0.8, keep: 0.15, drag: 5 },
    // Your throw
    fill: 1.05, // seconds for the circle from the near end of a lane to the far end. Less = harder
    sweep: [2.6, 6.4], // where those ends are
    tremble: 0.04, // metres the circle wanders sideways by itself. Three times that after a Magic Shake
    // Kai
    mind: 0.95, // how often he sees the best peg
    miss: [0.145, 0.08], // metres he is off, along and across. Smaller = better
    idleMiss: [0.17, 0.09], // the same while you are not playing
    // The rest
    introTime: 3, // seconds that say what to do
    pickTime: 1.8,
    overTime: 3,
    viewBack: 2.1, // the camera: this far behind you, and in the middle between you two...
    viewUp: 3.5, // ...this high above the sand...
    viewAt: 0.15, // ...looking at the first row of pegs, this high
  },

  /** People walking about on the beach, see game/beachLife.ts. Looks only. Metres and seconds; [from, to] = something in between. */
  // The beach ball game. [first, last] = at the first hits, and when it is as hard as it gets
  ball: {
    reach: 6.5, // metres from the middle of their ring: close enough to join in
    ring: 3.3, // from the middle to each player
    flight: [1.55, 0.62], // seconds from one to the next
    window: [0.18, 0.07], // seconds too early or too late that still count
    readTime: [1.3, 0.58], // seconds before it arrives that you see the key
    heatHits: 14, // after this many hits it is about two thirds of the way to `last`
    coolDown: 0.65, // how much of that stays after somebody dropped it
    perfect: 0.38, // the middle part of the window: a smash...
    smash: 0.85, // ...which flies in this much of the time...
    smashMistakes: 2.6, // ...and makes them miss this much more often
    mistakes: [0.0025, 0.05], // how often the others miss. Less = longer games, and harder to win
    toYou: 0.5, // how often the ball comes to you...
    waitTurns: 2, // ...and at the latest after this many flights to others
    gravity: 5, // m/s2. It is a light ball
    serveAfter: 1.3, // seconds before a new ball
    pause: 1.6, // seconds after somebody dropped it
    viewDeg: 13, // the camera stands a little to one side, so that you do not hide who is across from you...
    viewUp: 1.6, // ...and this many metres higher than usual
    ringSize: 2.4, // the closing ring: how much bigger than the key one second before
    lostPause: 1.5,
    wonPause: 3.2,
  },
  /** The yoga class, see game/yoga.ts. */
  yoga: {
    reach: 8, // metres from the middle of the class: close enough to join in
    start: 3.2, // seconds of standing still before the first pose
    step: 7.5, // seconds from one pose to the next...
    move: 1.9, // ...of which it takes this long to get into it
    rest: 19, // seconds of peace between two classes, while the teacher walks round
    lag: [0.5, 1.3], // seconds the others are behind the teacher
    end: 4, // seconds of Namaste
    // Your balance: 0 = upright, 1 = you fall over
    tip: 2.6, // how quickly a lean gets worse by itself
    push: 5.2, // how hard A and D push
    drag: 1.5,
    gust: 1.5, // how much you sway without doing anything
    calm: 0.3, // up to here a lean costs no points
    magic: 1.6, // times the sway after a Magic Shake
    sit: 2.4, // seconds on your bottom after a fall
    tooLazy: 2, // poses in a row you do nothing at all: then you get up and leave
    // The picture
    lean: 0.5, // how far a body leans
    follow: 4.2, // how quickly bodies move from pose to pose
    viewDeg: 13, // the camera stands a little to one side, so that you see the teacher between two students...
    viewUp: -0.5, // ...this many metres higher than usual...
    viewCloser: 2.6, // ...and closer
  },
  beachLife: {
    parties: 16, // groups of one to three people...
    apart: 20, // ...with about this much coast each. More parties or less room = busier
    lazy: 0.6, // how often they sit down instead of walking on. 1 = nearly always
    roam: 22, // how far they go from the middle of their piece of coast
    low: 7.5, // from the waterline up the beach: this is where they are...
    high: 24, // ...up to here
    pace: 1.75, // m/s, a stroll
    turnRate: 3.4, // rad/s
    room: 0.95, // nobody comes closer to anybody than this
    seeFrom: 28, // strollers walk over to others this close by...
    meetFrom: 3.2, // ...and here they stop for a chat...
    meetAgain: 40, // ...and then not again for a while
    chatTime: [12, 28],
    restTime: [35, 80],
    throwing: 4.6, // from one player to the other
    throwHeight: 1.5, // how far the ball goes up on the way
    ballSize: 0.62,
    orderTime: 5, // at the shack
    cupTime: [50, 90], // how long a shake lasts
    noticeFrom: 9, // this close they look up when you walk by
    shyTime: [18, 40], // until they do it again
    stepAside: 1.8,
    flipTime: 1.9, // to toss your hair...
    flipEvery: [7, 20], // ...and from one time to the next
    modelWalk: 0.05, // how far their feet are from one straight line. Ordinary people: 0.085
  },

  /** Under water: what it looks like down there. Looks only. See render/underwaterLight.ts, seaFloor.ts and sealifeView.ts. */
  under: {
    // The water
    sight: 60, // metres. At this distance most of a thing is gone in the haze
    light: 1.8, // the sun down there is brighter than it should be, so that you can see the reef
    absorb: [0.045, 0.017, 0.011], // red, green and blue light lost per metre of depth
    hazeDeep: '#03364f', // the colour of the water when you look down...
    hazeLight: '#5fd0d8', // ...and when you look up
    // The dancing web of light on the bottom
    caustics: 0.95, // 0 = none, 1 = as strong as real ones
    moonCaustics: 0.3, // what is left of them at night
    causticsFade: 26, // metres of depth over which they get weak
    // Rays of sun, drifting specks, bubbles
    rays: 0.34,
    specks: 0.5,
    bubbles: 60, // when you dive in...
    breath: 9, // ...and per second from then on
    // The animals
    turtleSize: 1.35, // length of the shell, m
    dolphinSize: 4.3, // m
    dolphinArch: 1.35, // 1 = the body follows its path exactly, more = a bit of drama
    fishSize: 1,
    fishBeat: 4.5, // tail beats faster per m/s
    // The reef
    rocks: 1, // 0 = bare sand, 1 = as many as there is room for
    corals: 1,
    reefSight: 62, // metres. Nothing further away than this gets drawn
    coralSight: 48, // smaller things sooner
  },

  fadeTime: 0.5, // seconds to fade in when you start over

  /** Physics is cut into steps no longer than this, so feel is the same at any FPS. */
  maxStep: 1 / 120,
  /** Longest frame we simulate, e.g. after switching tabs. */
  maxFrame: 0.1,

  /** How the water looks. Looks only: its shape is in `wave` and `sea`. See render/waterShader.ts. */
  water: {
    deep: '#05323f', // straight into the deep
    body: '#0a6474', // and the water of the wave itself
    thin: '#2fc7b0', // where the sun gets through
    glow: '#9df0d0', // and where it gets through best, like the lip
    dull: '#557c86', // far out on the shoulder, where the wave has no power
    foam: '#f4f7f4',
    foamShade: '#7cb2ca', // foam in its own shadow
    ember: '#ff7a2e', // time is up
    ripples: 1, // how rough the surface is. 0 = a mirror
    murk: 0.24, // how quickly the bottom disappears, per metre of water
    glitter: 1, // sparks of sun
    sunThrough: 1, // how much light comes through a crest
    lumps: 1.9, // how lumpy broken water is, metres
    tumble: 4.2, // how fast it rolls down the front, m/s
    oldFoam: 0.28, // patches of lace still afloat from earlier waves, 0..1
  },
};

export type Tuning = typeof tuning;
