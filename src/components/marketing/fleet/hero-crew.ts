/**
 * Who and what stands where in the hero's empty scenes, in hundredths of the scene's width: the point on
 * the ground (or the belt) and the size. `at` is how far along the line it stands, from the foot (0) to
 * the desk (1), which times what it does as the stone goes by. Later ones stand in front of earlier ones,
 * and all of "front" before all of "rear": so no one before a far belt may overlap one behind a nearer belt.
 */
export interface Standing {
  /** Behind a belt, before one, or the one at the foot of the line who sends the stone off. */
  place: "rear" | "front" | "foot";
  x: number;
  y: number;
  height: number;
  at: number;
  /** The thing beside it on the belt, which it lifts to let the stone by: its width and where it lies, from the agent's feet, in the agent's own heights. */
  holds?: Lying;
}

/** Where the main belt starts and ends, up its middle, and how many of its slats go by in a whole run (`hero-slats*.svg`). */
export const BELT = {
  wide: { foot: [15.6, 45.5], head: [80.3, 27.45], slats: 30, shrink: 0.98846 },
  phone: { foot: [28, 104], head: [72.8, 51.2], slats: 11, shrink: 0.97365 },
} as const;

export interface Lying {
  thing: "parcel" | "stack" | "envelope";
  x: number;
  y: number;
  width: number;
}

export const CREW_WIDE: Standing[] = [
  { place: "rear", x: 20.43, y: 47.39, height: 8.43, at: 0.08, holds: { thing: "envelope", width: 0.475, x: 0.2, y: -0.42 } },
  { place: "rear", x: 33.39, y: 43.76, height: 8.43, at: 0.29, holds: { thing: "stack", width: 0.458, x: 0.2, y: -0.44 } },
  { place: "rear", x: 44.21, y: 40.72, height: 8.43, at: 0.46, holds: { thing: "envelope", width: 0.441, x: 0.2, y: -0.42 } },
  { place: "rear", x: 50.21, y: 39.04, height: 8.43, at: 0.55, holds: { thing: "parcel", width: 0.373, x: 0.2, y: -0.43 } },
  { place: "rear", x: 56.61, y: 37.24, height: 8.43, at: 0.65, holds: { thing: "stack", width: 0.441, x: 0.2, y: -0.44 } },
  { place: "rear", x: 62.54, y: 35.58, height: 8.43, at: 0.75, holds: { thing: "parcel", width: 0.373, x: 0.2, y: -0.43 } },
  { place: "rear", x: 67.71, y: 34.12, height: 8.43, at: 0.83, holds: { thing: "envelope", width: 0.424, x: 0.2, y: -0.42 } },
  { place: "rear", x: 73.39, y: 32.53, height: 8.43, at: 0.92, holds: { thing: "parcel", width: 0.373, x: 0.2, y: -0.43 } },
  { place: "rear", x: 56.87, y: 48.7, height: 5.36, at: 0.66 },
  { place: "rear", x: 62.25, y: 46.62, height: 5.36, at: 0.74 },
  { place: "rear", x: 67.41, y: 44.67, height: 5.36, at: 0.82 },
  { place: "rear", x: 72.72, y: 42.66, height: 5.36, at: 0.91 },
  { place: "rear", x: 77.73, y: 40.75, height: 5.36, at: 0.99 },
  { place: "rear", x: 70.76, y: 50.78, height: 5.36, at: 0.88 },
  { place: "rear", x: 79.81, y: 47.04, height: 5.36, at: 1 },
  { place: "rear", x: 89.04, y: 43.15, height: 5.36, at: 1 },
  { place: "foot", x: 7.93, y: 51.43, height: 9.21, at: 0 },
  { place: "front", x: 84.4, y: 42.1, height: 4.93, at: 1 },
  { place: "front", x: 97.89, y: 43.75, height: 4.93, at: 1 },
  { place: "front", x: 93.22, y: 45.83, height: 4.93, at: 1 },
  { place: "front", x: 75.2, y: 45.93, height: 4.93, at: 0.95 },
  { place: "front", x: 86.05, y: 49.01, height: 4.93, at: 1 },
  { place: "front", x: 66.53, y: 49.33, height: 4.93, at: 0.81 },
  { place: "front", x: 61.86, y: 51.14, height: 4.93, at: 0.74 },
  { place: "front", x: 79.45, y: 51.99, height: 4.93, at: 1 },
  { place: "front", x: 57.38, y: 53.09, height: 4.93, at: 0.66 },
  { place: "front", x: 75.04, y: 54.15, height: 4.93, at: 0.94 },
];

export const THINGS_WIDE: Lying[] = [
  { thing: "parcel", x: 56.87, y: 48.19, width: 2.21 },
  { thing: "parcel", x: 60.24, y: 46.77, width: 2.21 },
  { thing: "parcel", x: 63.55, y: 45.5, width: 2.21 },
  { thing: "parcel", x: 66.78, y: 44.23, width: 2.21 },
  { thing: "parcel", x: 69.98, y: 42.98, width: 2.21 },
  { thing: "parcel", x: 73.16, y: 41.73, width: 2.21 },
  { thing: "parcel", x: 76.27, y: 40.48, width: 2.21 },
  { thing: "parcel", x: 79.28, y: 39.26, width: 2.21 },
  { thing: "parcel", x: 82.26, y: 38.04, width: 2.21 },
  { thing: "parcel", x: 73.45, y: 49.46, width: 2.21 },
  { thing: "parcel", x: 76.76, y: 48.02, width: 2.21 },
  { thing: "parcel", x: 80.06, y: 46.6, width: 2.21 },
  { thing: "parcel", x: 83.24, y: 45.21, width: 2.21 },
  { thing: "parcel", x: 86.32, y: 43.79, width: 2.21 },
  { thing: "parcel", x: 89.48, y: 42.44, width: 2.21 },
  { thing: "parcel", x: 92.97, y: 40.85, width: 2.21 },
  { thing: "parcel", x: 96.15, y: 39.51, width: 2.21 },
  { thing: "parcel", x: 99.26, y: 38.16, width: 2.21 },
];

export const CREW_PHONE: Standing[] = [
  { place: "rear", x: 61.57, y: 57.71, height: 19.14, at: 0.7, holds: { thing: "parcel", width: 0.455, x: 0.347, y: -0.343 } },
  { place: "rear", x: 51.79, y: 70.57, height: 20.71, at: 0.5, holds: { thing: "envelope", width: 0.407, x: 0.39, y: -0.414 } },
  { place: "rear", x: 40.36, y: 85.07, height: 22.79, at: 0.28, holds: { thing: "stack", width: 0.458, x: 0.348, y: -0.436 } },
  { place: "rear", x: 27.5, y: 100.21, height: 25.21, at: 0.02, holds: { thing: "envelope", width: 0.414, x: 0.286, y: -0.399 } },
  { place: "rear", x: 78.79, y: 110.79, height: 17.14, at: 1 },
  { place: "rear", x: 68.57, y: 113.14, height: 17.71, at: 0.84 },
  { place: "foot", x: 15, y: 118.93, height: 28.21, at: 0 },
  { place: "front", x: 93.21, y: 113.71, height: 17.43, at: 1 },
  { place: "front", x: 84.14, y: 115.71, height: 17.71, at: 1 },
];

export const THINGS_PHONE: Lying[] = [{ thing: "envelope", x: 74.29, y: 105.86, width: 7.86 }];
