import { Art } from "./art";
import { Hill } from "./crew";

const BEATS = [
  ["Agents push", "They capture the work from email, chat and issues, claim it so no two collide, and roll it uphill all day."],
  ["You make the call", "At the top they stop and ask: one question, its options and their recommendation. You answer in a tap."],
  ["The next one is waiting", "It comes back every morning. It always will. This time you are not the one pushing."],
] as const;

/**
 * The name, told by climbing it: on a large screen the section holds while the crew rolls the boulder
 * up to a person, in step with the scroll (`.climb` in site.css); on a smaller one they climb as the hill comes up it.
 */
export function NameClimb() {
  return (
    <div className="climb climb-track">
      <div className="climb-pin">
        <div className="relative z-10 mx-auto w-full max-w-7xl px-4 pt-24 sm:px-6 lg:pt-12">
          <div className="max-w-[36rem]">
            <h2 id="name-heading" className="display text-[clamp(2.125rem,4.2vw,3.5rem)] text-dusk-ink">
              Why Phean? Because the work is Sisyphean.
            </h2>
            <p className="mt-5 text-md leading-relaxed text-dusk-muted">
              Phean is short for Sisyphean: work that is never finished. The inbox, the follow-ups and the status updates are the same boulder every morning. Phean hands
              it to your agents.
            </p>
          </div>
        </div>
        <div className="climb-scene">
          <Hill climb="scroll" night label="The name as a scene: three AI agents rolling a boulder up a hill at night, to a person who gives them a thumbs-up.">
            <span className="hill-person">
              <Art id="person" sizes="(min-width: 64rem) 8vw, 15vw" decorative />
            </span>
          </Hill>
        </div>
        <ol className="climb-beats">
          {BEATS.map(([title, body]) => (
            <li key={title}>
              <h3 className="font-display text-xl font-bold tracking-title text-dusk-ink">{title}</h3>
              <p className="mt-1.5 text-sm text-dusk-muted">{body}</p>
            </li>
          ))}
        </ol>
      </div>
    </div>
  );
}
