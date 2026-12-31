/**
 * Who and what stands where in the hero's empty scenes, in hundredths of the scene's width: the point on
 * the ground (or the belt) and the size. `at` is how far along the line it stands, from the foot (0) to
 * the desk (1), which times what it does as the stone goes by. Later ones stand in front of earlier ones.
 */
export interface Standing {
  /** Behind a belt, before one, or the one at the foot of the line who sends the stone off. */
  place: "rear" | "front" | "foot";
  x: number;
  y: number;
  height: number;
  at: number;
  /** Has a thing beside it on the belt, and takes it off to let the stone by. */
  holds?: boolean;
}

export interface Lying {
  thing: "parcel" | "stack" | "envelope";
  x: number;
  y: number;
  width: number;
  /** On the main line only: when the one beside it takes it off the belt, to let the stone by. */
  at?: number;
}

export const CREW_WIDE: Standing[] = [
  { place: "rear", x: 20.43, y: 47.39, height: 8.43, at: 0.08, holds: true },
  { place: "rear", x: 33.39, y: 43.76, height: 8.43, at: 0.29, holds: true },
  { place: "rear", x: 44.21, y: 40.72, height: 8.43, at: 0.46, holds: true },
  { place: "rear", x: 50.21, y: 39.04, height: 8.43, at: 0.55 },
  { place: "rear", x: 56.61, y: 37.24, height: 8.43, at: 0.65, holds: true },
  { place: "rear", x: 62.54, y: 35.58, height: 8.43, at: 0.75, holds: true },
  { place: "rear", x: 67.71, y: 34.12, height: 8.43, at: 0.83, holds: true },
  { place: "rear", x: 73.39, y: 32.53, height: 8.43, at: 0.92, holds: true },
  { place: "rear", x: 56.87, y: 48.7, height: 5.36, at: 0.66 },
  { place: "rear", x: 62.25, y: 46.62, height: 5.36, at: 0.74 },
  { place: "rear", x: 67.41, y: 44.67, height: 5.36, at: 0.82 },
  { place: "rear", x: 72.72, y: 42.66, height: 5.36, at: 0.91 },
  { place: "rear", x: 77.73, y: 40.75, height: 5.36, at: 0.99 },
  { place: "rear", x: 70.76, y: 50.78, height: 5.36, at: 0.88 },
  { place: "rear", x: 79.81, y: 47.04, height: 5.36, at: 1 },
  { place: "rear", x: 89.04, y: 43.15, height: 5.36, at: 1 },
  { place: "foot", x: 7.93, y: 51.43, height: 9.21, at: 0 },
  { place: "front", x: 85.44, y: 41.67, height: 4.93, at: 1 },
  { place: "front", x: 81.16, y: 43.33, height: 4.93, at: 1 },
  { place: "front", x: 97.89, y: 43.75, height: 4.93, at: 1 },
  { place: "front", x: 93.22, y: 45.83, height: 4.93, at: 1 },
  { place: "front", x: 71.42, y: 47.37, height: 4.93, at: 0.89 },
  { place: "front", x: 86.05, y: 49.01, height: 4.93, at: 1 },
  { place: "front", x: 66.53, y: 49.33, height: 4.93, at: 0.81 },
  { place: "front", x: 61.86, y: 51.14, height: 4.93, at: 0.74 },
  { place: "front", x: 79.45, y: 51.99, height: 4.93, at: 1 },
  { place: "front", x: 57.38, y: 53.09, height: 4.93, at: 0.66 },
  { place: "front", x: 75.04, y: 54.15, height: 4.93, at: 0.94 },
];

export const THINGS_WIDE: Lying[] = [
  { thing: "envelope", x: 24.57, y: 43.16, width: 4, at: 0.08 },
  { thing: "stack", x: 37.54, y: 39.34, width: 3.86, at: 0.29 },
  { thing: "envelope", x: 48.36, y: 36.48, width: 3.71, at: 0.46 },
  { thing: "stack", x: 60.75, y: 32.83, width: 3.71, at: 0.65 },
  { thing: "parcel", x: 66.68, y: 31.24, width: 3.14, at: 0.75 },
  { thing: "envelope", x: 71.86, y: 29.86, width: 3.57, at: 0.83 },
  { thing: "parcel", x: 77.54, y: 28.19, width: 3.14, at: 0.92 },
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
  { place: "rear", x: 61.57, y: 57.71, height: 19.14, at: 0.7, holds: true },
  { place: "rear", x: 51.79, y: 70.57, height: 20.71, at: 0.5, holds: true },
  { place: "rear", x: 40.36, y: 85.07, height: 22.79, at: 0.28, holds: true },
  { place: "rear", x: 27.5, y: 100.21, height: 25.21, at: 0.02, holds: true },
  { place: "rear", x: 78.79, y: 110.79, height: 17.14, at: 1 },
  { place: "rear", x: 68.57, y: 113.14, height: 17.71, at: 0.84 },
  { place: "foot", x: 15, y: 118.93, height: 28.21, at: 0 },
  { place: "front", x: 93.21, y: 113.71, height: 17.43, at: 1 },
  { place: "front", x: 84.14, y: 115.71, height: 17.71, at: 1 },
];

export const THINGS_PHONE: Lying[] = [
  { thing: "parcel", x: 68.21, y: 51.14, width: 8.71, at: 0.7 },
  { thing: "envelope", x: 59.86, y: 62, width: 8.43, at: 0.5 },
  { thing: "stack", x: 48.29, y: 75.14, width: 10.43, at: 0.28 },
  { thing: "envelope", x: 34.71, y: 90.14, width: 10.43, at: 0.02 },
  { thing: "envelope", x: 74.29, y: 105.86, width: 7.86 },
];
