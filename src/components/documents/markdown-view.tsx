"use client";

import { createContext, useContext, type ComponentProps, type ReactNode } from "react";
import Markdown, { defaultUrlTransform, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";

import { AgentMark, markForDocsPage } from "@/components/marketing/agent-logo";
import { CopyButton } from "@/components/ui/copy-button";
import { webUrl } from "@/lib/agent-sessions";
import { headingId, textOf } from "@/lib/docs";

import { MermaidDiagram } from "./mermaid-diagram";

/** Whether links to an agent's docs page take its mark: on the docs site, inside a table cell (the Agents table). */
const AgentMarks = createContext({ enabled: false, inCell: false });

function Cell({ children, ...props }: ComponentProps<"td"> & ExtraProps) {
  const marks = useContext(AgentMarks);
  const attributes: ComponentProps<"td"> & ExtraProps = { ...props };
  delete attributes.node;
  return (
    <td {...attributes}>
      <AgentMarks.Provider value={{ ...marks, inCell: true }}>{children}</AgentMarks.Provider>
    </td>
  );
}

function MarkdownLink({ href, children }: { href?: string; children?: ReactNode }) {
  const { enabled, inCell } = useContext(AgentMarks);
  const web = href ? webUrl(href) : null;
  if (web) {
    return (
      <a href={web} target="_blank" rel="noopener noreferrer">
        {children}
        <span className="sr-only"> (opens in a new tab)</span>
      </a>
    );
  }
  const agent = enabled && inCell && href ? markForDocsPage(href) : undefined;
  return agent ? (
    <a href={href} className="inline-flex items-center gap-1.5 whitespace-nowrap">
      <AgentMark mark={agent.mark} name={agent.name} className="size-4 text-ink" />
      {children}
    </a>
  ) : (
    <a href={href}>{children}</a>
  );
}

/**
 * Markdown as Phean shows it: GitHub-flavoured (tables, task lists, strikethrough), with ```mermaid
 * blocks drawn as diagrams. Raw HTML is not rendered and unsafe link schemes are dropped, since
 * agents write these documents; web links open in a new tab.
 */
export function MarkdownView({
  source,
  headings = "shifted",
  agentMarks = false,
  diagrams = true,
  anchors,
}: {
  source: string;
  headings?: "shifted" | "anchored";
  agentMarks?: boolean;
  /** false shows ```mermaid blocks as code, so a page full of agent text never loads the diagram library. */
  diagrams?: boolean;
  /**
   * Ids for the top-level headings (`#` and `##`) of shifted Markdown, in order, from
   * `contextOutline`, so an outline can link to each section.
   */
  anchors?: readonly string[];
}) {
  const anchored = headings === "anchored";
  // react-markdown renders headings in document order, so the nth top-level heading takes the nth anchor.
  let top = 0;
  const anchor = () => anchors?.[top++];
  return (
    <AgentMarks.Provider value={{ enabled: agentMarks, inCell: false }}>
      <div className="doc-prose" data-markdown>
        <Markdown
          remarkPlugins={[remarkGfm]}
          urlTransform={defaultUrlTransform}
          components={{
            // The page has its own h1 (the document's title), so an agent's document sits one level below it.
            // The docs site writes from `##` down, so its headings keep their level and take anchors for the outline.
            h1: ({ children }) => (
              <h2 id={anchored ? undefined : anchor()} data-level="1">
                {children}
              </h2>
            ),
            h2: ({ children }) =>
              anchored ? (
                <h2 id={headingId(textOf(children))} data-level="2">
                  {children}
                </h2>
              ) : (
                <h3 id={anchor()} data-level="2">
                  {children}
                </h3>
              ),
            h3: ({ children }) =>
              anchored ? (
                <h3 id={headingId(textOf(children))} data-level="3">
                  {children}
                </h3>
              ) : (
                <h4 data-level="3">{children}</h4>
              ),
            h4: ({ children }) => (anchored ? <h4 data-level="4">{children}</h4> : <h5 data-level="4">{children}</h5>),
            code({ className, children, ...props }) {
              const language = /language-(\w+)/.exec(className ?? "")?.[1];
              if (language === "mermaid" && diagrams) return <MermaidDiagram source={String(children).replace(/\n$/, "")} />;
              return (
                <code className={className} {...props}>
                  {children}
                </code>
              );
            },
            // A drawn diagram is not code, so it must not sit inside the <pre> the parser wraps it in.
            pre({ children, node }) {
              const first = node?.children[0];
              const isDiagram = diagrams && first?.type === "element" && first.tagName === "code" && String(first.properties?.className ?? "").includes("language-mermaid");
              // A long line scrolls the block sideways, so a keyboard must be able to reach it too.
              if (isDiagram) return <>{children}</>;
              if (!anchored) return <pre tabIndex={0}>{children}</pre>;
              // The docs' code is there to be taken: each block carries its copy button.
              return (
                <div className="code-block">
                  <pre tabIndex={0}>{children}</pre>
                  <span className="mt-1.5 shrink-0 sm:mt-2.5">
                    <CopyButton compact value={textOf(children).replace(/\n$/, "")} subject="this code" variant="dusk" />
                  </span>
                </div>
              );
            },
            // A table wider than the column scrolls sideways inside itself, so a keyboard must be able to reach it too.
            table: ({ children }) => <table tabIndex={0}>{children}</table>,
            a: MarkdownLink,
            td: Cell,
          }}
        >
          {source}
        </Markdown>
      </div>
    </AgentMarks.Provider>
  );
}
