import type { ReactNode } from "react";

import { cx } from "@/lib/cx";

import { InfoTip } from "./ui/info-tip";

interface PageHeaderProps {
  title: ReactNode;
  description?: ReactNode;
  /** A sentence that stays in view under the title, for a page whose first line is news rather than an explanation. */
  lead?: ReactNode;
  actions?: ReactNode;
  /** Keep the actions on the title's line on phones too, for a compact icon button such as Add manually. */
  inlineActions?: boolean;
}

export function PageHeader({ title, description, lead, actions, inlineActions = false }: PageHeaderProps) {
  const row = (
    <div className={cx(!lead && "mb-6", "flex flex-wrap items-center justify-between gap-x-6 gap-y-3", inlineActions && "max-sm:flex-nowrap max-sm:items-start")}>
      <div className="min-w-0 flex-1 basis-80">
        {/* The description folds behind a (?) beside the title, so the page starts higher. */}
        <div className="flex items-center gap-1.5">
          <h1 className="text-2xl font-bold tracking-display text-ink sm:text-3xl">{title}</h1>
          {description && <InfoTip about={typeof title === "string" ? title : "this page"}>{description}</InfoTip>}
        </div>
      </div>
      {actions && <div className={cx("flex flex-wrap items-center gap-2", inlineActions && "max-sm:flex-nowrap")}>{actions}</div>}
    </div>
  );
  if (!lead) return row;
  return (
    <div className="mb-6">
      {row}
      <p className="mt-1 max-w-2xl text-sm text-pretty text-ink-2">{lead}</p>
    </div>
  );
}
