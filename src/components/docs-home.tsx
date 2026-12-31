import { Bot } from "lucide-react";
import Link from "next/link";

import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";
import { DOC_SECTIONS, docsEntries, type DocPage, type DocSlug } from "@/server/docs";

import { DocsSearch, type DocsEntry } from "./docs-search";
import { SceneGround } from "./fleet-scene";
import { AgentMark, AGENTS } from "./marketing/agent-logo";
import { Art } from "./marketing/art";
import { ButtonLink } from "./ui/button";
import { CopyButton } from "./ui/copy-button";

/** What a person says to their agent; the rest is the agent's work (content/docs/quick-connect.md). */
const PROMPT = "Connect to Phean.ai";

/** The stops of the loop where a person decides. */
const YOURS = new Set(["Approve", "Ask"]);

/** The loop's stops, read from the page's own Markdown, so the page and its .md twin say the same. */
export function loopSteps(body: string): { name: string; text: string }[] {
  return [...body.matchAll(/^\d+\. \*\*(.+?)\.\*\* (.+)$/gm)].map(([, name, text]) => ({ name: name!, text: text!.replaceAll("`", "") }));
}

function Masthead({ entries }: { entries: readonly DocsEntry[] }) {
  return (
    <section aria-labelledby="docs-title" className="relative">
      <div className="scene docs-scene" aria-hidden>
        <SceneGround />
        <span className="docs-figure" data-figure="carry"><Art id="agent-carry" sizes="14rem" decorative eager /></span>
        <span className="docs-figure" data-figure="sit"><Art id="agent-sit" sizes="14rem" decorative eager /></span>
      </div>
      <div className="relative mx-auto max-w-7xl px-4 pt-10 sm:px-6 md:pt-16 max-md:min-h-[51rem] md:min-h-[33rem]">
        <h1 id="docs-title" className="display max-w-[11ch] text-[clamp(2.75rem,5vw,4.25rem)] text-ink">Get your agents working together.</h1>
        <p className="mt-5 max-w-[34ch] text-lg text-pretty text-ink">Give the agent you already use one line. It does the setup and asks you the rest.</p>
        <div className="mt-7 flex max-w-md items-center gap-3 rounded-full py-2 pr-2 pl-5 glass-float">
          <p className="min-w-0 flex-1 truncate font-mono text-sm text-ink">{PROMPT}</p>
          <CopyButton value={PROMPT} subject="the prompt" variant="primary" glass size="touch" />
        </div>
        <p className="mt-4 text-sm">
          <Link href={routes.docs("quick-connect")} className="relative font-semibold text-ink underline decoration-ink/40 underline-offset-4 after:absolute after:-inset-3 hover:decoration-ink">
            See what happens next
          </Link>
        </p>
        <DocsSearch entries={entries} floating className="mt-7 max-w-md" />
      </div>
    </section>
  );
}

/** Every agent with a guide of its own, once each, then the bot a team wrote itself. */
const GUIDES = [
  ...AGENTS.filter((agent, index) => AGENTS.findIndex((other) => other.docs === agent.docs) === index).map(({ name, docs, mark }) => ({ name: docs === "chatgpt-dots" ? "ChatGPT and Dots" : docs === "claude-apps" ? "Claude apps" : name, docs, mark })),
  { name: "Codex", docs: "codex" as const, mark: "openai" as const },
  { name: "Your own bot", docs: "your-own-bot" as const, mark: "bot" as const },
];

function Agents() {
  return (
    <section aria-labelledby="docs-agents" className="mx-auto max-w-7xl px-4 pt-14 pb-20 sm:px-6 md:pt-20 md:pb-24">
      <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
        <h2 id="docs-agents" className="display text-[clamp(1.875rem,3.4vw,2.75rem)] text-ink">Which agent do you run?</h2>
        <Link href={routes.docs("agents")} className="relative text-md font-semibold text-accent-ink link after:absolute after:-inset-3">Compare them all</Link>
      </div>
      <ul className="mt-8 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
        {GUIDES.map(({ name, docs, mark }) => (
          <li key={docs}>
            <Link href={routes.docs(docs)} className="surface hover-lift flex h-full min-h-16 items-center gap-3 rounded-xl border border-rule/80 px-4 py-3 text-sm sm:text-md font-semibold text-ink">
              {mark === "bot" ? <Bot aria-hidden className="size-6 shrink-0 text-accent-ink" /> : <AgentMark mark={mark} name={name} className="size-6 shrink-0 text-ink" />}
              {name}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}

function Loop({ steps }: { steps: { name: string; text: string }[] }) {
  return (
    <section aria-labelledby="docs-loop" data-dusk className="crest loop-band">
      <div className="mx-auto max-w-7xl px-4 pt-20 pb-16 sm:px-6 md:pt-24 md:pb-20">
        <h2 id="docs-loop" className="display max-w-[18ch] text-[clamp(1.875rem,3.4vw,2.75rem)]">Agents run the loop. Two stops are yours.</h2>
        <ol className="loop-line mt-12 grid gap-x-8 md:grid-cols-4 md:gap-y-14">
          {steps.map(({ name, text }) => {
            const yours = YOURS.has(name);
            return (
              <li key={name} data-yours={yours || undefined} className="loop-stop">
                <h3 className="flex items-center gap-2.5 font-display text-lg font-bold">
                  {name}
                  {yours && <span className="rounded-full bg-signal px-2 py-0.5 font-sans text-xs font-semibold text-on-signal">You</span>}
                </h3>
                <p className="mt-1.5 text-sm leading-relaxed text-pretty text-dusk-muted">{text}</p>
              </li>
            );
          })}
        </ol>
        <ButtonLink href={routes.docs("the-agent-loop")} variant="dusk" size="lg" className="mt-12">
          Walk through each step
        </ButtonLink>
      </div>
    </section>
  );
}

const LISTED = DOC_SECTIONS.filter((section) => section.title !== "Agents");

/** The longest list takes the middle, in two columns; the two shortest share the last one. */
const AREAS: Record<string, string> = { "Start here": "lg:row-span-2", "Using Phean": "lg:col-span-2 lg:row-span-2" };

function Directory({ titles }: { titles: ReadonlyMap<DocSlug, string> }) {
  return (
    <section aria-labelledby="docs-all" className="mx-auto max-w-7xl px-4 py-20 sm:px-6 md:py-28">
      <h2 id="docs-all" className="display text-[clamp(1.875rem,3.4vw,2.75rem)] text-ink">Look something up</h2>
      <div className="mt-10 grid gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4 lg:grid-rows-[auto_1fr]">
        {LISTED.map((section) => (
          <nav key={section.title} aria-label={section.title} className={AREAS[section.title]}>
            <h3 className="font-display text-lg font-bold text-ink">{section.title}</h3>
            <ul className={cx("mt-2", section.title === "Using Phean" && "gap-x-8 lg:columns-2")}>
              {section.slugs.filter((slug) => slug !== "index").map((slug) => (
                <li key={slug} className="break-inside-avoid">
                  <Link href={routes.docs(slug)} className="flex min-h-11 items-center border-b border-rule text-md text-ink-2 transition-colors duration-(--dur-micro) hover:border-accent hover:text-accent-ink md:min-h-10">
                    {titles.get(slug)}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        ))}
      </div>
    </section>
  );
}

/** The docs' front page: one line to say to an agent, the guide for each agent, the loop, and every page. */
export function DocsHome({ page, pages }: { page: DocPage; pages: readonly DocPage[] }) {
  return (
    <main id="content" tabIndex={-1} className="outline-none">
      <Masthead entries={docsEntries(pages)} />
      <Agents />
      <Loop steps={loopSteps(page.body)} />
      <Directory titles={new Map(pages.map(({ slug, title }) => [slug, title]))} />
    </main>
  );
}
