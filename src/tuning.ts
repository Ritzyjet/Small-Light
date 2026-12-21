/**
 * Every number in the game lives here (GDD section 0): first the numbers from the design
 * document, then the ones chosen in DECISIONS.md, then engine and debug values.
 * They are starting guesses, to be tuned by feel.
 *
 * Units: meters, seconds, m/s. Angles are in degrees (suffix `Deg`) as the GDD writes them;
 * convert at the point of use. Ranges are `[min, max]`.
 * The object is mutable on purpose so the debug panel can tweak values live.
 * Section numbers in comments refer to the GDD.
 */

type Range = [min: number, max: number];

export const tuning = {
  // ───────────────────────── Player and movement (§3, §4) ─────────────────────────
  player: {
    height: 1.7,
  },

  grounded: {
    /** Playtest: raised from the GDD's 3.0 (D33). */
    walkSpeed: 4.5,
    /** SHOULD: hold Shift. Playtest: raised from 4.5. */
    strideSpeed: 7,
    gravity: 9.8,
    jumpHeight: 1.0,
    stepUp: 0.4,
    slopeLimitDeg: 50,
    /** Horizontal acceleration toward the target walk velocity. Deliberate, not twitchy. */
    acceleration: 28,
    /** Feet stick to ground this far below (stairs down, slope changes). */
    snapDistance: 0.3,
    /** How far past the capsule edge the step-up looks for a step top. */
    stepProbeMargin: 0.1,
    /** Grace time after leaving an edge before falling begins. */
    coyoteTime: 0.12,
  },

  falling: {
    /** Playtest: raised from the GDD's 70 so the fastest glide stays below it (D44: 100). */
    terminalSpeed: 100,
    /** Horizontal air control acceleration. */
    airControl: 4,
    /**
     * D157: furling mid-flight starts a tucked dive (Glide Trials turns it on; the story furls into a
     * plain fall). While tucked, gravity is multiplied and the terminal speed raised...
     */
    tuckDive: false,
    tuckGravityMultiplier: 1,
    tuckTerminalSpeed: 100,
    /** ...and the body pitches nose-down toward the velocity over this long (s). */
    tuckPitchTime: 0.3,
  },

  glide: {
    unfurlTime: 0.4,
    /** Stall speed (D41). */
    minSpeed: 14,
    /** Playtest (D33, D44): faster glide overall; GDD had 60 / 18 / 1.2 / 0.7. */
    maxSpeed: 95,
    cruiseSpeed: 24,
    /** At cruise speed; 24 / 1.6 keeps the GDD's 15:1 glide ratio. */
    cruiseSinkRate: 1.6,
    /** Height gain on pull-up ≈ efficiency × (v² − cruise²) / (2g). */
    pullUpEfficiency: 0.95,
    /**
     * D44: above cruise, drag grows this much slower than v², so speed is kept much longer.
     * 1 = plain quadratic drag; trim and cruise are unchanged whatever the value.
     */
    highSpeedDrag: 0.3,
    /** Steep dives pull harder than gravity alone (the sail tucks): multiplier on g·sinγ... */
    diveBoost: 1.6,
    /** ...fading in between these dive angles, so trim and shallow glides are unchanged. */
    diveBoostStartDeg: 12,
    diveBoostFullDeg: 45,
    bankLimitDeg: 60,
    /** D2: unfurling above maxSpeed bleeds down to it over this long. */
    overspeedBleedTime: 2.5,
    /** Drag fades out over the first degrees of climb, joining the descent and climb models. */
    dragFadeDeg: 6,
    /** Hard floor on airspeed so the model never divides by zero. */
    minimumAirspeed: 4,
    maxDivePitchDeg: -70,
    maxClimbPitchDeg: 45,
    pitchRateDeg: 140,
    bankRateDeg: 160,
    /** Radians of heading per radian of mouse look. */
    mouseYawGain: 1,
    /** Radians of held pitch per radian of mouse look. */
    mousePitchGain: 1,
    /** Bank (radians) per radian/second of mouse yaw rate. */
    autoRollGain: 0.35,
    /** D41, D50: below minSpeed the sail stalls. It sags rather than pitching: the nose stays put. */
    /** Lift lost in a stall, as a share of gravity, building up to stallMaxSink (m/s down). */
    stallLiftLoss: 0.35,
    stallMaxSink: 7,
    /** The sag feeds airspeed back at this share of g, so a level or lowered nose flies out of it. */
    stallSpeedGain: 0.3,
    /** The stall ends once airspeed is back above this. */
    stallRecoverySpeed: 16,
    /** After recovery, the lost lift comes back over this long. */
    stallSinkRecoveryTime: 0.25,
    /** Shudder while stalled: visual bank only (degrees, Hz); it never steers. */
    stallWobbleDeg: 6,
    stallWobbleHz: 2.2,
    /** A wall impact that leaves less airspeed than this drops into a fall. */
    furlBelowSpeed: 6,
    /**
     * D157: with no input the glider holds the attitude that would balance drag at this share of
     * cruise speed. 1 trims to cruise (the story); below 1 speed slowly bleeds unless the player
     * dives or finds lift (Glide Trials).
     */
    handsOffSpeedShare: 1,
    /** D157: banking costs speed: m/s² per radian of bank (0 = free turns). */
    turnDragPerRad: 0,
    /**
     * D160: after letting go of the rope, the swing's angular velocity carries on and fades into
     * normal control over this long (s).
     */
    releaseFadeTime: 0.5,
  },

  /** Playtest 2 (D46): wall running and a slow climb. */
  wall: {
    /** A surface counts as a wall when its normal is at most this far from horizontal (|n.y|). */
    maxNormalY: 0.3,
    /** Walls are felt for at this height above the feet. */
    chestHeight: 1.0,
    /** Wall run: a wall within this much of the capsule's side... */
    runReach: 0.9,
    /** ...while moving along it at least this fast (m/s)... */
    runMinSpeed: 8,
    /** ...and with at least this share of the horizontal speed along the wall (not into it). */
    runMinAlongShare: 0.5,
    /** D52: a run speeds up like a dive at this rate (m/s²)... */
    runBoost: 6,
    /** ...plus this much more with W held; S brakes at runBrake... */
    runAcceleration: 5,
    runBrake: 12,
    /** ...up to this cap; faster entries bleed down at `runOverspeedBleed` m/s². */
    runMaxSpeed: 65,
    runOverspeedBleed: 8,
    /** Gravity is off for the first moments on the wall, then builds to this share of g by runMaxTime. */
    runStickTime: 0.6,
    runGravityMax: 0.55,
    runMaxTime: 3.5,
    /** Vertical speed kept on entering a run: at most this much up... */
    runEntryRiseMax: 6,
    /** ...and this much down. */
    runEntrySinkMax: 3,
    /** Slower than this along the wall and the run ends in a fall. */
    runEndSpeed: 6,
    /** No new run for this long after leaving one. */
    runCooldown: 0.35,
    /** D158: Space leaves a run straight into a glide, keeping the speed along it, pushed out this fast (m/s). */
    unfurlPush: 3,
    /** Wind, streaks and view treat a wall run as this many times its speed. */
    rushMultiplier: 1.7,
    /** Speed toward the wall that keeps feet and hands on it. */
    stickSpeed: 2,

    /** Climb: pressing into a wall this long grabs it... */
    climbGrabTime: 0.25,
    /** ...in the air too, unless falling faster than this. */
    climbGrabMaxFallSpeed: 14,
    /** Reach for grabbing beyond the capsule. */
    climbReach: 0.5,
    /** Slow: W up, S down, A/D across (m/s). */
    climbSpeed: 2.2,
    /** Space lets go, pushing off (m/s). */
    climbJumpOut: 6,
    climbJumpUp: 4.5,
    /** Climbing past a top edge pulls up onto it, if there is walkable ground this far in. */
    mantleReach: 0.8,
    mantleProbeHeight: 1.8,
  },

  landing: {
    /** D1: measured along the ground normal. Below this, furl and walk on. */
    softLandingSpeed: 12,
    skidRollDuration: 1.5,
    skidDeceleration: 10,
  },

  updraft: {
    /** Upward velocity of vent / exhaust columns. */
    speed: [8, 14] as Range,
    /** Outer fraction of the radius over which lift fades to zero. */
    edgeFalloff: 0.35,
    /** Top fraction of the column over which lift fades to zero. */
    topFade: 0.3,
    /** Drifting motes per column (visual). */
    motesPerColumn: 220,
    moteSize: 2.2,
    /** Motes rise at this fraction of the air speed. */
    moteRise: 0.6,
    /** M4: a furnace column comes up to strength over about this long once its valve's wave arrives (s). */
    wakeRamp: 2.5,
  },

  grapple: {
    /** D40: fire a visible rope on every press; it ties onto any solid geometry or a train car. */
    range: 160,
    /** Rope tip speed going out, and coming back after a miss (m/s). */
    shotSpeed: 420,
    retractSpeed: 600,
    /** The rope ties onto a car passing within this much of it (fast cars are hard to thread). */
    bodyAimAssist: 4,
    /** Hits on static geometry closer than this are ignored (no anchoring at your own feet). */
    minRopeLength: 4,
    /** Rope leaves from this high above the feet. */
    handHeight: 1.3,
    cooldown: 0.1,

    /** D45: flight on the rope is a glide. W/S turn the flight path up and down at this rate (°/s)... */
    kitePitchRateDeg: 70,
    /** ...and with no input it rides up at this rate, like a kite. */
    kiteClimbRateDeg: 6,
    /** Shift reels the rope in at this speed (m/s); it never pays out. */
    reelSpeed: 18,
    /** Static anchors: going taut gives back this share of the speed the turn would cost... */
    ropeKeep: 0.95,
    /** ...when still moving faster than this after the turn (m/s). */
    ropeKeepMinSpeed: 2,
    /** D51: while taut on a static anchor the swing gains this much speed per second (to releaseSpeedCap). */
    swingPump: 7,
    /** The rope counts as taut within this much of its full length (m). */
    tautSlack: 0.3,
    /** No time limit on a static anchor (0 = none). */
    swingMaxAttachTime: 0,

    /** Moving targets: the rope hauls the wanderer's relative velocity in at up to this (m/s²)... */
    towPull: 45,
    /** ...stretching up to this far before it holds hard (m). */
    towStretch: 6,
    /** Velocity relative to a moving target dies away at this rate (1/s): the kite rides along. */
    towDamping: 1.2,
    /** D42: raised from the GDD's 20 s so a ride can last from the lift hill to the bottom of the drop. */
    maxAttachTime: 40,
    /** D7: the rope to a moving target snaps beyond this distance. */
    snapDistance: 200,
    /** D3: whales get their own, longer limit. */
    whaleMaxAttachTime: 45,

    /** Release from a moving target: add this share of its current velocity (the slingshot)... */
    slingshotFraction: 0.55,
    /** ...plus this upward kick (m/s), so a release throws you into flight. */
    slingshotLift: 10,
    /** Share of the car's downward velocity the slingshot keeps (0: letting go mid-drop never throws you down). */
    slingshotDownward: 0,
    releaseSpeedCap: 100,
    /** Letting go slower than this drops into a fall (Space unfurls); faster goes straight to a glide. */
    glideReleaseSpeed: 12,
    /** Candidate shimmer pulses per second. */
    shimmerRate: 3,
    /**
     * D159: rope tension, from the distance to the anchor over the rope's length: slack below
     * `tensionFrom`, fully tense at `tensionTo`. It straightens, warms and vibrates the rope, and
     * raises the creak and hum.
     */
    tensionFrom: 0.8,
    tensionTo: 1.0,
    /** Sag of a slack rope as a share of its length, at most `sagMax` m. */
    sagShare: 0.12,
    sagMax: 6,
    /** Vibration of a tense rope: amplitude (m) and rate (Hz). */
    vibrateAmplitude: 0.08,
    vibrateHz: 22,
    /** Going taut tugs the camera this far toward the anchor (m), easing back over `tugTime` (s). */
    tugDistance: 0.35,
    tugTime: 0.25,
    /** Gamepad rumble (where supported): a pulse on going taut, and a light buzz with tension. */
    rumbleTautStrong: 0.7,
    rumbleTautWeak: 0.5,
    rumbleTautMs: 120,
    rumbleTensionWeak: 0.2,
    rumbleTensionMs: 100,
  },

  /** D47: the aim mote, a small light in the world where the rope would tie on (not a screen crosshair). */
  aim: {
    enabled: true,
    /** HDR color (bloom picks it up a little): warm hemp. */
    color: [1.4, 1.05, 0.65] as [number, number, number],
    /** Ring radius per meter of distance from the camera (keeps the on-screen size steady)... */
    angularSize: 0.012,
    /** ...but never smaller than this (m). */
    minRadius: 0.08,
    /** Inner edge of the ring, and the dot, as a share of the ring radius. */
    ringInner: 0.72,
    dotRadius: 0.16,
    ringOpacity: 0.75,
    dotOpacity: 0.9,
    /** Lifted off the surface by this much so it never sinks into it. */
    lift: 0.05,
    fadeRate: 14,
    pulse: 0.08,
    pulseHz: 1.2,
  },

  catch: {
    fadeDuration: 1.2,
    /** Stable contact time before ground counts as "last safe ground". */
    safeGroundContactTime: 2,
    /** Ground positions are sampled this often for the last-safe trail. */
    safeTrailInterval: 0.25,
    /** Hold R / Y this long to trigger the catch by hand. */
    recoverHoldTime: 3,
  },

  camera: {
    fov: 70,
    /** FOV rises with fall/flight speed (disabled by reduce motion)... */
    fovMaxAtSpeed: 98,
    /** ...reaching fovMaxAtSpeed at this speed (D44: decoupled from the glide cap). */
    fovFullSpeed: 75,
    /** Extra FOV while climbing hard out of a dive (the slingshot), per m/s of climb rate... */
    climbFovPerMs: 0.25,
    /** ...up to this much. */
    climbFovMax: 8,
    near: 0.3,
    far: 30000,
    orbitDistance: 4.5,
    flightChaseDistance: 9,
    vistaDriftDelay: 4,
    vistaDriftMaxDistance: 25,
    /** D20: "near an edge" = a drop of at least this... */
    vistaEdgeDrop: 20,
    /** ...within this horizontal distance. */
    vistaEdgeRadius: 6,
    pitchLimit: 1.5,
    pivotHeight: 1.5,
    chaseHeight: 3.5,
    /** Higher = tighter. Chase lag in flight, orbit follow on foot. */
    chaseResponse: 4,
    orbitResponse: 25,
    lookAhead: 12,
    collisionMargin: 0.3,
    minDistance: 0.6,
    /** D71: a ceiling this close above the pivot keeps the orbit camera under it. */
    lowCeilingProbe: 3,
    /** D71: under a low ceiling the camera eases this far out to the right (m), wall permitting... */
    lowCeilingShoulder: 0.65,
    /** ...at this rate (1/s). */
    lowCeilingResponse: 3,
    /** Extra orbit distance at terminal fall speed. */
    fallExtraDistance: 3,
    fovResponse: 4,
    vistaDriftSpeed: 2,
    vistaReturnSpeed: 30,
    edgeCheckInterval: 0.5,
  },

  // ───────────────────────── World and scale (§5, §6, §13) ─────────────────────────
  world: {
    /** Visual diameter of the Well. */
    wellDiameter: [8000, 10000] as Range,
    /** Approximate reach of the whole structure. */
    extent: 20000,
    /** Ceilings this high are lost in fog, never detailed geometry. */
    lostCeilingHeight: [800, 3000] as Range,
    /** Share of visible structure that cannot be reached, at least. */
    unreachableFraction: 0.3,
    /** Thresholds lasting at least this long unload the previous district's detail. */
    thresholdUnloadMinTime: 20,
  },

  transit: {
    liftDuration: [45, 90] as Range,
    railRideDuration: [60, 120] as Range,
    minLongGlide: 60,
  },

  origin: {
    rebaseDistance: 3000,
    /** Shifts snap to this grid so the offset stays a clean number. */
    snap: 1,
  },

  districts: {
    hull: { corridorHeight: 2.2, doorWidth: 1.0, doorHeight: 1.8 },
    hall: { diameter: 600 },
    foundry: { hallLength: 2000, hangarHeight: 500 },
    orchardDrums: { count: 3, diameter: 1500, length: 6000 },
    prismRotor: { ringDiameter: 3000 },
    heart: { diameter: 300 },
  },

  /** D9. */
  trains: {
    speed: [25, 45] as Range,
  },

  train: {
    /** Coaster speed (D39): v² = crestSpeed² + 2·g·gravityScale·(top − height), capped at maxSpeed. */
    crestSpeed: 30,
    maxSpeed: 90,
    gravityScale: 1,
    /** Turns bank toward the felt force: 1 = fully coordinated, 0 = flat. */
    bankFactor: 1,
    maxBankDeg: 60,
    /** Banking is averaged over this length of track so cars roll into turns. */
    bankSmoothing: 60,
    /** Track pre-sampling. */
    trackSampleSpacing: 2,
    trackArcDivisions: 8000,
    carLength: 22,
    carGap: 2,
    carHeight: 5,
    carWidth: 5,
    /** Emissive color of the cars (hex). */
    emissive: 0x5a4024,
  },

  /** D49: pendulum weights and circling barges (layout in the district data). Colors are hex / HDR. */
  movers: {
    emissive: 0x3a2c1c,
    baseColor: 0x5a6478,
    litColor: [1.6, 1.25, 0.8] as [number, number, number],
    cableColor: 0x4a5266,
  },

  /** M4, the Foundry (GDD 6 D2). Layout lives in src/data/districts/foundry.ts. */
  foundry: {
    /** A hull off the end of its line falls for this long (out of sight in the void), then goes round again. */
    hullFallTime: 14,
    /** It tips nose-down over this long as it falls (s). */
    hullTipTime: 4,
    /** The vast doors are fully open this far (m along the rail) before a hull reaches them... */
    doorOpenAhead: 40,
    /** ...take this far to open or close... */
    doorRamp: 30,
    /** ...and close once it is this far past (a hull is 36 m long, the wall 40 m thick). */
    doorClearAfter: 40,
    bomber: {
      length: 36,
      fuselage: 5,
      nose: 7,
      tail: 9,
      span: 44,
      wingChord: 8,
      wingThickness: 1,
      /** Wing position along the fuselage (from its center, toward the nose). */
      wingZ: 2,
      tailSpan: 16,
      finHeight: 7,
      nacelle: 2.4,
      /** Engines' distances out along each wing. */
      engines: [8, 15],
      /** The hanger from the rail to the hull's back. */
      strut: 0.9,
      /** The rope's aim catches the fuselage within this radius (plus grapple.bodyAimAssist). */
      hitRadius: 4,
      /** The rope ties on this far above the hull's center (its back). */
      ropeHeight: 3,
    },
    hullColor: 0x8c9098,
    /** Dust-free and pale: a faint self-glow keeps the hulls reading in the dormant dark. */
    hullGlowColor: 0x2e2a24,
    railWidth: 3,
    railHeight: 2.5,
    railColor: 0x3a3a3e,
    railAwakeColor: 0x8a5a32,
    doorColor: 0x2a2a2c,
    doorAwakeColor: 0x7a3420,
    platformGlowColor: 0x2a1a0e,
  },

  /** M4: moving platforms carry a wanderer whose feet a short ray down finds on them. */
  platforms: {
    probeUp: 0.5,
    probeDown: 0.6,
  },

  landmarks: {
    /** A spire's top radius as a share of its base. */
    spireTip: 0.12,
  },

  capsule: {
    radius: 0.35,
  },

  /** M3: each district's mood (DistrictDef.lighting) eases in as the camera crosses into it. */
  lightingZones: {
    /** Time constant (s) of the blend between moods. */
    blendTime: 1.2,
  },

  /** GDD 6: exits as lit paths (DistrictDef.litPaths). HDR colors. */
  litPaths: {
    /** Barely there while dormant: the paths exist, but say nothing yet. */
    dormant: [0.035, 0.03, 0.06] as [number, number, number],
    /** Share of the district's awake glow color once woken. */
    awake: 0.8,
  },

  /** D1b's lamp-spine beacon: lamp rings up its column. */
  spine: {
    /** Ring radius as a share of the column width; the crown ring is wider. */
    ringScale: 0.85,
    crownScale: 1.6,
    ringTube: 0.22,
    /** Rings sit this far below each segment top (m). */
    ringInset: 2,
    /** Dormant ring glow, as a share of the district's dormant glow color. */
    dormantGlow: 0.5,
  },

  /** M3 interiors (the Dark Hull): shells generated around air boxes. */
  interiors: {
    wallThickness: 0.5,
  },

  /** M3 small doors (GDD 6, D1): slide open as the wanderer comes near (D69). */
  doors: {
    /** Opens when the wanderer is this close (m, to the doorway center)... */
    openDistance: 4,
    /** ...taking this long, eased: old, heavy machinery. */
    openTime: 2.6,
    /** The panel stops blocking once it is this far open (share of its width). */
    passableAt: 0.7,
    /** The glowing seam around a doorway: width (m), and glow as a share of the district's glow color. */
    frameWidth: 0.04,
    frameGlow: 1.8,
  },

  /** GDD 10: things the child left behind. */
  leftThings: {
    /** Faint self-glow, as a share of each thing's own color: they read on a dark floor. */
    glow: 0.22,
    /** The camp's lantern, still burning low. HDR color. */
    campLight: { color: [1.0, 0.62, 0.3] as [number, number, number], intensity: 2.2, distance: 9, decay: 1.6, glassGlow: 2.2 },
  },

  /** Test chamber construction (M1). */
  chamber: {
    bandHeight: 3,
    beamSegmentLength: 40,
    beamWidth: 3,
    beamHeight: 2,
    pylonSize: 4,
    /** Obstacle field (playtest note 3); layout lives in the district data. */
    ringSegments: 24,
    /** Ring segments overlap a little so the ring reads as closed. */
    ringSegmentOverlap: 1.08,
    /** Rings whose bottom would sit lower than this above y = 0 are skipped. */
    ringFloorClearance: 4,
    /** Flank obstacles sit this much farther out at random. */
    flankJitter: 4,
    /** Minimum gap between flank obstacles. */
    flankGap: 4,
    /** A line's own flanks may sit this much inside its corridor where the path bends. */
    flankTolerance: 2,
    /** Flank pillars rise this far above the path. */
    flankPillarRise: [60, 220] as Range,
    /** Flank cables hang this far below the path. */
    flankCableBelow: [40, 120] as Range,
    /** Minimum gap between loose obstacles. */
    looseGap: 20,
    /** D53: each mesa tier is this share of the one below (range), and this share as tall. */
    mesaShrink: [0.45, 0.75] as Range,
    mesaTierHeight: 0.8,
    /** Chance a floating island carries a block, and that block's height. */
    islandTowerChance: 0.5,
    islandTowerHeight: [15, 90] as Range,
    /** Cluster cross-beams sit at least this high. */
    beamMinHeight: 30,
    /** Track outline spacing for clearance checks (m). */
    trackOutlineSpacing: 20,
    /** Placement attempts per wanted obstacle before giving up. */
    placementAttempts: 12,
    /** Emissive strength of ring (beacon) surfaces. */
    beaconGlow: 0.9,
    /** D58: generated obstacles keep this far (m, horizontal) from every node. */
    nodeClearance: 45,
    /** Brightness of edge strips (cliff lip, chasm sides) relative to rib bands. */
    edgeGlow: 0.3,
  },

  /** Speed streaks around the camera (playtest note 2); off with reduce motion. */
  /**
   * M1.5 (D94-D104): the streamed superstructure that replaces the chamber's box. 400 m cells,
   * generated from their coordinates and the seed, with no floor and no ceiling.
   */
  superstructure: {
    cellSize: 400,
    /**
     * The density rule (D97): multiplies every generated count of medium and small things. At 1,
     * something passes within `metric.near` m of a cruising glider within `metric.window` s in at
     * least `metric.target` of the flight volume (tested).
     */
    density: 1,
    metric: { window: 2, near: 30, target: 0.8 },
    /** Draw radii (m, camera to a cell's bounds) per quality preset. Panels: LOD 0, 1, 2. */
    radii: {
      low: { huge: 2600, medium: 1000, small: 520, panels: [120, 320, 640] as [number, number, number] },
      medium: { huge: 3600, medium: 1400, small: 720, panels: [170, 460, 900] as [number, number, number] },
      high: { huge: 4000, medium: 1800, small: 900, panels: [230, 620, 1200] as [number, number, number] },
    },
    /** Generated things never reach further than this outside their own cell (m). */
    overhang: 140,
    /** Collision is built ahead for cells this close to the wanderer, and dropped beyond `collisionDrop`. */
    collisionRadius: 300,
    collisionDrop: 800,
    /** Cell content and LOD changes applied per frame, nearest first; collision builds per frame. */
    visualBudget: 40,
    collisionBudget: 2,
    /** Streaming and LOD are re-evaluated after the camera moves this far (m). */
    lodStep: 20,
    /** Instance pools re-center after the camera drifts this far from their anchor (m). */
    reanchorDistance: 3000,

    // Huge forms (hundreds of meters).
    spar: { perColumn: [0, 3] as [number, number], width: [26, 72] as Range, run: [2, 7] as [number, number], runChance: 0.78 },
    girder: { chance: 0.4, size: [14, 36] as Range, run: [1, 5] as [number, number], runChance: 0.6 },
    mass: { chance: 0.38, size: [70, 240] as Range },
    ring: { chance: 0.07, radius: [70, 170] as Range, tube: 0.07, segments: [36, 6] as [number, number] },
    /** Where a spar's run ends, a cap this much wider and this tall. */
    cap: { out: 10, height: [16, 40] as Range },

    // Medium (20-60 m).
    rib: { spacing: [30, 60] as Range, thickness: [2, 4] as Range, out: [3, 9] as Range },
    cluster: { perCell: 12, parts: [3, 9] as [number, number], size: [6, 28] as Range, windowChance: 0.75, skewDeg: 12 },
    truss: { perCell: 16, thickness: [2, 5] as Range, length: [30, 220] as Range, endBlock: [6, 14] as Range },
    tank: { perCell: 5, diameter: [10, 26] as Range, height: [18, 50] as Range, segments: 12 },
    /** Masses hanging in the open on long cables (the rule's main filler between the spars). */
    hanging: { perCell: 14, size: [18, 55] as Range, cable: [1, 2.4] as Range },

    // Small detail (3-10 m).
    cable: { perCell: 34, thickness: [0.4, 1.2] as Range, length: [20, 180] as Range, free: 30 },
    light: { perCell: 70, size: [0.6, 1.8] as Range, warmColor: 0xffb070, coolColor: 0x9fd8ff, paleColor: 0xffe0a0 },
    panel: { size: [5, 12] as Range, depth: [0.3, 1.4] as Range, coverage: 0.4, patch: [3, 7] as [number, number], major: 0.25 },
    /** Straylight windows on cluster parts: a grid of cells (m), the share lit, their color. */
    windows: {
      cell: [3.2, 2.6] as [number, number],
      size: [0.55, 0.42] as [number, number],
      lit: 0.24,
      color: 0xffc88a,
      intensity: 1.8,
      /** D163: share of lit windows with a figure in them (0 in the story; Lantern City sets it), its drift rate range (Hz). */
      figures: 0,
      figureRate: [0.04, 0.14] as Range,
    },
    /** Dormant shades: huge forms, medium kit and panels vary between these factors of the palette color. */
    shade: [0.75, 1.25] as Range,
    lightIntensity: 2.4,

    // What hand-placed things keep clear of the generated structure (m, D96).
    clearance: { margin: 8, rail: 24, updraft: 16, node: 45, shaft: 16, mover: 20, landmark: 60, guide: 4 },
    /** Rail pylons drop this far below the track into the dark (no floor to stand on). */
    pylonDrop: 520,
  },

  /** M1.5 (D99): with no floor, a deep draft far below lifts a falling wanderer back up. */
  deepDraft: {
    /** Lift (m/s) at the draft's top and at full strength `ramp` m below it. */
    lift: [30, 62] as Range,
    ramp: 80,
    /** How fast the lift builds (1/s), and how hard it brakes a fall before the sail is open. */
    response: 4,
    fallBrake: 1.5,
    /** The draft carries the wanderer up to their last safe ground's height plus this (at least `minRise` above its top). */
    above: 40,
    minRise: 300,
    /** Lift eases off over this many meters below the target height. */
    ease: 120,
    /** Neither sinking nor rising `stuckRise` m for `stuckTime` s (caught under something) falls back to the fade catch. */
    stuckTime: 5,
    stuckRise: 6,
  },

  /** M1.5 (D100): dust and sparks drifting through a volume that wraps around the camera. */
  particles: {
    box: 90,
    dust: { low: 900, medium: 1800, high: 3000 },
    sparks: { low: 60, medium: 140, high: 240 },
    dustSize: 0.16,
    sparkSize: 0.35,
    dustColor: 0x8a8fa0,
    sparkColor: 0xffb060,
    drift: [0.6, -0.15, 0.3] as [number, number, number],
    sparkFall: 2.2,
    sparkLife: 2.5,
    /** In the deep draft the dust streams upward at this share of the lift. */
    draftStream: 0.8,
  },

  /** M1.5 (D98): height fog and the far silhouettes in haze layers. */
  haze: {
    /** Fog color mixes from below to above over view-direction y in [-spread, spread]. */
    spread: 0.55,
    /** Fog is this much thicker looking down (multiplier on depth at straight down). */
    belowThickness: 0.6,
    /** Silhouettes keep their direction but move this share of the camera's travel (the rest is parallax). */
    follow: 0.97,
    rings: { count: 7, radius: [3000, 9000] as Range, tube: [40, 160] as Range, arc: [0.9, 2.6] as Range, height: [2500, 7000] as Range, distance: [4000, 12000] as Range },
    hanging: { count: 26, width: [150, 700] as Range, length: [3000, 9000] as Range, bottom: [-800, 1800] as Range, distance: [4500, 13000] as Range },
    cubes: { count: 16, size: [900, 3200] as Range, depth: [3500, 9000] as Range, distance: [0, 11000] as Range },
    /** Layer tint against the sky: overhead silhouettes darker, those below lighter (multipliers). */
    tintAbove: 0.45,
    tintAround: 0.6,
    tintBelow: 2.2,
    /** How much of the silhouette a layer keeps, nearest to farthest (the rest is haze). */
    keep: [0.75, 0.25] as Range,
  },

  streaks: {
    count: 140,
    /** Visible from this speed... */
    fromSpeed: 32,
    /** ...fully at this speed. */
    fullSpeed: 65,
    /** Streak tube radius range around the view axis, and depth range ahead. */
    radius: [3, 14] as Range,
    depth: 60,
    /** Streak length per m/s of speed. */
    lengthPerSpeed: 0.1,
    opacity: 0.25,
    /**
     * D161: streaks flow against the velocity as seen from the camera. The across-view part of that
     * flow is scaled by this (the chase camera lags only a little behind the flight path)...
     */
    crossFlowGain: 2.5,
    /** ...banking adds sideways flow (share of speed per radian of bank)... */
    bankFlow: 0.5,
    /** ...and the flow direction is smoothed at this rate (1/s). */
    flowResponse: 8,
  },

  avatar: {
    /** Emissive share of the wanderer's own colors, so they stay readable in the dark. */
    selfGlow: 0.35,
    scarfSegments: 9,
    scarfSegmentLength: 0.13,
    scarfWidth: 0.09,
    shadowMaxHeight: 40,
    walkCycleRate: 2.2,
    /** Wall run lean away from the wall (radians), climbing lean into it, climb leg cycle per m/s. */
    wallRunLean: 0.45,
    climbLean: 0.25,
    climbCycleRate: 3,
    gustParticles: 90,
    gustDuration: 1.2,
    gustSpeed: 9,
    /** D159: the rope warms toward this color as it tenses (hemp at rest). */
    ropeTautColor: 0xff8a3a,
  },

  // ───────────────────────── Activation and wake (§7) ─────────────────────────
  activation: {
    holdTime: 1.2,
    waveSpeed: 80,
    /** D13: echo delay = distance / echoSpeed. */
    echoSpeed: 300,
    /** D58, D101: Interact works within this horizontal distance of a node's pedestal center... */
    interactRadius: 6,
    /** ...and this far above or below its ground point. */
    interactHeight: 5,
    /** Letting go early drains the hold this many times faster than it fills. */
    chargeDrainRate: 2,
  },

  wake: {
    maxVolumes: 24,
    sortInterval: 0.5,
    /** Accessibility: never more luminance flashes per second than this. */
    maxFlashesPerSecond: 3,
    /** Budget for all wake volumes, milliseconds per frame. */
    budgetMs: 1,
    /** D59: width of the wave's soft front (m): color ramps in over this distance, never a hard line. */
    frontWidth: 45,
    /**
     * Brightness of the warm glow riding the front (HDR multiplier on edgeColor; feeds bloom). It
     * fades in over the wave's first two front widths, so it never fills the view at the node.
     */
    edgeStrength: 0.3,
    edgeColor: [1.6, 1.25, 0.85] as [number, number, number],
    /** After a wave reaches its radius, its front glow fades out over this long (s). */
    edgeFadeTime: 1.5,
    /** Awake surfaces add this share of their awake color as self-glow (GDD 7: emissive color). */
    awakeEmissive: 0.18,
    /** Edge strips (cliff lip, chasm sides) once awake, relative to the awake band glow. */
    awakeEdgeGlow: 0.45,
    /** Vents once awake, relative to their dormant heat color. */
    awakeVentBoost: 1.6,
    /** Echo lamps while dormant: a faint shape, so the distant prop can be seen before it answers. */
    lampDormant: [0.05, 0.055, 0.07] as [number, number, number],
    /** D60: slots for per-prop awake flags (nodes plus echoes) in the shader. */
    maxGroups: 32,
    /** Node pedestal and core sizes (m). */
    pedestalSize: [1.4, 1.1, 1.4] as [number, number, number],
    coreSize: 0.45,
    coreHeight: 1.9,
    /** A dormant core pulses faintly (Hz, brightness range) so it can be found in the dark. */
    corePulseHz: 0.35,
    coreDormantGlow: [0.06, 0.18] as Range,
    /** Core brightness at full hold, and once awake. */
    coreChargedGlow: 1.3,
    coreAwakeGlow: 0.7,
    /** Core spin (rad/s) dormant and awake. */
    coreSpinDormant: 0.3,
    coreSpinAwake: 1.2,
    /** D5: the first-use key glyph floats this high above the node and is this big (m). */
    glyphHeight: 3.1,
    glyphSize: 0.7,
    /**
     * M1.5 (D101): the beacon. A warm vertical shaft through every dormant node, fading out up and
     * down; never thinner on screen than `shaftMinAngle` (rad), so it reads from 2 km and more.
     */
    shaft: {
      radius: 6,
      minAngle: 0.0035,
      height: 5000,
      /** Brightness falls off over this many meters above and below the node. */
      fade: [1600, 500] as Range,
      color: [2.6, 1.25, 0.45] as [number, number, number],
      /** A wide faint halo around the core (radius multiple, brightness). */
      halo: [6, 0.1] as Range,
      /** The slow breath: period (s) and brightness range. */
      breathPeriod: 6.5,
      breath: [0.55, 1.0] as Range,
      /** Once awake, the shaft settles to this share, then fades out over `awakeFade` s. */
      awake: 0.0,
      awakeFade: 6,
    },
    /** Converging strips: dashes along rays toward the node; light runs inward along them. */
    guides: {
      start: 24,
      dash: 26,
      gap: 14,
      width: 0.7,
      pitchDeg: 28,
      color: [1.0, 0.7, 0.35] as [number, number, number],
      intensity: 1.6,
      /** Light pulses run inward at this speed (m/s), this far apart (m). */
      flowSpeed: 70,
      flowSpacing: 180,
      /** Brighter toward the node: share of the glow kept at the far end. */
      farGlow: 0.35,
    },
    /** A low hum from each dormant node, louder on approach and panned to where it is (D101). */
    hum: { freq: 49, fifth: 1.5, gain: 0.16, range: 1800, near: 25 },
  },

  // ───────────────────────── Creatures (§8) ─────────────────────────
  whale: {
    length: [300, 800] as Range,
    speed: [6, 12] as Range,
    /** D3 (GDD says 30 s): shake-off happens somewhere in this window. */
    shakeOffAfter: [30, 45] as Range,
    perLargeCavern: [2, 4] as Range,
  },

  sponge: {
    size: [100, 400] as Range,
    cycle: [40, 70] as Range,
    inhaleDuration: 12,
    suctionRadius: 150,
    exhaleDuration: 15,
    columnRadius: 40,
    columnSpeed: 14,
    columnHeight: 120,
    intakeJourneyDuration: 5,
  },

  hunter: {
    size: [3, 12] as Range,
    flockSize: [6, 20] as Range,
    maxSpeed: 50,
    minBumpInterval: 4,
    bumpSpeedLoss: 0.4,
    flutterDuration: 1.5,
    flutterLiftMultiplier: 0.5,
    loseInterestAfter: 20,
    knockbackSpeed: 6,
  },

  // ───────────────────────── Human thread (§10) ─────────────────────────
  trail: {
    markSpacing: [30, 80] as Range,
    /** Canvas pixels; lerps from child (m = 0) to adult (m = 1). */
    lineJitterChild: 8,
    lineJitterAdult: 0.5,
    leftObjectSpacing: [40, 120] as Range,
    camps: [3, 5] as Range,
    /** D15: v1 marks cover roughly this maturity span. */
    v1MaturitySpan: [0, 0.3] as Range,
    /**
     * D15, D70: the whole-game trail's fixed length (m). Maturity = distance along it / this.
     * The v1 slice (Hull, Hall, Foundry) covers its first 30%.
     */
    totalLength: 12000,
  },

  /** M3: how chalk marks are drawn and laid on surfaces (GDD 10). */
  chalk: {
    /** Canvas size (px) of each mark. Jitter (trail.lineJitter*) is in these pixels. */
    canvasSize: 256,
    /** Stroke width as a share of the canvas: a thick stub of chalk in a small hand. */
    lineWidth: 0.045,
    /** Floor marks are seen at a low angle: their lines are this much thicker. */
    floorLineScale: 1.6,
    /** Strokes are drawn this many times, offset, for the chalky double line. */
    passes: 3,
    /** Specks rubbed out of each mark (chalk grain). */
    grain: 900,
    /** Chalk colors: mostly white; suns yellow, flowers pink, sometimes blue. */
    colors: ['#f2ede2', '#f4dc7a', '#f0a8b8', '#9cc8ef'] as string[],
    /** Self-glow, so marks read on the darkest wall. */
    glow: 0.32,
    /** Plane side as a multiple of the mark's size (the drawing fills most of the canvas). */
    planeScale: 1.15,
    /** Off the surface (m), against z-fighting. */
    surfaceOffset: 0.012,
    /** How far behind its placed position a mark looks for its surface (m), and from how far in front. */
    snapDistance: 1.5,
    snapLift: 0.3,
  },

  reunion: {
    /** Controls ease out inside this distance of the adult. */
    approachDistance: 6,
  },

  // ───────────────────────── Audio (§11) ─────────────────────────
  audio: {
    /** T3: a vehicle passing close (near miss). */
    whoosh: { gain: 0.5, q: 1.4, freqHigh: 2400, freqLow: 300, attack: 0.06, time: 0.7, fullSpeed: 80 },
    roomToneDb: -40,
    /** No more than one swell per this many seconds, never overlapping. */
    minSwellInterval: 180,
    /** M2 wake sounds (GDD 11): the node hums up while held, a swell rides the first wave. */
    /** M3: a small door grinding open. */
    door: { scrapeFreq: [180, 420] as [number, number], scrapeGain: 0.35, clunkFreq: 60, clunkGain: 0.5 },
    wake: {
      humFreq: [70, 140] as Range,
      humGain: 0.12,
      wakeThumpFreq: 55,
      wakeThumpGain: 0.55,
      wakeThumpDuration: 4,
      /**
       * Swell (playtest M2: bigger, slower to grow): a pad chord (Hz) with a sub-octave bass under it.
       * It builds for as long as the wave travels (wakeRadius / waveSpeed), at least swellAttack,
       * holds, then releases.
       */
      swellChord: [55, 110, 164.8, 220, 277.2, 329.6],
      swellGain: 0.2,
      swellAttack: 6,
      swellHold: 2,
      swellRelease: 14,
      /** The filter opens from this to this (Hz) as the swell builds: it brightens as it grows. */
      swellFilter: [200, 2600] as Range,
      /** A distant echo: a soft low chime, quieter the farther it is. */
      echoFreq: 196,
      echoGain: 0.08,
      echoDuration: 3.5,
      /** Echoes farther than this are not heard. */
      echoHearing: 8000,
    },
    /** Procedural wind (playtest note 2): filtered noise that follows airspeed. */
    wind: {
      /** Loudness (linear gain) at rest and at max glide speed. */
      gainIdle: 0,
      gainMax: 0.5,
      /** Gain curve exponent on speed fraction (higher = quiet until fast). */
      gainCurve: 1.6,
      /** Band-pass center frequency (Hz) at rest and at max speed: the rush rises in pitch. */
      freqLow: 250,
      freqHigh: 1800,
      q: 0.8,
      /** A low swell under the climb: gain per m/s of climb rate, capped. */
      liftGainPerMs: 0.02,
      liftGainMax: 0.35,
      liftFreq: 140,
      /** Smoothing rate for all wind parameters (higher = snappier). */
      response: 6,
      /** Speed below which on-foot wind is silent. */
      footSilentBelow: 6,
      /** D161: the rush pans with the sideways flow (0-1)... */
      pan: 0.7,
      /** ...and its band rises when the air streams up past (diving), falls when it streams down (octaves). */
      flowOctaves: 0.6,
      /** D157: the short rush of tucking into a dive. */
      tuckGain: 0.4,
      tuckDuration: 0.35,
      tuckFreq: [400, 2200] as Range,
    },
    /** D51: rope sounds. Gains are linear; frequencies Hz as [low, high]; durations s. */
    rope: {
      throwGain: 0.35,
      throwDuration: 0.28,
      throwFreq: [500, 2600] as Range,
      tieGain: 0.55,
      tieDuration: 0.16,
      tieFreq: [55, 130] as Range,
      creakGain: 0.18,
      creakDuration: 0.09,
      creakFreq: 1400,
      creakQ: 6,
      releaseGain: 0.18,
      releaseDuration: 0.18,
      releaseFreq: [170, 260] as Range,
      humGain: 0.12,
      /** Share of the hum heard at rest; the rest comes with speed. */
      humFloor: 0.25,
      humFreqLow: 180,
      humFreqHigh: 520,
      humQ: 9,
      humResponse: 8,
      /** D159: creaks while the rope tenses, per second from the start of tension to full... */
      creakRate: [1.5, 8] as Range,
      /** ...rising in pitch by this many octaves; the hum's pitch follows tension the same way. */
      creakPitchOctaves: 1,
    },
  },

  // ───────────────────────── Experience arc and targets (§2, §13, §14) ─────────────────────────
  /** First-play duration targets per phase, minutes. */
  arcMinutes: {
    darkHull: [10, 15] as Range,
    dormantHall: [10, 10] as Range,
    foundry: [30, 40] as Range,
    orchardDrums: [30, 40] as Range,
    prismRotor: [30, 40] as Range,
    heart: [10, 15] as Range,
    v1Slice: [45, 60] as Range,
    fullGameHours: [2, 3] as Range,
  },

  performance: {
    targetFps: 60,
    floorFps: 30,
    maxDrawCalls: 800,
    targetHeight: 1080,
  },

  /** Acceptance criteria (§14). Tests read these; they are targets, not knobs. */
  acceptance: {
    m1: {
      diveHeight: 300,
      minDiveSpeed: 55,
      minPullUpGain: 90,
      minCruiseGlideDistance: 4000,
      /** D41 replaces "no stalls": a stall must be recoverable, quickly by diving. */
      maxDiveStallRecoverySeconds: 3,
      maxNeutralStallRecoverySeconds: 6,
      maxStallAltitudeLoss: 150,
    },
    m4: { minFoundryTraverseSeconds: 180 },
  },

  // ───────────────────────── Engine (DECISIONS.md, T-series) ─────────────────────────
  sim: {
    /** D20 / T5: 120 Hz keeps per-step travel at 60 m/s to 0.5 m. */
    hz: 120,
    maxFrameDt: 0.25,
    maxSubsteps: 12,
  },

  render: {
    /** T2: log depth rather than reversed-Z. */
    logarithmicDepth: true,
    exposure: 1.0,
  },

  fog: {
    enabled: true,
    /** FogExp2 density; 0.00008 leaves about 66% visibility at 8 km. Color: lighting.fogColor. */
    density: 0.00008,
  },

  /**
   * Visibility floor (playtest note 1): dim but clearly readable dormant spaces.
   * Colors are hex. All values apply live.
   */
  lighting: {
    ambientIntensity: 0.55,
    ambientColor: 0x5a6a90,
    hemisphereIntensity: 1.4,
    skyColor: 0x7088c0,
    groundColor: 0x1a1d2a,
    /** One directional key light from the far end of the chamber. */
    keyIntensity: 0.9,
    keyColor: 0x9fd6ff,
    /** Fresnel rim on big forms: strength, sharpness, color. */
    rimStrength: 0.4,
    rimPower: 3.5,
    rimColor: 0x7fa6e0,
    /** Distant fog tints toward dark blue rather than black. */
    fogColor: 0x1c2640,
    /** M1.5 (D98): height fog, off unless a district turns it on: fog color looking down and up. */
    heightFog: 0,
    fogBelowColor: 0x1c2640,
    fogAboveColor: 0x1c2640,
    /** A soft warm light that follows the wanderer. */
    playerLight: {
      intensity: 60,
      distance: 70,
      decay: 1.6,
      /** Above the feet; high enough not to blow out the sail and hood. */
      height: 7,
      color: 0xffd6a0,
    },
  },

  bloom: {
    enabled: true,
    intensity: 1.1,
    threshold: 0.55,
    smoothing: 0.35,
    radius: 0.7,
  },

  vignette: {
    enabled: true,
    offset: 0.32,
    darkness: 0.5,
  },

  /** T8. */
  quality: {
    low: { pixelRatioCap: 0.75, multisampling: 0, bloomResolution: 0.25 },
    medium: { pixelRatioCap: 1.0, multisampling: 0, bloomResolution: 0.5 },
    high: { pixelRatioCap: 1.5, multisampling: 4, bloomResolution: 0.5 },
  },

  /** Pause menu (GDD 12, D48). Sensitivity is a multiplier on input.mouseSensitivity. */
  pauseMenu: {
    sensitivity: [0.2, 3] as Range,
    sensitivityStep: 0.05,
    volumeStep: 0.01,
    /** Key captions longer than this get a wide key cap. */
    wideKeyChars: 6,
  },

  input: {
    /** Radians per pixel of mouse movement. */
    mouseSensitivity: 0.0022,
    invertY: false,
    gamepadDeadzone: 0.15,
    /** Radians per second at full right-stick deflection. */
    gamepadLookSpeed: 2.6,
  },

  // ───────────────────────── Glide Trials (glide-trials branch, trials doc) ─────────────────────────
  /**
   * The trials profile (D107). Only the trials world reads these; `overrides` is merged over the rest
   * of this file when it loads, so trials can change glider values without touching the story game.
   */
  trials: {
    /** Deep-merged over `tuning` (minus this block) when the trials world loads. Empty in T1. */
    overrides: {
      // D157: a heavier sail. Height is speed: about 9:1, no trim back to cruise, turns and pull-ups
      // cost energy, it stalls sooner, and furling tucks into a fast dive.
      glide: {
        cruiseSinkRate: 2.67,
        handsOffSpeedShare: 0.6,
        turnDragPerRad: 4,
        pullUpEfficiency: 0.8,
        highSpeedDrag: 0.22,
        minSpeed: 17,
        stallRecoverySpeed: 19,
      },
      falling: { tuckDive: true, tuckGravityMultiplier: 1.8, tuckTerminalSpeed: 120 },
      superstructure: {
        // Lantern City's fog hides almost everything past ~2.5 km (D138): huge forms are drawn only that far.
        radii: { low: { huge: 2000 }, medium: { huge: 2600 }, high: { huge: 3200 } },
        // Amber windows (the palette's), more of them lit.
        windows: { color: 0xffb02e, lit: 0.3, intensity: 1.6, figures: 0.28 },
      },
    },
    run: {
      /** The bar at the start, and its cap (s). Time over the cap is lost. */
      startTime: 30,
      cap: 60,
      /** Drain (s per s), growing by `drainGrowth` of itself per ring taken, up to `drainMax` times (D111). */
      drain: 1,
      drainGrowth: 0.004,
      drainMax: 1.6,
      /** The next ring within this long continues the chain (s). */
      chainWindow: 5,
      /** Time and boost multiplier: 1 + step × this, at most `chainMax` (D110). */
      chainStep: 0.05,
      chainMax: 1.5,
      /** Score multiplier: 1 + step × this, at most `scoreMax`. */
      scoreStep: 0.1,
      scoreMax: 3,
      /** Below this speed (m/s) a boost pushes along the glider's facing instead of its velocity. */
      boostMinSpeed: 14,
      /** A boost never takes speed above this (m/s), the glide top speed (D113). */
      boostCap: 95,
      /** Held Recover costs this much of the bar (s). */
      recoverCost: 5,
      /** Hold Restart this long (s). */
      restartHold: 1,
      /** After the bar empties: controls stay live this long, then the results (s). */
      endTime: 3,
      /** The wanderer's self-glow fades to this share over the end (D127). */
      endGlow: 0.15,
    },
    /** The Rings table: radius (m), time (s), boost (m/s), points. */
    rings: {
      standard: { radius: 14, time: 4, boost: 10, points: 100 },
      tight: { radius: 7, time: 7, boost: 14, points: 250 },
      moving: { radius: 12, time: 6, boost: 10, points: 150 },
      rare: { radius: 10, time: 12, boost: 10, points: 500 },
      discovery: { radius: 18, time: 10, boost: 6, points: 300 },
    },
    detection: {
      /** A step longer than this (m) is a teleport (catch, restart), not flight: no ring test. */
      maxStep: 5,
    },
    placement: {
      /** Approach cone: length (m) each side, widening to `coneWidth` ring radii across (D119). */
      coneLength: 40,
      tightConeLength: 60,
      coneWidth: 3,
      /** Sightlines from each ring to its next two are kept clear of generated structure, this wide (m). */
      chordRadius: 3,
      /** Line of sight: at least `sightCount` rings or a beacon within `sightRange` (m). */
      sightRange: 300,
      /** ...except in the Crown, where gaps may reach this far. */
      crownSightRange: 600,
      sightCount: 2,
      /** Rings on flight lines and open-space lines are this far apart along the path (m). */
      spacing: 140,
    },
    visuals: {
      /** Ring lime: rings only (and the HUD echoing them). */
      ringColor: 0xc8ff3c,
      /** Brightness over 1, so the bloom catches it. */
      intensity: 3.2,
      /** Hoop tube thickness as a share of the radius. */
      tube: 0.045,
      /** A full hoop within this (m); a pinprick out to `pinprickRange`. Rare hoops only within `rareRange`. */
      hoopRange: 400,
      pinprickRange: 1500,
      rareRange: 200,
      /** Pinprick size (px at pixel ratio 1) and brightness. */
      pinprickSize: 5,
      pinprickGlow: 1.6,
      /** Rare rings' white halo: radius multiple and brightness. */
      haloScale: 1.35,
      haloColor: 0xffffff,
      haloGlow: 0.5,
      /** Collected: the hoop swells by this much while it fades over `burstTime` (s). */
      burstScale: 0.7,
      burstTime: 0.7,
      /** Moving rings' trailing streak: length (m). */
      streakLength: 40,
      /** Discovery rings' lime shaft: radius (m), height (m), never thinner on screen than this (rad). */
      shaftRadius: 5,
      shaftHeight: 4000,
      shaftMinAngle: 0.003,
      shaftGlow: 0.55,
      /** The shaft stands this far beside the ring (ring radii). */
      shaftOffset: 1.6,
    },
    hud: {
      /** Bar width at 1080 px of window height (scales with height), and its thickness (px). */
      barWidth: 480,
      barHeight: 10,
      /** Thickness pulse below `pulseBelow` s: extra share, and rate (Hz, under 3). */
      pulseBelow: 8,
      pulse: 0.6,
      pulseHz: 1.25,
      /** Fill color thresholds (s). */
      amberBelow: 20,
      pinkBelow: 10,
      /** A gain fills in over this long (s); its "+N s" label floats this long. */
      gainFill: 0.3,
      labelTime: 1.2,
      tick: 10,
    },
    palette: {
      baseColor: 0x0a0614,
      magentaColor: 0xff2bd6,
      cyanColor: 0x19e6ff,
      violetColor: 0x8a4bff,
      amberColor: 0xffb02e,
      pinkColor: 0xff4f8b,
      tealColor: 0x2ee6c8,
      limeColor: 0xc8ff3c,
    },
    /** Debug panel views (D124, D141, D144): ring IDs, approach cones, the hue audit. */
    debug: {
      labelRange: 900,
      maxLabels: 40,
      coneRange: 1200,
      maxCones: 60,
      coneCircles: 3,
      coneSegments: 24,
      coneGenerators: 8,
      coneColor: 0xff8a1e,
      /** The hue audit reads the frame back this often (frames). */
      auditEvery: 30,
      /** Chain given by the panel's button by default. */
      chain: 5,
    },
    /**
     * `?bench` (D142): a scripted free camera flown through each tier in turn. Per tier it waits
     * `settle` s after arriving (streaming), then measures for `seconds` s, flying along the
     * avenue at x, from z `from` toward -z at `speed` m/s, looking `pitch` rad down and swinging
     * `swing` rad left and right every `swingPeriod` s. `y` is each tier's flight height (m).
     */
    bench: {
      /** An interval longer than this (ms) means the page was suspended: not counted (D146). */
      gap: 1000,
      settle: 2,
      seconds: 20,
      speed: 45,
      x: 0,
      from: 450,
      pitch: -0.12,
      swing: 0.45,
      swingPeriod: 8,
      /** Where the wanderer is drawn: this far ahead of the camera and this far below it (m). */
      wanderer: [8, 2] as Range,
      tiers: [
        { id: 'crown', y: 2300 },
        { id: 'skyline', y: 1150 },
        { id: 'boulevards', y: 100 },
        { id: 'underhive', y: -1000 },
        { id: 'deep', y: -2600 },
      ],
    },
    /** The reserved hue band (degrees) and what counts as a color in it (D122). */
    reserved: { hue: [70, 110] as Range, saturation: 0.25, value: 0.1 },
    /**
     * Lantern City (T2, trials doc, The city). The plan (streets, blocks, towers) comes from
     * `planSeed` alone, so rings can live in its streets whatever `?seed=` is; the seed changes only
     * the dressing (D129).
     */
    city: {
      planSeed: 'lantern-city',
      /** The playable core's radius; beyond it the city thins into fog over `fringe` (m). */
      radius: 6000,
      fringe: 1500,
      /** Block sizes, street widths (avenues every few streets, a few narrow ones) (m). */
      block: [130, 250] as Range,
      street: [48, 96] as Range,
      avenueEvery: 5,
      avenue: [120, 160] as Range,
      narrowChance: 0.12,
      narrow: [26, 34] as Range,
      /** Alleys between towers in one block (m), and how many towers a block holds. */
      alley: [14, 22] as Range,
      towers: [1, 3] as [number, number],
      /** Empty blocks: plazas, open shafts top to bottom. */
      plazaChance: 0.05,
      /** Tower tops (m): most end in the Skyline; some reach the Crown (more near the middle); a few end low. */
      top: { skyline: [1580, 1990] as Range, crown: [1900, 3100] as Range, low: [200, 560] as Range, crownChance: 0.16, lowChance: 0.07, centerBoost: 2500 },
      /** Setbacks: how many, and how much each one steps in (share of the narrower side, per side). */
      setbacks: [1, 4] as [number, number],
      /** Setbacks start at this share of a tower's height. */
      setbackFrom: 0.5,
      inset: [0.03, 0.08] as Range,
      /** Style weights: slab, stepped, spire, cylinder, lattice. */
      style: [0.34, 0.26, 0.16, 0.14, 0.1] as [number, number, number, number, number],
      /** Crown pieces: cap height share of the top, and the mast's height (m). */
      cap: [0.03, 0.07] as Range,
      mast: [30, 140] as Range,
      lattice: { column: [4, 8] as Range, brace: [36, 60] as Range },
      /** Window strength per tier: Crown, Skyline, Boulevards, Underhive, Deep. */
      windows: [0.9, 1.0, 1.0, 0.55, 0] as [number, number, number, number, number],
      windowColor: 0xffb02e,
      /** Dressing per street segment per cell (×density, D97), by tier: Crown, Skyline, Boulevards, Underhive, Deep. */
      bridges: [0.4, 3.5, 3.5, 1.6, 2.6] as [number, number, number, number, number],
      bridgeWidth: [8, 18] as Range,
      bridgeThickness: [4, 9] as Range,
      cables: [1, 16, 18, 8, 4] as [number, number, number, number, number],
      cableThickness: [0.3, 1.0] as Range,
      /** Lines running along the streets, and their lengths (m). */
      alongCables: [0, 26, 14, 6, 3] as [number, number, number, number, number],
      alongCableLength: [60, 220] as Range,
      signs: [1, 6, 6, 3, 0] as [number, number, number, number, number],
      ledges: [1, 9, 8, 3, 2] as [number, number, number, number, number],
      ledgeOut: [3, 7] as Range,
      pipes: [0, 0, 1, 7, 4] as [number, number, number, number, number],
      pipeDiameter: [1.5, 5] as Range,
      lights: [6, 22, 26, 22, 18] as [number, number, number, number, number],
      /** Sign sizes (m): blade signs stand out from a wall; billboards lie flat on it; pictograms. */
      blade: { width: [3, 6] as Range, height: [10, 26] as Range, out: [1, 3] as Range },
      billboard: { width: [18, 42] as Range, height: [7, 16] as Range },
      pictogram: [5, 9] as Range,
      /** D164: this share of blade signs is solid, so the rope ties onto it (picked from the sign's seed). */
      grappleSignShare: 0.15,
      signIntensity: 2.4,
      /** At most this many sign quads drawn (trials doc, The living city). */
      maxSigns: 600,
      /**
       * The invented sign script (D145): how many glyphs, from which seed, strokes per glyph (of 15
       * cells), and how many cells from any letter or numeral (and from each other) each must be.
       */
      glyphs: { count: 40, seed: 'lantern-glyphs', strokes: [5, 10] as Range, minLetterDistance: 3, minGlyphDistance: 3 },
      /** Aircraft beacons on masts, and the landmarks' neon (color multipliers, for bloom). */
      beacon: 4,
      neon: 3,
      /** Light spill: a glow quad on the wall around each sign, this much bigger and this bright. */
      spillScale: 2.4,
      spillGlow: 0.32,
      /** Sign quads are kept apart from rings' sightlines by this much more (m). */
      ringMargin: 4,
      /** Beyond `radius`, a steady crosswind pushes inward, at full strength `fringe` m further (m/s). */
      crosswind: 16,
      /** The deep draft (D123). */
      deepDraft: -4000,
      /**
       * Tinted fog (D135): tier colors blend over this many meters either side of a boundary; near a
       * glowing landmark the fog moves this far toward its color, at this brightness. Density is a
       * factor on the tiers' own; the lights are the city's (few: emissive-first).
       */
      mood: { blend: 150, glow: 0.35, glowBrightness: 0.35, density: 1, ambient: 0.5, hemisphere: 0.55, key: 0.35, rim: 0.4 },
      /** The density rule (D137): every sampled region at least this, the whole tier at least metric.target. */
      densityBreak: 0.7,
      /** The Sign Forest: how many blade signs pack its canyon. */
      forestSigns: 200,
      /**
       * Ring placement (D133): how many standard and tight rings, the dive line off the ledge (offset
       * from the Spindle's base, drop below the ledge, start, 1:slope), the avenue that continues it,
       * loops round Crown spires, drops down open shafts, the street lines' slopes (1:n) and the share
       * of the street lines per tier.
       */
      rings: {
        standard: 220,
        tight: 40,
        diveOffset: 30,
        diveDrop: 8,
        diveStart: 85,
        diveSlope: 12,
        avenueRings: 8,
        avenueSlope: 5,
        loops: 3,
        loopGap: 40,
        loopDrop: 420,
        loopRings: 6,
        drops: 4,
        dropRadius: 55,
        dropDepth: 600,
        dropRings: 8,
        lineSlope: [8, 16] as Range,
        crownShare: 0.08,
        skylineShare: 0.32,
        boulevardShare: 0.26,
        underhiveShare: 0.16,
        tightSpacing: 120,
      },
    },
    /**
     * The living city (T3, trials doc: The living city). Everything moves with time alone, so it is
     * the same whether or not the player is near; layout is data in src/data/city/ (D147-).
     */
    living: {
      /** Loops along streets: points per rounded corner, and spacing of the straights' points (m). */
      paths: { cornerPoints: 6, step: 120 },
      /** Things near the wanderer (within this, m) are offered to the grapple; the rest are not tested. */
      nearRange: 320,
      /** ...a list rebuilt every this many physics steps. */
      refreshSteps: 6,
      /** A moving ring's edge keeps this far from structure (m) along its carrier's whole path. */
      ringMargin: 2,
      /**
       * Maglev loops (D152): rounded street corners (m), trains per loop and cars per train, the
       * rail raised `bump` m up to `tries` times until clear. Cars keep `carGap` m from structure
       * (the station's girders sit right under them). A ring rides `ringLift` m above its car's center.
       */
      rails: { cornerRadius: 36, trains: 4, cars: 4, bump: 15, tries: 8, carGap: 2, ringLift: 17 },
      /**
       * Lit cars full of silhouettes: a window band down each side (height and center as shares of
       * the car's height, length as a share of its length), and riders standing in it every
       * `figureSpacing` m with chance `figureFill`, sized (m), feet `figureSink` m below the band,
       * drawn within `figureRange` m. Window color is HDR.
       */
      trainLook: {
        windowColor: 0xffb45a,
        windowGlow: 1.8,
        bandY: 0.12,
        bandHeight: 0.36,
        bandLength: 0.86,
        figureSpacing: 1.6,
        figureFill: 0.55,
        figureHeight: [1.2, 1.75] as Range,
        figureWidth: [0.45, 0.7] as Range,
        figureSink: 0.5,
        figureColor: 0x0a0810,
        figureRange: 600,
      },
      traffic: {
        /** Vehicle types: size (width, height, length, m) and the lights' spread (share of width). */
        types: {
          pod: { size: [3.2, 2.2, 6.5] as [number, number, number], lights: 0.7 },
          bus: { size: [4.2, 4, 17] as [number, number, number], lights: 0.8 },
          cargo: { size: [6, 5.5, 38] as [number, number, number], lights: 0.8 },
          drone: { size: [2.4, 0.9, 2.4] as [number, number, number], lights: 0.9 },
        },
        /** Gap between one vehicle's tail and the next one's nose (m). */
        gap: [26, 120] as Range,
        /** Both directions of a route run this far either side of the streets' centerlines (m). */
        laneOffset: 9,
        cornerRadius: 22,
        /** A lane's centerline keeps this far from structure (m); its dressing keep-out is this wide. */
        clearGap: 10,
        clearRadius: 7,
        /** A ring-carrying drone's ring rides this far above it (m). */
        ringLift: 15,
        /** If a route's height is blocked, it is tried this much higher, up to `tries` times (m). */
        bump: 12,
        tries: 8,
        /** Beyond `streakFrom` m vehicles are drawn as light streaks, to `drawRange`; at most `maxDrawn` in all. */
        streakFrom: 600,
        drawRange: 2400,
        maxDrawn: 1500,
        /** A streak is as long as this many seconds of travel, and this thick (m). */
        streakSeconds: 0.3,
        streakWidth: 1.2,
        /** Near miss (trials doc): within this of a vehicle's body (m), faster than `minSpeed` relative; re-armed beyond `rearm`. */
        nearMiss: 10,
        rearm: 20,
        minSpeed: 8,
        /** Lights (HDR multipliers): headlights, tail lights, window strips. */
        headColor: 0xdfeaff,
        tailColor: 0xd0203a,
        lightGlow: 3.2,
        windowColor: 0xffb02e,
        windowGlow: 1.6,
        bodyColor: 0x1a1430,
        /** Streak colors: oncoming (headlights) and going away (tail lights). */
        streakGlow: 2.2,
        /** A slow vertical bob so traffic floats (m, s). */
        bob: 0.35,
        bobPeriod: 5,
      },
      /**
       * Steam vents (D155): up to `count` grates on tower walls in the Underhive band (m) within
       * `within` m of the middle, `spacing` m apart, each `grateHeight` tall and covering its column,
       * with an updraft of `speed` m/s, `radius` m wide and `height` m tall (the doc's "small updrafts").
       */
      vents: { count: 36, tries: 2000, within: 2400, band: [-1450, -560] as Range, spacing: 120, radius: 7, height: 70, speed: 9, grateHeight: 2 },
      /**
       * Ad blimps (D155): body size (width, height, length, m) and speed (m/s); loops along avenues
       * with corners rounded to `cornerRadius` m, kept `gap` m from structure, raised `bump` m up to
       * `tries` times. Billboard panels down each flank (a share of the length and height), drawn as
       * signs, within `drawRange` m.
       */
      /**
       * People (D162): figures stand on bridges, ledges, landmark girders and roofs (densities in
       * src/data/city/crowds.ts). At most `maxPeople` drawn (train riders included), nearest first: the
       * model within `nearRange` m, flat silhouettes to `farRange`, none beyond. A `paceShare` walk to
       * and fro up to `paceDistance` m at `paceSpeed` m/s; within `turnRange` m they turn toward the glider.
       */
      crowds: {
        maxPeople: 4000,
        nearRange: 80,
        farRange: 250,
        height: [1.55, 1.9] as Range,
        width: [0.42, 0.55] as Range,
        paceShare: 0.2,
        paceDistance: [1, 4] as Range,
        paceSpeed: 0.9,
        turnRange: 40,
        /** Turned fully toward the glider within this (m), blending out to turnRange. */
        turnFull: 22,
        /** Idle glances: yaw swing (radians) and rate (Hz). */
        glance: 0.35,
        glanceRate: 0.07,
        /** Space between figures and the ends and edges of what they stand on (m). */
        margin: 1,
        /** Coats: muted colors, kept dark so figures read as silhouettes against the light. */
        coatColors: [0x2a2430, 0x33281f, 0x1f2a33, 0x3a2a2e, 0x262626, 0x30343a] as number[],
        silhouetteColor: 0x0a0810,
      },
      blimps: {
        size: [22, 20, 70] as [number, number, number],
        speed: 7,
        cornerRadius: 50,
        gap: 12,
        bump: 40,
        tries: 10,
        panel: [0.62, 0.5] as [number, number],
        bodyColor: 0x24203a,
        drawRange: 3000,
      },
      /**
       * Sign animation (D154): every sign breathes (rate range in Hz, depth as a share of its
       * brightness); `scrollShare` of signs scroll their glyphs (glyph cells per second); a
       * `flickerShare` stutter to `flickerDim` for part of a `flickerBlock` s block, with chance
       * `flickerChance` per block, so never more than one flash per block.
       */
      signs: {
        breatheRate: [0.08, 0.3] as Range,
        breatheDepth: 0.22,
        scrollShare: 0.35,
        scrollSpeed: [0.3, 1.1] as Range,
        flickerShare: 0.08,
        flickerBlock: 0.6,
        flickerChance: 0.25,
        flickerDim: 0.25,
      },
      /** Near-miss feedback: the speed streaks flare for this long (s) as if this much faster (m/s). */
      nearMissStreak: { time: 0.45, speed: 40 },
    },
  },

  // ───────────────────────── Debug only ─────────────────────────
  /** T9: free-fly camera, used until the player exists (M1). */
  debugFly: {
    speed: 40,
    fastMultiplier: 12,
    response: 6,
  },

  debug: {
    /** "Glide beside the train": metres to the car's right, and above its roof. */
    besideTrainOffset: [35, 20] as Range,
    /** D160: draws the wanderer's velocity (amber, per m/s) and angular velocity (cyan, per rad/s). */
    flightVectors: false,
    velocityScale: 0.15,
    angularScale: 3,
  },
};

export type Tuning = typeof tuning;
export type QualityPreset = keyof Tuning['quality'];
export const QUALITY_PRESETS = Object.keys(tuning.quality) as QualityPreset[];
