import { MessageSquareText } from "lucide-react";

import { InfoTip } from "../ui/info-tip";

/** The scheduling agent's comment on a time: an icon beside it, with the words in a tooltip that also opens with a tap. */
export function TimeComment({ children, id }: { children: string; id?: string }) {
  return (
    <InfoTip id={id} label="Comment on this time" icon={<MessageSquareText aria-hidden />} className="font-normal">
      {children}
    </InfoTip>
  );
}
