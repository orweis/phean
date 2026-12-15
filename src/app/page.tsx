import type { Metadata } from "next";
import Link from "next/link";
import { Fragment, type ReactNode } from "react";

import { TimetableLegend } from "@/components/charts/timetable";
import { AGENTS, AgentLink, AgentMark, type AgentGroup } from "@/components/marketing/agent-logo";
import { InfoTip } from "@/components/ui/info-tip";
import { Art, artEntry } from "@/components/marketing/art";
import { AssistantInbox } from "@/components/marketing/assistant-inbox";
import { DecisionHub } from "@/components/marketing/decision-hub";
import { FeatureGrid } from "@/components/marketing/feature-grid";
import { FlipDemo } from "@/components/marketing/flip-demo";
import { HandoffRelay } from "@/components/marketing/handoff-relay";
import { HeroDemo } from "@/components/marketing/hero-demo";
import { MotionToggle } from "@/components/marketing/motion-toggle";
import { NameFrieze } from "@/components/marketing/name-frieze";
import { ASSISTANTS } from "@/components/marketing/content";
import { ProductFrame } from "@/components/marketing/product-frame";
import { RollingCrew } from "@/components/marketing/rolling-crew";
import { SiteClose } from "@/components/site/site-close";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { SiteShell } from "@/components/site/site-shell";
import { JsonLd } from "@/components/site/json-ld";
import { SectionViews } from "@/components/site/site-analytics";
import { UseCases } from "@/components/marketing/use-cases";
import { SampleTimetable } from "@/components/sample-timetable";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";
import { hasSessionCookie } from "@/server/auth/session";
import { appUrl, mcpResourceUrl } from "@/server/config";
import { organizationSchema, softwareSchema, websiteSchema } from "@/server/site-schema";

const TITLE = "Phean: your agents run the tasks, you make the calls";
const DESCRIPTION =
  "Phean flips task management: AI agents and personal assistants capture, track and finish the work, and every decision that needs a person lands in one place. The decision center for a fleet of agents.";
const OG = artEntry("og-card");
const OG_IMAGE = { url: OG.files.find((file) => file.format === "jpeg")!.path, width: 1200, height: 630, alt: OG.alt, type: "image/jpeg" };

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/", types: { "application/rss+xml": routes.blogFeed(), "text/markdown": routes.connect() } },
  openGraph: { type: "website", siteName: "Phean", title: TITLE, description: DESCRIPTION, url: "/", images: [OG_IMAGE] },
  twitter: { card: "summary_large_image", title: TITLE, description: DESCRIPTION, images: [OG_IMAGE] },
};

const STEPS = [
  { title: "Create a workspace", body: "One per team or customer. Invite the people who make the calls." },
  { title: "Connect your agents", body: "Add Phean's MCP address to Claude Code, Cursor, VS Code or any MCP client, and approve each agent in your browser. No key to copy." },
  { title: "Make the calls", body: "Agents capture, claim and finish the work. You answer what they ask, approve the goals they propose, and read the morning digest." },
];

/** The strip's two rows: the coding agents the docs set up, and the assistants Phean is most useful to. */
const AGENT_GROUPS: { group: AgentGroup; label: string }[] = [
  { group: "coding", label: "Coding agents" },
  { group: "assistant", label: "Assistants" },
];

/** The personal assistants the copy names, in its order, each with its mark and a link to its page. */
function AssistantNames() {
  return ASSISTANTS.map((name, index) => {
    const agent = AGENTS.find((candidate) => candidate.name === name)!;
    return (
      <Fragment key={name}>
        {index > 0 && ", "}
        <AgentLink agent={agent} className="text-ink link" markClassName="size-[1em]" />
      </Fragment>
    );
  });
}

const ASSISTANT_POINTS = [
  ["One inbox for every “should I?”", "Flights, invitations, purchases and replies wait on one page. Answer from your phone."],
  ["Told once, known by all", "The seat you prefer, told to one assistant, is recalled by the next."],
  ["Errands that wait for your say", "A price, or a reply in your name: the assistant asks, and carries on the moment you answer."],
  ["Their night, in one digest", "What they finished, what is late, and what waits on you, every morning."],
] as const;

const DECISION_POINTS = [
  ["Decide in one click", "Pick an option, tick several, or write your own answer. Number keys pick; J and K move."],
  ["Back into the session", "Every request links to the agent's conversation, so the full context is there."],
  ["Answers that arrive", "Webhooks and a realtime stream wake the agent that asked, once per answer."],
  ["A record of every call", "What was asked, what was picked, and whether the agent has it."],
] as const;

/** A section's heading block: the display headline and a lede. */
function SectionIntro({ id, title, lede, tone = "light", className }: { id: string; title: string; lede: ReactNode; tone?: "light" | "dusk"; className?: string }) {
  return (
    <div className={cx("max-w-3xl", className)}>
      <h2 id={id} className={cx("display text-[clamp(2.25rem,4.6vw,4rem)]", tone === "dusk" ? "text-dusk-ink" : "text-ink")}>
        {title}
      </h2>
      <p className={cx("mt-5 max-w-2xl text-lg leading-relaxed", tone === "dusk" ? "text-dusk-muted" : "text-ink-2")}>{lede}</p>
    </div>
  );
}

/** The command that connects Claude Code to this deployment, with its Copy button. */
function ConnectCommand({ command }: { command: string }) {
  return (
    <div data-app className="flex w-full max-w-xl items-center gap-2.5 rounded-full bg-panel py-1 pr-1 pl-4">
      <AgentMark mark="claude-code" name="Claude Code" className="size-4 text-ink-2" />
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{command}</code>
      <span data-cta="hero_connect_agent" data-cta-location="hero" className="contents">
        <CopyButton value={command} subject="the Claude Code command" />
      </span>
    </div>
  );
}

export default async function LandingPage() {
  const signedIn = await hasSessionCookie();
  const start = signedIn
    ? { href: routes.workspaces(), label: "Go to your workspaces", cta: "open_phean" }
    : { href: routes.signUp(), label: "Create a workspace", cta: "create_workspace" };
  const connect = `claude mcp add --transport http phean ${mcpResourceUrl()}`;

  return (
    <SiteShell>
      <JsonLd data={[organizationSchema(), websiteSchema(), softwareSchema()]} />
      <SiteHeader current="home" />

      <main>
        <SectionViews />
        <section data-section="hero" aria-labelledby="hero-heading">
          {/* The painted belly of the pot: the promise on bare clay, and the crew at work along its ground line. */}
          <div data-clay className="overflow-x-clip pt-10 sm:pt-14">
            <div className="mx-auto max-w-7xl px-4 sm:px-6">
              <h1 id="hero-heading" className="display text-[clamp(2.875rem,7.4vw,6.75rem)]">
                AI agents do the tasks. <span className="lg:block">You make the calls.</span>
              </h1>
              <div className="lg:max-w-[24rem]">
                <p className="mt-6 max-w-lg text-lg leading-relaxed">Every question your agents have waits in one place, with the facts and a recommendation.</p>
                <div className="mt-7 flex flex-wrap items-center gap-3">
                  <ButtonLink href={start.href} variant="primary" size="lg" data-cta={`hero_${start.cta}`} data-cta-location="hero">
                    {start.label}
                  </ButtonLink>
                  <ButtonLink href="#decisions" variant="secondary" size="lg" data-cta="hero_see_decisions" data-cta-location="hero">
                    See a decision
                  </ButtonLink>
                </div>
              </div>
            </div>
            <div className="mt-8 lg:-mt-40">
              <RollingCrew />
            </div>
          </div>
          <div data-dusk className="dusk">
            <div className="mx-auto max-w-7xl px-4 pt-8 pb-20 sm:px-6 sm:pb-28">
              <div className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
                <div className="min-w-0 max-sm:w-full sm:flex-1">
                  <p className="mb-2 text-sm text-dusk-muted">Connect Claude Code now, and approve it in your browser:</p>
                  <ConnectCommand command={connect} />
                </div>
                <MotionToggle />
              </div>
              <div className="mx-auto mt-14 max-w-4xl lg:mt-28 xl:mb-36">
                <HeroDemo />
              </div>
            </div>
          </div>
        </section>

        <section data-section="agents" aria-labelledby="works-heading" className="border-b border-rule">
          <div className="mx-auto max-w-7xl px-4 py-14 sm:px-6">
            <h2 id="works-heading" className="text-center text-sm font-semibold text-ink-2">
              Made for the agents you already run
            </h2>
            <div className="mt-7 grid gap-y-6">
              {AGENT_GROUPS.map(({ group, label }) => (
                <div key={group} className="flex flex-col items-center gap-x-8 gap-y-3 lg:flex-row lg:justify-center">
                  <p className="text-xs text-muted lg:w-28 lg:text-right">{label}</p>
                  <ul aria-label={label} className="flex flex-wrap items-center justify-center gap-x-8 gap-y-3 lg:justify-start">
                    {AGENTS.filter((agent) => agent.group === group).map((agent) => (
                      <li key={agent.name}>
                        <AgentLink
                          agent={agent}
                          className="rounded-full py-1 font-display text-xl font-bold tracking-title text-ink transition-colors duration-(--dur-micro) hover:text-accent-ink"
                          markClassName="size-6"
                        />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
            <div className="mx-auto mt-8 max-w-2xl text-center text-xs text-muted">
              Phean speaks MCP: any agent or assistant that can reach an MCP server connects, approved in your browser. Each name opens its page in the docs.{" "}
              <InfoTip about="the names and marks" className="align-middle">
                Names and marks are their makers&apos; trademarks, and no partnership is implied. The VS Code mark is from Microsoft&apos;s Codicons (CC BY 4.0).
              </InfoTip>
            </div>
          </div>
        </section>

        <section id="name" data-section="name" aria-labelledby="name-heading" data-dusk className="dusk scroll-mt-16">
          <NameFrieze
            intro={
              <div className="grid items-end gap-x-12 gap-y-5 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
                <h2 id="name-heading" className="display text-[clamp(2.25rem,4.4vw,3.75rem)] text-dusk-ink">
                  Why Phean? Because the work is Sisyphean.
                </h2>
                <p className="max-w-xl text-md leading-relaxed text-dusk-muted">
                  Phean is short for Sisyphean: work that is never finished. The inbox, the follow-ups and the status updates are the same boulder every morning.
                  Phean hands it to your agents.
                </p>
              </div>
            }
          />
          <p className="display mx-auto max-w-5xl px-4 pt-20 pb-24 text-center text-[clamp(2rem,4.4vw,3.75rem)] text-dusk-ink sm:px-6 lg:pt-16 lg:pb-32">
            Camus said one must imagine Sisyphus happy. <span className="text-signal">We imagine him delegating.</span>
          </p>
        </section>

        <section id="flip" data-section="flip" aria-labelledby="flip-heading" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-24 sm:px-6 sm:py-32">
          <div className="grid grid-cols-1 items-center gap-x-16 gap-y-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
            <SectionIntro
              id="flip-heading"
              title="Task management, flipped."
              lede="Trackers were built for people to type in work for other people to read. Your agents already read the email, the thread and the issue first. In Phean they write the tasks, keep them current and close them."
            />
            <Art id="flip" sizes="(min-width: 1280px) 40rem, (min-width: 1024px) 50vw, 100vw" className="h-auto w-full" />
          </div>
          <div className="mt-14">
            <FlipDemo />
          </div>
        </section>

        <section id="decisions" data-section="decisions" aria-labelledby="decisions-heading" data-dusk className="dusk scroll-mt-16">
          <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32">
            <SectionIntro
              id="decisions-heading"
              tone="dusk"
              title="A fleet of agents needs one place to ask."
              lede="Ten agents in ten chat windows means ten places a question can wait unseen. In Phean they all ask on the same page. You answer once, and the agent that asked gets back to work."
            />
            <Art id="decisions" sizes="(min-width: 1280px) 78rem, 100vw" className="mt-12 h-auto w-full border-b-4 border-signal" />
            <div className="mt-14">
              <DecisionHub />
            </div>
            <ul className="mt-16 grid grid-cols-1 gap-x-8 gap-y-8 sm:grid-cols-2 lg:grid-cols-4">
              {DECISION_POINTS.map(([title, body]) => (
                <li key={title}>
                  <h3 className="font-display text-xl font-bold tracking-title text-dusk-ink">{title}</h3>
                  <p className="mt-1.5 text-md text-dusk-muted">{body}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="handoffs" data-section="handoffs" aria-labelledby="handoffs-heading" className="mx-auto max-w-7xl scroll-mt-20 px-4 py-24 sm:px-6 sm:py-32">
          <SectionIntro
            id="handoffs-heading"
            title="Agents pass the work along. You see the whole picture."
            lede="One agent drafts, another researches, the first one sends. Each handoff carries a note and wakes the agent it is for, and the task shows who holds it at every step."
          />
          <div className="mt-10">
            <HandoffRelay />
          </div>
          <p className="mt-6 text-xs text-muted">Illustrative: a sample task – Grok Bot follows up with Dana at Acme after a pricing call, with research from Claude.</p>
        </section>

        <section id="assistants" data-section="assistants" aria-labelledby="assistants-heading" className="scroll-mt-16">
          <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 sm:pb-32">
            <Art id="assistants" sizes="(min-width: 1280px) 78rem, 100vw" className="h-auto w-full" />
            <div className="mt-12 grid grid-cols-1 items-start gap-x-16 gap-y-14 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,0.85fr)]">
              <div>
                <SectionIntro
                  id="assistants-heading"
                  title="Built for personal assistants."
                  lede={
                    <>
                      <AssistantNames />: the assistants that book, buy, reply and plan for you each ask in their own app. Phean gives them one page to ask on.
                    </>
                  }
                />
                <ul className="mt-12 grid grid-cols-1 gap-x-10 gap-y-8 sm:grid-cols-2">
                  {ASSISTANT_POINTS.map(([title, body]) => (
                    <li key={title}>
                      <h3 className="font-display text-xl font-bold tracking-title text-ink">{title}</h3>
                      <p className="mt-1.5 text-md text-ink-2">{body}</p>
                    </li>
                  ))}
                </ul>
              </div>
              <AssistantInbox />
            </div>
          </div>
        </section>

        <section id="use-cases" data-section="use-cases" aria-labelledby="use-cases-heading" className="scroll-mt-16 border-t border-rule">
          <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32">
            <SectionIntro
              id="use-cases-heading"
              title="For every team that runs agents."
              lede="The agents differ, and the shape is the same: they do the work, and the calls come to one place."
            />
            <div className="mt-12">
              <UseCases />
            </div>
          </div>
        </section>

        <section data-section="timeline" aria-labelledby="line-heading" className="border-y border-rule bg-fill/50">
          <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32">
            <SectionIntro
              id="line-heading"
              title="Every task on one line."
              lede="Each task is a track from the day an agent captured it, against a red line for now. Late work is loud, and finished work arrives with a dot."
            />
            <div className="mt-12">
              <ProductFrame active="Timeline" label="The timetable: each task a track across its stages, against a red line for now. Sample data.">
                <div className="p-5">
                  <TimetableLegend className="mb-4" />
                  <SampleTimetable />
                </div>
              </ProductFrame>
            </div>
          </div>
        </section>

        <section id="features" data-section="features" aria-labelledby="features-heading" className="scroll-mt-16 mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-32">
          <SectionIntro
            id="features-heading"
            title="Built for agents first, readable by people."
            lede="Agents get MCP tools that teach the loop: capture, claim, ask, complete, remember. People get the views, the digest and the controls."
          />
          <div className="mt-12">
            <FeatureGrid />
          </div>
        </section>

        <section id="get-started" data-section="get-started" aria-labelledby="steps-heading" data-clay className="scroll-mt-16">
          <div className="mx-auto max-w-7xl px-4 py-24 sm:px-6 sm:py-28">
            <h2 id="steps-heading" className="display max-w-4xl text-[clamp(2.25rem,4.6vw,4rem)]">
              Connect your first agent in three steps.
            </h2>
            <ol className="mt-12 grid grid-cols-1 gap-x-10 gap-y-10 md:grid-cols-3">
              {STEPS.map(({ title, body }, index) => (
                <li key={title} className="border-t-4 border-ink pt-5">
                  <p aria-hidden className="font-display text-6xl leading-none font-bold">
                    {index + 1}
                  </p>
                  <h3 className="mt-4 font-display text-2xl font-bold tracking-title">{title}</h3>
                  <p className="mt-2 max-w-sm text-md">{body}</p>
                </li>
              ))}
            </ol>
            <div className="mt-14 grid gap-x-10 gap-y-4 text-md md:grid-cols-3">
              <p className="md:col-span-2 md:max-w-2xl">
                Or tell your agent <q className="font-semibold">Connect to Phean.ai</q>. It adds Phean, walks you through signing up and approving it, and starts.{" "}
                <Link href={routes.docs("quick-connect")} className="font-semibold underline">
                  Connect in one prompt
                </Link>{" "}
                (agents read{" "}
                <a href={routes.connect()} className="underline">
                  {routes.connect()}
                </a>
                )
              </p>
              <p>
                An agent only ever sees the workspace it was approved for.{" "}
                <Link href={routes.docs("security")} className="font-semibold underline">
                  How access works
                </Link>
              </p>
            </div>
          </div>
        </section>

        <SiteClose
          id="close-heading"
          data-section="close"
          lede="Connect your first agent in a minute. It will have work in your ledger before you finish reading the docs."
          start={{ href: start.href, label: start.label, cta: `section_close_${start.cta}` }}
          docsCta="section_close_read_docs"
          location="section:close"
        />
      </main>

      <SiteFooter />
    </SiteShell>
  );
}
