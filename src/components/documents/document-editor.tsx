"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, useSyncExternalStore } from "react";

import { updateDocumentAction } from "@/app/w/[slug]/actions";
import { IDLE } from "@/lib/action-state";
import { type DocumentFormat } from "@/lib/documents";
import { LIMITS } from "@/lib/domain";
import { routes } from "@/lib/routes";
import { runAction } from "@/lib/run-action";

import { ActionForm, type FormAction } from "../ui/action-form";
import { Button } from "../ui/button";
import { Field, Input, Textarea } from "../ui/field";
import { segment, SEGMENTED } from "../ui/segmented";
import { SubmitButton } from "../ui/submit-button";
import { DocumentLink } from "./document-link";
import { MarkdownView } from "./markdown-view";
import { MermaidDiagram } from "./mermaid-diagram";
import { useDraft } from "./use-draft";

const never = () => () => {};
const bringIntoView = (element: HTMLElement | null) => element?.scrollIntoView({ block: "nearest" });

interface DocumentEditorProps {
  slug: string;
  document: { id: string; title: string; summary: string; format: DocumentFormat; version: number };
  content: string;
  /** Whether the editor is open in a peek. */
  inPeek: boolean;
}

/**
 * Edits a text document: its title, summary and text, with a live preview for Markdown and
 * diagrams (side by side on wide screens, a Write and Preview switch on phones). Saving sends the
 * version it started from, so an agent's newer edit is never overwritten unseen: when one arrives
 * meanwhile, the person picks whose text goes on. Leaving without saving keeps the text for this tab
 * (`useDraft`).
 */
export function DocumentEditor({ slug, document, content, inPeek }: DocumentEditorProps) {
  const { draft, change, restored, overtaken, keepMine, discard, forget } = useDraft(document.id, { version: document.version, title: document.title, summary: document.summary, text: content });
  const { text } = draft;
  const router = useRouter();
  const textField = useRef<HTMLTextAreaElement>(null);
  // Words typed before the page has its scripts would be lost when they arrive, so the fields wait.
  const ready = useSyncExternalStore(never, () => true, () => false);
  const [tab, setTab] = useState<"write" | "preview">("write");
  const previews = document.format === "markdown" || document.format === "mermaid";
  const preview = document.format === "mermaid" ? <MermaidDiagram source={text} /> : <MarkdownView source={text} />;

  const save: FormAction = async (state, form) => {
    try {
      const result = await runAction(updateDocumentAction, state, form);
      if (result.code !== "conflict") return result;
      // Someone saved first: reading the document again brings the choice up, which says it all.
      router.refresh();
      return IDLE;
    } catch (moved) {
      // Saved: Next leaves for the document's page by throwing.
      forget();
      throw moved;
    }
  };

  return (
    <ActionForm action={save} workspace={slug} className="space-y-4">
      <input type="hidden" name="documentId" value={document.id} />
      <input type="hidden" name="expectedVersion" value={draft.version} />
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Title" htmlFor="document-title">
          <Input id="document-title" name="title" required readOnly={!ready} maxLength={LIMITS.documentTitle} value={draft.title} onChange={(event) => change({ title: event.target.value })} />
        </Field>
        <Field label="Summary" htmlFor="document-summary" hint="What is in it and why, in a sentence.">
          <Input id="document-summary" name="summary" readOnly={!ready} maxLength={LIMITS.documentSummary} value={draft.summary} onChange={(event) => change({ summary: event.target.value })} />
        </Field>
      </div>
      {overtaken && (
        <div ref={bringIntoView} role="alert" className="scroll-my-20 space-y-2 rounded-md border border-wait/40 bg-wait-tint px-3 py-2.5 text-sm text-wait-ink">
          <p>
            <span className="font-semibold">Version {document.version} was saved while you were editing.</span> Your changes are still here, and saving them would replace it.{" "}
            <a href={routes.document(slug, document.id)} target="_blank" className="font-semibold underline underline-offset-2">
              Read version {document.version}
            </a>
          </p>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" variant="secondary" onClick={() => {
                keepMine();
                textField.current?.focus();
              }}
            >
              Go on with mine
            </Button>
            <Button type="button" size="sm" variant="ghost" onClick={discard}>
              Use version {document.version}
            </Button>
          </div>
        </div>
      )}
      {restored && !overtaken && (
        <p role="status" className="flex flex-wrap items-center gap-x-2 text-sm text-ink-2">
          Your unsaved changes are back.
          <button type="button" className="font-semibold text-accent-ink link" onClick={discard}>
            Use the saved version
          </button>
        </p>
      )}
      {previews && (
        <div role="tablist" aria-label="Editor view" className={`${SEGMENTED} w-fit lg:hidden`}>
          {(["write", "preview"] as const).map((option) => (
            <button key={option} type="button" role="tab" aria-selected={tab === option} className={segment(tab === option)} onClick={() => setTab(option)}>
              {option === "write" ? "Write" : "Preview"}
            </button>
          ))}
        </div>
      )}
      <div className={previews ? "grid gap-4 lg:grid-cols-2" : undefined}>
        <div className={previews && tab === "preview" ? "max-lg:hidden" : undefined}>
          <label htmlFor="document-content" className="sr-only">
            Text
          </label>
          <Textarea
            id="document-content"
            name="content"
            ref={textField}
            readOnly={!ready}
            value={text}
            onChange={(event) => change({ text: event.target.value })}
            maxLength={LIMITS.documentText}
            spellCheck={document.format === "markdown" || document.format === "text"}
            className="min-h-[28rem] font-mono max-lg:min-h-[50dvh] text-xs leading-relaxed"
          />
        </div>
        {previews && (
          <section aria-label="Preview" className={`min-w-0 rounded-md border border-rule bg-panel p-4 ${tab === "write" ? "max-lg:hidden" : ""}`}>
            {preview}
          </section>
        )}
      </div>
      {/* On a phone Save stays in reach under a long text. */}
      <div className="flex flex-wrap items-center gap-2 max-lg:sticky max-lg:bottom-0 max-lg:z-10 max-lg:-mx-1 max-lg:border-t max-lg:border-rule max-lg:bg-paper max-lg:px-1 max-lg:py-2.5 in-[dialog]:max-lg:-bottom-8 in-[dialog]:max-lg:last:-mb-8 in-[dialog]:max-lg:pb-8">
        <SubmitButton variant="primary" disabled={overtaken}>
          Save
        </SubmitButton>
        <DocumentLink inPeek={inPeek} href={routes.document(slug, document.id)} variant="ghost" onClick={forget}>
          Cancel
        </DocumentLink>
        <span className="text-xs text-muted">Saving makes version {document.version + 1}.</span>
      </div>
    </ActionForm>
  );
}
