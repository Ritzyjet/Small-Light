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
    walkSpeed: 3.0,
    /** SHOULD: hold Shift. */
    strideSpeed: 4.5,
    gravity: 9.8,
    jumpHeight: 1.0,
    stepUp: 0.4,
    slopeLimitDeg: 50,
  },

  falling: {
    terminalSpeed: 70,
  },

  glide: {
    unfurlTime: 0.4,
    minSpeed: 14,
    maxSpeed: 60,
    cruiseSpeed: 18,
    /** At cruise speed; 18 / 1.2 gives a glide ratio of 15:1. */
    cruiseSinkRate: 1.2,
    /** Height gain on pull-up ≈ efficiency × (v² − cruise²) / (2g). */
    pullUpEfficiency: 0.7,
    bankLimitDeg: 60,
    /** D2: unfurling above maxSpeed bleeds down to it over this long. */
    overspeedBleedTime: 1.0,
  },

  landing: {
    /** D1: measured along the ground normal. Below this, furl and walk on. */
    softLandingSpeed: 12,
    skidRollDuration: 1.5,
  },

  updraft: {
    /** Upward velocity of vent / exhaust columns. */
    speed: [8, 14] as Range,
  },

  grapple: {
    range: 120,
    coneDeg: 12,
    /** Time for the rope to bring the player to the target's velocity. */
    velocityMatchTime: 2,
    maxAttachTime: 20,
    /** D7: the rope snaps beyond this distance. */
    snapDistance: 200,
    releaseBonusFraction: 0.2,
    releaseSpeedCap: 60,
    cooldown: 1.5,
    /** D3: whales get their own, longer limit. */
    whaleMaxAttachTime: 45,
  },

  catch: {
    fadeDuration: 1.2,
    /** Stable contact time before ground counts as "last safe ground". */
    safeGroundContactTime: 2,
    /** Hold R / Y this long to trigger the catch by hand. */
    recoverHoldTime: 3,
  },

  camera: {
    fov: 70,
    /** FOV rises with fall/flight speed (disabled by reduce motion). */
    fovMaxAtSpeed: 85,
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

  // ───────────────────────── Activation and wake (§7) ─────────────────────────
  activation: {
    holdTime: 1.2,
    waveSpeed: 80,
    /** D13: echo delay = distance / echoSpeed. */
    echoSpeed: 300,
  },

  wake: {
    maxVolumes: 24,
    sortInterval: 0.5,
    /** Accessibility: never more luminance flashes per second than this. */
    maxFlashesPerSecond: 3,
    /** Budget for all wake volumes, milliseconds per frame. */
    budgetMs: 1,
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
  },

  reunion: {
    /** Controls ease out inside this distance of the adult. */
    approachDistance: 6,
  },

  // ───────────────────────── Audio (§11) ─────────────────────────
  audio: {
    roomToneDb: -40,
    /** No more than one swell per this many seconds, never overlapping. */
    minSwellInterval: 180,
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
    color: 0x0d0f18,
    /** FogExp2 density; 0.00012 leaves about 40% visibility at 8 km. */
    density: 0.00012,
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

  input: {
    /** Radians per pixel of mouse movement. */
    mouseSensitivity: 0.0022,
    invertY: false,
    gamepadDeadzone: 0.15,
    /** Radians per second at full right-stick deflection. */
    gamepadLookSpeed: 2.6,
  },

  // ───────────────────────── Debug only ─────────────────────────
  /** T9: free-fly camera, used until the player exists (M1). */
  debugFly: {
    speed: 40,
    fastMultiplier: 12,
    response: 6,
  },

  /** M0 reference field. Replaced by the M1 test chamber. */
  testScene: {
    halfExtent: 10000,
    pillarSpacing: 300,
    stripChance: 0.3,
  },
};

export type Tuning = typeof tuning;
export type QualityPreset = keyof Tuning['quality'];
export const QUALITY_PRESETS = Object.keys(tuning.quality) as QualityPreset[];
