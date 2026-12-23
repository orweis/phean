"use client";

import { Send } from "lucide-react";
import { useRef, useState, type ReactNode } from "react";

import { LIMITS } from "@/lib/domain";
import { starterChips, type QuickItem } from "@/lib/quick-decisions";

import { Button, buttonClasses, type ButtonSize, type ButtonVariant } from "../ui/button";
import { Field, Textarea } from "../ui/field";
import { Popover, PopoverCancel, usePopover } from "../ui/popover";

/**
 * What is being written, by request, until its answer has gone through: the card leaves the screen as
 * it is sent, and comes back with the words still in its field if the sending fails.
 */
const composed = new Map<string, string>();
export const forgetComposed = (requestId?: string) => (requestId ? void composed.delete(requestId) : composed.clear());

interface ComposerProps {
  item: QuickItem;
  /** Sends the written answer, pinned to the request (`requestId`) like the Decisions page's form. */
  onSend: (answer: string) => void;
  label: ReactNode;
  variant?: ButtonVariant;
  size?: ButtonSize;
  triggerClassName?: string;
  icon?: ReactNode;
  /**
   * The trigger spans its container (the card's own Write another answer), so the sheet takes the
   * container's width rather than a fixed one, which would overflow a narrow card (the 25rem card
   * column on a wide screen) and scroll it sideways.
   */
  fill?: boolean;
}

/**
 * A written answer, in a sheet over the card (a bottom sheet on a phone): the question stays in
 * view, starter phrases fill the field for a quick edit, and Send answer waits for some words.
 */
export function Composer({ item, onSend, label, variant = "ghost", size, triggerClassName, icon, fill = false }: ComposerProps) {
  return (
    <Popover
      label={label}
      icon={icon}
      variant={variant}
      size={size}
      align="left"
      title={`Answer ${item.request.agentName}`}
      triggerClassName={triggerClassName}
      // On a phone the sheet covers the status region while it is open, so a notice never hides Send answer.
      className={fill ? "max-sm:z-[60] sm:w-full" : "max-sm:z-[60] sm:w-[26rem]"}
    >
      <ComposerForm item={item} onSend={onSend} />
    </Popover>
  );
}

/**
 * A written answer on the card itself, for a question with no options: the field is right there,
 * one tap to start typing, with the same starter phrases and Send answer as the sheet.
 */
export function InlineComposer({ item, onSend }: { item: QuickItem; onSend: (answer: string) => void }) {
  return <ComposerForm item={item} onSend={onSend} inline />;
}

function ComposerForm({ item, onSend, inline = false }: { item: QuickItem; onSend: (answer: string) => void; inline?: boolean }) {
  const popover = usePopover();
  const [text, setText] = useState(() => composed.get(item.request.id) ?? "");
  const write = (value: string) => {
    composed.set(item.request.id, value);
    setText(value);
  };
  const field = useRef<HTMLTextAreaElement>(null);
  const id = `quick-answer-${item.request.id}`;
  const decision = item.request.kind === "decision";
  const starters = starterChips(item.request);

  return (
    <form
      data-composer
      className="space-y-3"
      onSubmit={(event) => {
        event.preventDefault();
        const answer = text.trim();
        if (!answer) return;
        popover?.close();
        onSend(answer);
      }}
    >
      {!inline && <p className="line-clamp-3 border-l-2 border-wait pl-2.5 text-xs wrap-anywhere text-ink-2">{item.request.question}</p>}
      <ul aria-label="Start from" className="flex flex-wrap gap-1.5">
        {starters.map((starter) => (
          <li key={starter} className="max-w-full min-w-0">
            <button
              type="button"
              className={buttonClasses("secondary", "sm", "max-w-full")}
              onClick={() => {
                write(starter);
                const box = field.current;
                if (!box) return;
                box.focus();
                // The cursor goes to the end, ready for the condition.
                requestAnimationFrame(() => box.setSelectionRange(starter.length, starter.length));
              }}
            >
              <span className="truncate">{starter.trim()}</span>
            </button>
          </li>
        ))}
      </ul>
      <Field label={decision ? "Your decision" : "Your answer"} htmlFor={id} hint={`${item.request.agentName} gets this right away.`}>
        <Textarea ref={field} id={id} name="answer" value={text} maxLength={LIMITS.note} onChange={(event) => write(event.target.value)} />
      </Field>
      <div className="flex items-center gap-2">
        <Button type="submit" size={inline ? "touch" : "sm"} variant="primary" disabled={!text.trim()}>
          <Send aria-hidden />
          Send answer
        </Button>
        {!inline && <PopoverCancel />}
      </div>
    </form>
  );
}
