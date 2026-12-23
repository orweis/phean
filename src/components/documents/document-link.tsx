import type { ComponentProps } from "react";

import { ButtonLink, buttonClasses } from "../ui/button";

type DocumentLinkProps = Pick<ComponentProps<typeof ButtonLink>, "variant" | "size" | "children"> & {
  href: string;
  /** Whether the document is open in a peek, which the link then stays in. */
  inPeek: boolean;
  onClick?: () => void;
};

/**
 * A link between a document and its editor. In a peek the two take turns in one history entry, so
 * Close and Back leave the peek from either. On the document's own page it loads the page: followed in
 * place, it would open as a peek over the same document, which the next refresh swaps for the page
 * while the person is typing.
 */
export function DocumentLink({ inPeek, href, variant, size, onClick, children }: DocumentLinkProps) {
  if (inPeek)
    return (
      <ButtonLink href={href} replace scroll={false} prefetch={false} variant={variant} size={size} onClick={onClick}>
        {children}
      </ButtonLink>
    );
  return (
    <a href={href} className={buttonClasses(variant, size)} onClick={onClick}>
      {children}
    </a>
  );
}
