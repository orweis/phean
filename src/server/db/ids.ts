import { newId as newFrameworkId } from "@byo/core/db";

export type IdPrefix = "g" | "t" | "m" | "ag" | "q" | "wh" | "d" | "rs" | "pd" | "p" | "r" | "st" | "tr" | "ca" | "cv" | "ms" | "cl" | "am" | "gu" | "gi" | "sq" | "qe" | "qi" | "ur" | "qp" | "qr" | "ql" | "qm" | "op" | "or" | "rd" | "rp";

/** The framework's ids, held to the prefixes Phean's links and tools know. */
export const newId = (prefix: IdPrefix): string => newFrameworkId(prefix);
