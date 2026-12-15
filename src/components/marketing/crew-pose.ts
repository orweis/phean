/*
 * How the crew pushes: where every part of every agent is, and the boulder with them, once they have
 * rolled it `distance` up the slope. A pure function of that distance, so it holds at any speed, and
 * backwards. Units are hundredths of the hill's width (cqw); x runs up the slope, y is height above it.
 *
 * Three things make it a push rather than a slide, and tests/crew-pose.test.ts holds it to them: a
 * foot that is down stays where it landed, a hand stays on what it pushes (the stone's own outline,
 * or the back in front), and the stone turns by as far as it has rolled.
 */

export interface Part {
  id: string;
  art: "rig-body" | "rig-limb" | "rig-foot" | "rig-paw" | "boulder";
  kind: "body" | "arm" | "leg" | "foot" | "paw" | "boulder" | "glow" | "light";
  /** The agent's height, which sizes the part; 0 for the boulder's. */
  tall: number;
  /** On the agent's far side: in its own shade. */
  far: boolean;
  transform: string;
}

type Point = readonly [x: number, y: number];

const RAD = Math.PI / 180;
/** Both feet's steps: how far the crew goes in one, and how much of it a foot is down for. */
export const CYCLE = 8;
export const STANCE = 0.62;
const GRIP = 0.6;

/** The boulder: its size, its radius every 5° clockwise from 3 o'clock (measured off the picture), and the mean. */
const STONE = 17;
// prettier-ignore
const RADII = [0.494,0.496,0.495,0.494,0.493,0.49,0.487,0.484,0.482,0.48,0.479,0.478,0.481,0.484,0.484,0.482,0.479,0.48,0.484,0.489,0.496,0.505,0.509,0.512,0.516,0.519,0.522,0.526,0.525,0.521,0.516,0.509,0.502,0.5,0.498,0.498,0.495,0.49,0.486,0.483,0.477,0.473,0.466,0.459,0.449,0.448,0.453,0.459,0.466,0.471,0.473,0.473,0.477,0.483,0.489,0.492,0.493,0.495,0.497,0.496,0.491,0.486,0.479,0.473,0.471,0.472,0.477,0.483,0.486,0.487,0.489,0.491];
export const ROLL = (STONE * RADII.reduce((sum, r) => sum + r, 0)) / RADII.length;

/** The body's back, as [down, across] in its picture's heights; its hip, its shoulder. */
// prettier-ignore
const BACK: readonly Point[] = [[0.35,0.15],[0.4,0.12],[0.45,0.096],[0.5,0.075],[0.55,0.057],[0.6,0.04],[0.65,0.022],[0.7,0.009],[0.75,0.005],[0.8,0.01]];
const HIP: Point = [0.8, 0.29];
const SHOULDER: Point = [0.52, 0.32];
const BODY = 0.8;
const HIP_HEIGHT = 0.345;
const LEAN = 24;
/** Starts the walk with both feet down, as it is again at every half of a cycle. */
const START = 0.0675;
const ARM = { width: 0.15, long: 0.15 / 0.4162 };
const LEG = { width: 0.19, long: 0.19 / 0.4162 };

const CREW = [
  { id: "lead", tall: 13.4, reach: 0.42, lag: 0 },
  { id: "mid", tall: 11.4, reach: 0.4, lag: 0.02 },
  { id: "tail", tall: 9.4, reach: 0.4, lag: 0.04 },
] as const;

const wrap = (value: number) => value - Math.floor(value);
const smooth = (t: number) => t * t * (3 - 2 * t);
const at = (table: readonly number[], index: number) => {
  const i = Math.floor(index);
  const size = table.length;
  return table[((i % size) + size) % size]! * (1 - (index - i)) + table[(((i + 1) % size) + size) % size]! * (index - i);
};
/** The stone's radius at an angle of its own, in degrees clockwise. */
const radius = (angle: number) => STONE * at(RADII, angle / 5);

/** How high the stone's centre rides: its lowest point is always just in the grass. */
function ride(turn: number) {
  let low = 0;
  for (let world = 40; world <= 140; world += 2) low = Math.max(low, radius(world - turn) * Math.sin(world * RAD));
  return low - 0.4;
}

interface Body {
  tall: number;
  hip: Point;
  lean: number;
}

/** A point of the body's picture, out on the hill. */
function on({ tall, hip, lean }: Body, [down, across]: Point): Point {
  const x = (across - HIP[1]) * BODY * tall;
  const y = (HIP[0] - down) * BODY * tall;
  const [sin, cos] = [Math.sin(lean * RAD), Math.cos(lean * RAD)];
  return [hip[0] + x * cos + y * sin, hip[1] - x * sin + y * cos];
}

function back(down: number): Point {
  const i = Math.min(BACK.length - 2, Math.max(0, Math.floor((down - 0.35) / 0.05)));
  const t = (down - BACK[i]![0]) / 0.05;
  return [down, BACK[i]![1] * (1 - t) + BACK[i + 1]![1] * t];
}

/** Where on the back in front a hand rests, and the way it presses (degrees clockwise from straight ahead). */
function holdBack(front: Body, down: number) {
  const [, edge] = back(down);
  // Just into the fur.
  const point = on(front, [down, edge + 0.02]);
  const [x0, y0] = on(front, back(down - 0.05));
  const [x1, y1] = on(front, back(down + 0.05));
  return { point, press: Math.atan2(x0 - x1, y0 - y1) / RAD };
}

/** The crew's places behind the stone, found once: each stands an easy arm's reach from what it pushes. */
const PLACES = (() => {
  const places: { hip: number; grip: number }[] = [];
  let front: Body | null = null;
  for (const { tall, reach } of CREW) {
    const body: Body = { tall, hip: [0, HIP_HEIGHT * tall], lean: LEAN };
    const [shoulder, high] = on(body, SHOULDER);
    let grip = 0.5;
    let touch = -ROLL;
    if (front) {
      while (grip < 0.75 && on(front, back(grip))[1] > high + 0.07 * tall) grip += 0.005;
      touch = on(front, back(grip))[0];
    }
    const hip = touch - reach * tall - shoulder;
    places.push({ hip, grip });
    front = { ...body, hip: [hip, HIP_HEIGHT * tall] };
  }
  return places;
})();

export interface Crew {
  parts: Part[];
  /** What the tests look at: each hand against what it pushes, each foot on the ground. */
  hands: { id: string; down: boolean; at: Point; arm: number }[];
  feet: { id: string; down: boolean; at: Point; leg: number }[];
  stone: { at: Point; turn: number };
}

/**
 * `strain` is a little more or less than `distance`, for the crew holding the stone against the hill:
 * their feet stay where they are. `effort`, from 0 to 1, is how hard they are driving: they lean into it.
 */
export function crewPose(distance: number, strain = 0, effort = 0): Crew {
  // Two heaves to a stride: the stone moves off with each leg's push and all but stops between them.
  const s = distance + 0.36 * Math.sin((4 * Math.PI * distance) / CYCLE) + strain;
  const turn = s / ROLL / RAD;
  const centre: Point = [s, ride(turn)];
  const back_: Part[] = [];
  const front_: Part[] = [];
  const hands: Crew["hands"] = [];
  const feet: Crew["feet"] = [];
  const part = (list: Part[], id: string, art: Part["art"], kind: Part["kind"], tall: number, far: boolean, [x, y]: Point, rotate: number, stretch = 1) =>
    list.push({ id, art, kind, tall, far, transform: `translate(${x.toFixed(3)}cqw, ${(-y).toFixed(3)}cqw) rotate(${rotate.toFixed(2)}deg) scale(1, ${stretch.toFixed(3)})` });
  /** A stuffed limb from one joint to another: it gives in its length, as plush does. */
  const limb = (list: Part[], id: string, kind: "arm" | "leg", tall: number, far: boolean, from: Point, to: Point) => {
    const { width, long } = kind === "arm" ? ARM : LEG;
    const [dx, dy] = [to[0] - from[0], to[1] - from[1]];
    const length = Math.hypot(dx, dy);
    const half = (width * tall) / 2;
    part(list, id, "rig-limb", kind, tall, far, [from[0] - (dx / length) * half, from[1] - (dy / length) * half], Math.atan2(-dx, -dy) / RAD, (length + 2 * half) / (long * tall));
    return length / tall;
  };

  let ahead: Body | null = null;
  CREW.forEach(({ id, tall, lag }, i) => {
    const place = PLACES[i]!;
    const stride = s / CYCLE + START - lag;
    // With each heave the body drives forward and low, then gathers itself.
    const heave = Math.sin(4 * Math.PI * stride);
    const root = s + place.hip;
    const body: Body = { tall, hip: [root + 0.018 * tall * heave, tall * (HIP_HEIGHT - 0.012 * heave)], lean: LEAN + 2.2 * heave + strain * 4 + 6 * effort };

    for (const far of [true, false]) {
      const side = `${id}-${far ? "far" : "near"}`;
      const u = wrap(stride + (far ? 0.5 : 0));
      const reach = (CYCLE * STANCE) / 2;
      const down = u < STANCE;
      const v = (u - STANCE) / (1 - STANCE);
      // Down, the foot stays put while the body goes over it; up, it swings through to the next place.
      const step = down ? reach - CYCLE * u : -reach + 2 * reach * smooth(v);
      const foot: Point = [root - 0.17 * tall + step + (far ? 0.03 * tall : 0), down ? 0 : 0.11 * tall * Math.sin(Math.PI * v)];
      const tilt = down ? 0 : 26 * Math.sin(Math.PI * Math.min(1, v * 1.35)) * (1 - v);
      const hip = on(body, [HIP[0] - 0.02, HIP[1] + (far ? 0.07 : -0.01)]);
      const list = far ? back_ : front_;
      const leg = limb(far ? front_ : list, `${side}-leg`, "leg", tall, far, hip, [foot[0], foot[1] + 0.12 * tall]);
      part(far ? front_ : list, `${side}-foot`, "rig-foot", "foot", tall, far, [foot[0], foot[1] - 0.25], tilt);
      feet.push({ id: side, down, at: foot, leg });
      if (far) part(front_, `${id}-body`, "rig-body", "body", tall, false, body.hip, body.lean);

      let point: Point;
      let press: number;
      let held = true;
      if (ahead) ({ point, press } = holdBack(ahead, place.grip - (far ? 0.035 : 0)));
      else {
        // Hand over hand: a palm rides up with the stone, lets go, and takes hold again lower down.
        const g = wrap(s / CYCLE + START + (far ? 0.25 : 0.75));
        held = g < GRIP;
        const sweep = (CYCLE * GRIP) / ROLL / RAD;
        const w = (g - GRIP) / (1 - GRIP);
        const world = 184 + (held ? sweep * (g / GRIP - 0.5) : sweep * (0.5 - smooth(w)));
        const off = held ? 0 : 0.8 * Math.sin(Math.PI * w);
        const r = radius(world - turn) + off;
        point = [centre[0] + r * Math.cos(world * RAD), centre[1] - r * Math.sin(world * RAD)];
        press = world - 180;
      }
      const wrist: Point = [point[0] - 0.13 * tall * Math.cos(press * RAD), point[1] + 0.13 * tall * Math.sin(press * RAD) - 0.035 * tall];
      const arm = limb(list, `${side}-arm`, "arm", tall, far, on(body, [SHOULDER[0], SHOULDER[1] + (far ? 0.05 : 0)]), wrist);
      part(list, `${side}-paw`, "rig-paw", "paw", tall, far, point, press);
      hands.push({ id: side, down: held, at: point, arm });
    }
    ahead = body;
  });

  const stone: Part[] = [];
  part(stone, "glow", "boulder", "glow", 0, false, centre, 0);
  part(back_, "boulder", "boulder", "boulder", 0, false, centre, turn);
  // The light stays where the sun is: it lies in the boulder, turned back by as much.
  part(back_, "light", "boulder", "light", 0, false, [0, 0], -turn);
  return { parts: [...stone, ...back_, ...front_], hands, feet, stone: { at: centre, turn } };
}
