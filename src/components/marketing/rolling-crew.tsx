import { Art } from "./art";

/**
 * The hero's frieze, in motion: three robots, in two drawings held in turn, push a boulder that turns
 * as the ground runs back beneath them. All of it is transforms and opacity (site.css), looping until
 * the page's pause; with motion off it is one still picture.
 */
export function RollingCrew() {
  const sizes = "(min-width: 64rem) 42vw, 64vw";
  return (
    <div data-demo className="crew">
      <div className="mx-auto flex max-w-7xl justify-center px-4 sm:px-6 lg:justify-end">
        <div className="crew-scene">
          <Art id="boulder" sizes="(min-width: 64rem) 24vw, 35vw" priority decorative className="crew-boulder" />
          <Art id="crew-a" sizes={sizes} priority className="crew-walk" frame="a" />
          <Art id="crew-b" sizes={sizes} priority decorative className="crew-walk" frame="b" />
        </div>
      </div>
      <div aria-hidden className="meander" />
    </div>
  );
}
