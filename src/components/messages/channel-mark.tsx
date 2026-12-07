import { Hash, Mail, MessageCircle, MessagesSquare, Smartphone } from "lucide-react";

import { channelInfo } from "@/lib/comms";
import { cx } from "@/lib/cx";

const ICONS = { email: Mail, sms: Smartphone, whatsapp: MessageCircle, slack: Hash } as const;

/** A channel's mark: a known channel's own icon, a generic one for any other, with its name for screen readers. */
export function ChannelMark({ channel, className }: { channel: string; className?: string }) {
  const Icon = ICONS[channel as keyof typeof ICONS] ?? MessagesSquare;
  return (
    <span className={cx("inline-flex shrink-0 text-muted", className)} title={channelInfo(channel).label}>
      <Icon className="size-4" aria-hidden />
      <span className="sr-only">{channelInfo(channel).label}</span>
    </span>
  );
}
