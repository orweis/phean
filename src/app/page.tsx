import type { Metadata } from "next";
import Link from "next/link";

import { AGENTS, AgentLink, AgentMark, type AgentGroup } from "@/components/marketing/agent-logo";
import { InfoTip } from "@/components/ui/info-tip";
import { SiteFooter } from "@/components/site/site-footer";
import { SiteHeader } from "@/components/site/site-header";
import { JsonLd } from "@/components/site/json-ld";
import { SectionViews } from "@/components/site/site-analytics";
import { DeskCalls } from "@/components/marketing/fleet/desk-calls";
import { FleetBoard } from "@/components/marketing/fleet/fleet-board";
import { FloorLine } from "@/components/marketing/fleet/floor-line";
import { InsideTask } from "@/components/marketing/fleet/inside-task";
import { UseCases } from "@/components/marketing/use-cases";
import { ButtonLink } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { cx } from "@/lib/cx";
import { routes } from "@/lib/routes";
import { BRAND_IMAGE, socialMetadata } from "@/lib/social";
import { hasSessionCookie } from "@/server/auth/session";
import { appUrl, mcpResourceUrl } from "@/server/config";
import { organizationSchema, softwareSchema, websiteSchema } from "@/server/site-schema";

const TITLE = "Phean: run a fleet of agents from one desk";
const DESCRIPTION =
  "Your AI agents pick up the work, pass it on and finish it. You see the whole fleet on one page and answer only the questions that need a person.";

export const metadata: Metadata = {
  metadataBase: new URL(appUrl()),
  title: { absolute: TITLE },
  description: DESCRIPTION,
  alternates: { canonical: "/", types: { "application/rss+xml": routes.blogFeed(), "text/markdown": "/index.md" } },
  ...socialMetadata({ title: TITLE, description: DESCRIPTION, path: "/", image: BRAND_IMAGE }),
};

const STEPS = [
  { title: "Create a workspace", body: "One per team or customer." },
  { title: "Connect an agent", body: "Add Phean's address, then approve the agent in your browser." },
  { title: "Make the calls", body: "It starts filing work. You answer what it asks." },
];

/** The strip's two rows: the coding agents the docs set up, and the assistants Phean is most useful to. */
const AGENT_GROUPS: { group: AgentGroup; label: string }[] = [
  { group: "coding", label: "Coding agents" },
  { group: "assistant", label: "Assistants" },
];

const HEADING = "display text-[clamp(2.25rem,4.6vw,4rem)]";

/** Where an older link to a section of the earlier page lands now. */
function OldAnchors({ ids }: { ids: string[] }) {
  return ids.map((id) => <span key={id} id={id} aria-hidden className="absolute top-0 scroll-mt-16" />);
}

/** The command that connects Claude Code to this deployment, with its Copy button. */
function ConnectCommand({ command }: { command: string }) {
  return (
    <div className="flex w-full max-w-xl items-center gap-2.5 rounded-full bg-panel py-1 pr-1 pl-4 shadow-raised">
      <AgentMark mark="claude-code" name="Claude Code" className="size-4 text-ink-2" />
      <code className="min-w-0 flex-1 truncate font-mono text-xs text-ink">{command}</code>
      <span data-cta="connect_agent" data-cta-location="section:get-started" className="contents">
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
    <div className="min-h-dvh">
      <JsonLd data={[organizationSchema(), websiteSchema(), softwareSchema()]} />
      <SiteHeader current="home" />

      <main>
        <SectionViews />
        <section data-section="hero" aria-labelledby="hero-heading" data-sky className="fleet-hero">
          <div className="mx-auto w-full max-w-7xl px-4 sm:px-6">
            <div className="fleet-hero-copy">
              <h1 id="hero-heading" className="display text-[clamp(2.625rem,5.4vw,5rem)] text-ink">
                Run a fleet of agents from one desk.
              </h1>
              <p className="mt-5 max-w-[27rem] text-lg leading-relaxed text-ink">They pick up the work, pass it on and finish it. You make the calls.</p>
              <div className="mt-7 flex flex-wrap items-center gap-3">
                <ButtonLink href={start.href} variant="primary" size="lg" data-cta={`hero_${start.cta}`} data-cta-location="hero">
                  {start.label}
                </ButtonLink>
                <ButtonLink href="#decisions" variant="secondary" size="lg" data-cta="hero_see_decisions" data-cta-location="hero">
                  Make a call
                </ButtonLink>
              </div>
            </div>
          </div>
        </section>

        <section data-section="agents" aria-labelledby="works-heading">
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

        <section id="floor" data-section="floor" aria-labelledby="floor-heading" className="relative scroll-mt-16">
          <OldAnchors ids={["flip", "handoffs"]} />
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
            <h2 id="floor-heading" className={cx(HEADING, "max-w-3xl text-ink")}>
              Work goes in. Finished work comes out.
            </h2>
            <div className="mt-12">
              <FloorLine />
            </div>
          </div>
        </section>

        <section id="decisions" data-section="decisions" aria-labelledby="decisions-heading" data-dusk data-night className="dusk crest relative scroll-mt-16 overflow-clip">
          <div className="mx-auto grid max-w-7xl items-center gap-x-16 gap-y-10 px-4 py-24 sm:px-6 sm:py-32 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.05fr)]">
            <div>
              <h2 id="decisions-heading" className={cx(HEADING, "text-dusk-ink")}>
                Only what needs you reaches you.
              </h2>
              <p className="mt-5 max-w-md text-lg leading-relaxed text-dusk-muted">Each question comes with its options and a recommendation. Try it: three agents are waiting.</p>
            </div>
            <DeskCalls />
          </div>
        </section>

        <section id="features" data-section="features" aria-labelledby="features-heading" className="relative scroll-mt-16">
          <div className="mx-auto grid max-w-7xl gap-x-16 gap-y-10 px-4 py-20 sm:px-6 sm:py-32 lg:grid-cols-2">
            <h2 id="features-heading" className={cx(HEADING, "text-ink")}>
              Open any task. It&apos;s all in there.
            </h2>
            <InsideTask />
          </div>
        </section>

        <section id="fleet" data-section="fleet" aria-labelledby="fleet-heading" className="relative scroll-mt-16 bg-fill/50">
          <OldAnchors ids={["assistants"]} />
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
            <h2 id="fleet-heading" className={cx(HEADING, "max-w-3xl text-ink")}>
              The whole fleet, on one page.
            </h2>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-ink-2">Who holds what, how far each agent&apos;s access goes, and whose plan is running out.</p>
            <div className="mt-10">
              <FleetBoard />
            </div>
            <p className="mt-4 text-sm text-muted">A sample fleet. Your agents run where they run today; Phean keeps track of them.</p>
          </div>
        </section>

        <section id="use-cases" data-section="use-cases" aria-labelledby="use-cases-heading" className="scroll-mt-16">
          <div className="mx-auto max-w-7xl px-4 py-20 sm:px-6 sm:py-28">
            <h2 id="use-cases-heading" className={cx(HEADING, "max-w-3xl text-ink")}>
              What will your fleet make?
            </h2>
            <div className="mt-10">
              <UseCases />
            </div>
          </div>
        </section>

        <section id="get-started" data-section="get-started" aria-labelledby="steps-heading" className="scroll-mt-16">
          <div className="mx-auto max-w-7xl px-4 pb-24 sm:px-6 sm:pb-32">
            <h2 id="steps-heading" className={cx(HEADING, "text-ink")}>
              Start with one agent.
            </h2>
            <ol className="mt-10 grid gap-x-10 gap-y-8 md:grid-cols-3">
              {STEPS.map(({ title, body }, index) => (
                <li key={title}>
                  <h3 className="font-display text-2xl font-bold tracking-title text-ink">
                    {index + 1}. {title}
                  </h3>
                  <p className="mt-2 text-md text-ink-2">{body}</p>
                </li>
              ))}
            </ol>
            <div className="mt-12">
              <p className="mb-3 text-md font-semibold text-ink">Using Claude Code? This connects it:</p>
              <ConnectCommand command={connect} />
              <p className="mt-5 text-md text-ink-2">
                Or tell any agent <q className="font-semibold">Connect to Phean.ai</q>.{" "}
                <Link href={routes.docs("quick-connect")} className="font-semibold link">
                  How that works
                </Link>
              </p>
            </div>
          </div>
        </section>

        <section id="name" data-section="name" aria-labelledby="name-heading" data-dusk data-night className="dusk crest relative scroll-mt-16 overflow-clip">
          <div className="mx-auto max-w-7xl px-4 py-28 sm:px-6 sm:py-40">
            <h2 id="name-heading" className={cx(HEADING, "max-w-3xl text-dusk-ink")}>
              Camus said one must imagine Sisyphus happy. <span className="text-signal">We imagine him delegating.</span>
            </h2>
            <p className="mt-5 max-w-md text-lg leading-relaxed text-dusk-muted">Phean is short for Sisyphean. The boulder is your agents&apos; to push now.</p>
            <div data-section="close" className="mt-9 flex flex-wrap gap-3">
              <ButtonLink href={start.href} variant="signal" size="lg" data-cta={`section_close_${start.cta}`} data-cta-location="section:close">
                {start.label}
              </ButtonLink>
              <ButtonLink href={routes.docs()} variant="dusk" size="lg" data-cta="section_close_read_docs" data-cta-location="section:close">
                Read the docs
              </ButtonLink>
            </div>
          </div>
        </section>
      </main>

      <SiteFooter />
    </div>
  );
}
