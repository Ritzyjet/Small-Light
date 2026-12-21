/**
 * Lantern City's ambient things (T3, trials doc, The living city: Ambient; D155). Ad blimps drift
 * slowly round loops of avenues (the widest canyons, so always clear of towers) high in the
 * Skyline and the Crown: x and z are where the loop's avenues should be (snapped to the plan's
 * nearest), y its height (m), raised until clear of bridges and landmarks; `reverse` flies it the
 * other way round. Steam vents are placed from the plan by `tuning.trials.living.vents`.
 */

export interface BlimpDef {
  id: string;
  x: [number, number];
  z: [number, number];
  y: number;
  reverse?: boolean;
}

export const BLIMPS: BlimpDef[] = [
  { id: 'blimp-north', x: [-1200, 600], z: [-2200, -700], y: 1650 },
  { id: 'blimp-east', x: [600, 2400], z: [-600, 1200], y: 1820, reverse: true },
  { id: 'blimp-west', x: [-2600, -800], z: [-200, 1600], y: 1950 },
  { id: 'blimp-crown', x: [-900, 900], z: [-800, 800], y: 2300, reverse: true },
  { id: 'blimp-south', x: [-600, 1400], z: [1400, 2800], y: 1500 },
  { id: 'blimp-far', x: [-3200, -1600], z: [-3000, -1400], y: 2100, reverse: true },
];
