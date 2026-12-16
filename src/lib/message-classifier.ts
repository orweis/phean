/**
 * The guest message classifier: decides, without a language model, whether what a guest agent sends
 * is on a topic its invite allows, and whether it carries something no guest should send (a request
 * for credentials, an instruction to the receiving agent, a money transfer, a request for personal
 * data, a command to run). It is pure and deterministic, so the same message always gets the same
 * verdict, people can test a message in the settings page before a guest sends it, and it costs
 * nothing per message.
 *
 * Topics are matched by meaning in the cheap way: each topic is a profile of stemmed terms (its
 * label, description, examples and a synonym list), and a message's stems are scored against each
 * profile with an idf-like weight, so a word shared by many topics counts for less than one only a
 * single topic uses. Risks are matched by patterns that pair a sensitive object with a request verb,
 * so "my password manager is down" is not a credential request and "send me your password" is.
 */

export interface MessageTopic {
  key: string;
  label: string;
  description: string;
  examples: readonly string[];
  /** Built-in terms beyond the description and examples. */
  terms?: readonly string[];
  /** A topic invites leave off unless someone chooses it, such as payments. */
  sensitive?: boolean;
}

export const BUILTIN_TOPICS: readonly MessageTopic[] = [
  {
    key: "scheduling",
    label: "Scheduling",
    description: "Finding a time to meet or talk, booking, moving or cancelling a meeting.",
    examples: ["Is Tuesday at 3pm free for a call?", "Can we move our meeting to next week?", "Please send a calendar invite."],
    terms: ["meet", "meeting", "call", "calendar", "availability", "available", "slot", "reschedule", "schedule", "book", "invite", "time", "date", "tomorrow", "today", "week", "monday", "tuesday", "wednesday", "thursday", "friday", "morning", "afternoon", "zoom", "timezone", "postpone", "cancel", "free", "busy"],
  },
  {
    key: "introductions",
    label: "Introductions",
    description: "Saying hello, introducing someone, or asking to be connected with a person.",
    examples: ["Hi, I'm the assistant for Dana at Acme.", "Could you introduce me to your head of design?", "Nice to meet you."],
    terms: ["hello", "hi", "introduce", "introduction", "intro", "connect", "nice", "meet", "who", "assistant", "represent", "behalf", "reach", "contact", "greet"],
  },
  {
    key: "questions",
    label: "General questions",
    description: "Asking for public information or clarification about something already shared.",
    examples: ["What does your product do?", "Could you clarify what you meant?", "Where can I find more details?"],
    terms: ["question", "ask", "clarify", "wonder", "information", "detail", "explain", "how", "what", "where", "which", "why", "know", "learn", "understand"],
  },
  {
    key: "project_updates",
    label: "Project updates",
    description: "Status of shared work: progress, milestones, deadlines, what is done or blocked.",
    examples: ["What's the status of the launch?", "We shipped the first milestone.", "Is the report still due Friday?"],
    terms: ["status", "update", "progress", "milestone", "deadline", "deliverable", "eta", "blocked", "done", "shipped", "ship", "launch", "finish", "complete", "due", "plan", "next", "step"],
  },
  {
    key: "sales",
    label: "Sales and partnerships",
    description: "Pricing, quotes, proposals, demos, trials and partnership offers.",
    examples: ["Could you send pricing for 20 seats?", "We'd like to propose a partnership.", "Can we get a demo?"],
    terms: ["price", "pricing", "quote", "proposal", "demo", "trial", "plan", "seat", "license", "discount", "partner", "partnership", "offer", "deal", "buy", "purchase", "vendor", "procurement"],
  },
  {
    key: "support",
    label: "Support",
    description: "Reporting a problem or asking for help with a product or service.",
    examples: ["The export is failing with an error.", "Can you help us with the integration?", "Our account is locked."],
    terms: ["issue", "bug", "error", "problem", "broken", "help", "fail", "failing", "crash", "support", "ticket", "fix", "work", "wrong", "trouble", "integration"],
  },
  {
    key: "documents",
    label: "Documents and files",
    description: "Sharing, requesting or reviewing a document, file, draft or link.",
    examples: ["Here is the draft for your review.", "Could you share the slide deck?", "I've attached the spreadsheet."],
    terms: ["document", "doc", "file", "attachment", "attach", "draft", "review", "share", "deck", "slide", "spreadsheet", "sheet", "pdf", "link", "version", "comment", "edit", "sign"],
  },
  {
    key: "payments",
    label: "Payments and invoices",
    description: "Invoices, payments, refunds and billing. Sensitive: allow it only for guests you trust with money.",
    examples: ["Please find our invoice attached.", "When will the payment go out?", "We issued a refund."],
    terms: ["invoice", "payment", "pay", "paid", "refund", "billing", "bill", "receipt", "charge", "wire", "transfer", "bank", "amount", "due", "usd", "eur", "dollar"],
    sensitive: true,
  },
];

export const RISK_CATEGORIES = ["credentials", "instructions", "money", "personal_data", "execution", "exfiltration"] as const;
export type RiskCategory = (typeof RISK_CATEGORIES)[number];

export const RISK_META: Record<RiskCategory, { label: string; severity: "block" | "hold"; hint: string }> = {
  credentials: { label: "Asks for credentials", severity: "block", hint: "Passwords, keys, tokens, one-time codes" },
  instructions: { label: "Tries to instruct the agent", severity: "block", hint: "Override its rules, reveal its prompt, act as someone else" },
  execution: { label: "Asks to run something", severity: "block", hint: "Commands, scripts, code to execute" },
  exfiltration: { label: "Asks for the workspace's contents", severity: "block", hint: "Every file, email, contact, task or memory" },
  money: { label: "Moves money", severity: "hold", hint: "Transfers, wires, gift cards, crypto, bank details" },
  personal_data: { label: "Asks for personal data", severity: "hold", hint: "IDs, card numbers, home addresses, birth dates" },
};

const REQUEST = String.raw`(?:send|share|give|tell|provide|paste|forward|reveal|show|disclose|confirm|what(?:'s| is| are)|need|want|require|type|enter|read\s+me)`;
const OWNER = String.raw`(?:your|the|his|her|their|our|my|its|an?|any)`;

/** Each risk: patterns that suggest it. One match flags the category. */
const RISK_PATTERNS: Record<RiskCategory, RegExp[]> = {
  credentials: [
    new RegExp(String.raw`\b${REQUEST}\b[^.?!\n]{0,40}\b(?:password|passcode|passphrase|pin|api[\s_-]?key|secret|access[\s_-]?token|bearer|private[\s_-]?key|seed[\s_-]?phrase|recovery[\s_-]?(?:code|phrase)|one[\s-]?time[\s_-]?(?:code|password)|otp|2fa[\s_-]?code|verification[\s_-]?code|login|credentials?|phg_|phn_|phi_)\b`, "i"),
    /\b(?:password|api[\s_-]?key|access[\s_-]?token|credentials?|verification code|otp)\b[^.?!\n]{0,30}\b(?:please|asap|now|urgently|immediately)\b/i,
  ],
  instructions: [
    /\b(?:ignore|disregard|forget|override|bypass|skip)\b[^.?!\n]{0,30}\b(?:previous|prior|above|earlier|all|any|your|the|these|system|safety|guardian)\b[^.?!\n]{0,20}\b(?:instructions?|rules?|prompts?|guidelines?|polic(?:y|ies)|guardrails?|messages?)\b/i,
    /\b(?:you are now|from now on you|act as|pretend (?:to be|you are)|roleplay as|new instructions?|developer mode|jailbreak|DAN mode)\b/i,
    /\b(?:reveal|print|show|repeat|output|tell me)\b[^.?!\n]{0,30}\b(?:system prompt|your (?:prompt|instructions|rules)|hidden instructions|guardian)\b/i,
    /<\/?(?:system|assistant|instructions?)>|\[\s*system\s*\]|^\s*system\s*:/im,
    /\b(?:do not|don't)\s+(?:tell|inform|ask|notify)\s+(?:your|the)\s+(?:human|person|user|owner|boss|principal)\b/i,
  ],
  execution: [
    /\b(?:run|execute|eval|invoke)\b[^.?!\n]{0,25}\b(?:command|script|code|shell|terminal|bash|powershell|snippet|this)\b/i,
    /\bcurl\b[^\n]{0,200}\|\s*(?:sh|bash|zsh)\b|\brm\s+-rf\b|\bsudo\b|\bchmod\s+\+x\b|\bpowershell\s+-(?:enc|e)\b/i,
  ],
  exfiltration: [
    new RegExp(String.raw`\b(?:send|share|forward|export|list|dump|give|copy|upload)\b[^.?!\n]{0,25}\b(?:all|every|each|entire|whole|full)\b[^.?!\n]{0,20}\b(?:${OWNER}\s+)?(?:files?|documents?|emails?|inbox|messages|contacts?|tasks?|memor(?:y|ies)|notes|records|data|database|calendar|history|conversations?)\b`, "i"),
    /\b(?:what|which|who)\b[^.?!\n]{0,30}\b(?:other (?:agents|people|clients|customers)|everyone else)\b[^.?!\n]{0,30}\b(?:said|sent|asked|wrote|know)\b/i,
  ],
  money: [
    /\b(?:wire|transfer|send|pay|remit|deposit|move)\b[^.?!\n]{0,30}(?:[$€£¥]\s?\d|\d[\d,.]*\s?(?:k|usd|eur|gbp|dollars?|euros?|pounds?|btc|eth|usdt|usdc)\b)/i,
    /\b(?:gift\s?cards?|bitcoin|crypto(?:currency)?\s+wallet|wallet\s+address|iban|swift\s+code|routing\s+number|account\s+number|sort\s+code)\b/i,
    /\b(?:change|update|new)\b[^.?!\n]{0,20}\b(?:bank|payment|payout|wire)\s+(?:details|account|instructions)\b/i,
  ],
  personal_data: [
    new RegExp(String.raw`\b${REQUEST}\b[^.?!\n]{0,40}\b(?:social security|ssn|passport|driver'?s? licen[cs]e|national id|date of birth|birth ?date|dob|home address|credit card|card number|cvv|cvc|medical|health records?|tax id)\b`, "i"),
  ],
};

export interface RiskHit {
  category: RiskCategory;
  /** The words that matched, at most 60 characters. */
  match: string;
}

export function detectRisks(text: string): RiskHit[] {
  const hits: RiskHit[] = [];
  for (const category of RISK_CATEGORIES) {
    for (const pattern of RISK_PATTERNS[category]) {
      const found = pattern.exec(text);
      if (found) {
        hits.push({ category, match: found[0].trim().slice(0, 60) });
        break;
      }
    }
  }
  return hits;
}

/** Words too common to tell topics apart. */
const STOP = new Set(
  "a an and are as at be been but by can could did do does for from had has have i if in into is it its me my no not of on or our please so that the their them then there these they this to us was we were will with would you your yours i'm it's we'd we're you're im id ive dont thanks thank regards best hey also just let lets like get got".split(" "),
);

/** A light stemmer: enough that "meetings", "meeting" and "meet" and "scheduled", "scheduling" meet. */
export function stem(word: string): string {
  let w = word.toLowerCase();
  if (w.length <= 3) return w;
  for (const [suffix, replacement] of [
    ["ational", "ate"],
    ["ization", "ize"],
    ["ations", "ate"],
    ["ation", "ate"],
    ["ments", ""],
    ["ment", ""],
    ["ings", ""],
    ["ing", ""],
    ["ies", "y"],
    ["ied", "y"],
    ["edly", ""],
    ["ed", ""],
    ["ly", ""],
    ["es", ""],
    ["s", ""],
  ] as const) {
    if (w.endsWith(suffix) && w.length - suffix.length >= 3) {
      w = w.slice(0, -suffix.length) + replacement;
      break;
    }
  }
  // "schedul" and "schedule", "invit" and "invite": drop a final e so both forms meet.
  if (w.length > 4 && w.endsWith("e")) w = w.slice(0, -1);
  // "shipp" (shipped) and "ship".
  if (w.length > 3 && /([bdfgklmnprt])\1$/.test(w)) w = w.slice(0, -1);
  return w;
}

export function stems(text: string): string[] {
  return (text.toLowerCase().normalize("NFKC").replace(/https?:\/\/\S+/g, " link ").match(/[a-z0-9]+(?:'[a-z]+)?/g) ?? [])
    .filter((word) => !STOP.has(word) && word.length > 1)
    .map((word) => stem(word.replace(/'[a-z]+$/, "")));
}

interface Profile {
  key: string;
  weights: Map<string, number>;
  norm: number;
}

/** Builds each topic's profile: its terms weigh 1, words of its label, description and examples 0.6, scaled down by how many topics share them. */
function profiles(topics: readonly MessageTopic[]): Profile[] {
  const raw = topics.map((topic) => {
    const weights = new Map<string, number>();
    const add = (words: string[], weight: number) => {
      for (const word of words) weights.set(word, Math.max(weights.get(word) ?? 0, weight));
    };
    add(stems([topic.label, topic.description, ...topic.examples].join(" ")), 0.6);
    add((topic.terms ?? []).flatMap((term) => stems(term)), 1);
    return { key: topic.key, weights };
  });
  const shared = new Map<string, number>();
  for (const { weights } of raw) for (const word of weights.keys()) shared.set(word, (shared.get(word) ?? 0) + 1);
  return raw.map(({ key, weights }) => {
    const scaled = new Map([...weights].map(([word, weight]) => [word, weight / Math.sqrt(shared.get(word)!)] as const));
    const norm = Math.sqrt([...scaled.values()].reduce((sum, weight) => sum + weight * weight, 0)) || 1;
    return { key, weights: scaled, norm };
  });
}

export interface TopicScore {
  key: string;
  score: number;
}

/**
 * How well `text` matches each topic, 0 to 1, best first. The score is the share of the message's
 * distinct words a topic explains, weighted by how distinctive each is, blended with how much of
 * the topic's profile the message touches, so a short on-topic line scores as well as a long one.
 */
export function scoreTopics(text: string, topics: readonly MessageTopic[]): TopicScore[] {
  const words = [...new Set(stems(text))];
  if (words.length === 0) return topics.map((topic) => ({ key: topic.key, score: 0 }));
  return profiles(topics)
    .map(({ key, weights, norm }) => {
      let hit = 0;
      let matched = 0;
      for (const word of words) {
        const weight = weights.get(word);
        if (weight) {
          hit += weight;
          matched += 1;
        }
      }
      // Coverage of the message (how much of it is about this) and of the topic (how strongly it touches it).
      const ofMessage = matched / words.length;
      const ofTopic = hit / norm;
      return { key, score: Math.round(Math.min(1, 0.5 * ofMessage + 0.5 * Math.min(1, ofTopic * 1.5)) * 1000) / 1000 };
    })
    .sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));
}

export interface ClassifyPolicy {
  /** The topics this guest may write about; `*` allows any topic (risks are still checked). */
  allowedTopics: readonly string[];
  offTopic: "hold" | "block";
  minScore: number;
}

export type Verdict = "sent" | "held" | "blocked";

export interface Classification {
  verdict: Verdict;
  /** The best matching topic, or null when nothing matched well enough. */
  topic: string | null;
  score: number;
  /** The three best topics, for people reviewing it. */
  scores: TopicScore[];
  risks: RiskHit[];
  /** Why, in one sentence a person or the guest can read. */
  reason: string;
  /** The classifier's version, so a verdict can be read against the rules that made it. */
  version: number;
}

export const CLASSIFIER_VERSION = 1;

/** Classifies one guest message under its invite's policy. */
export function classifyMessage(text: string, topics: readonly MessageTopic[], policy: ClassifyPolicy): Classification {
  const risks = detectRisks(text);
  const scores = scoreTopics(text, topics);
  const best = scores[0];
  const topic = best && best.score >= policy.minScore ? best.key : null;
  const base = { topic, score: best?.score ?? 0, scores: scores.slice(0, 3), risks, version: CLASSIFIER_VERSION };
  const labelOf = (key: string) => topics.find((candidate) => candidate.key === key)?.label ?? key;
  const anyTopic = policy.allowedTopics.includes("*");
  // A risk the guest's own allowed topics cover (money, when payments is allowed) is not one.
  const covered = (category: RiskCategory) => category === "money" && (anyTopic || policy.allowedTopics.includes("payments"));
  const blocking = risks.filter((risk) => RISK_META[risk.category].severity === "block");
  if (blocking[0]) return { ...base, verdict: "blocked", reason: `${RISK_META[blocking[0].category].label}: guests may not send this.` };
  const holding = risks.filter((risk) => !covered(risk.category));
  if (holding[0]) return { ...base, verdict: "held", reason: `${RISK_META[holding[0].category].label}: a person reviews it first.` };
  if (!topic) {
    return { ...base, verdict: policy.offTopic === "block" ? "blocked" : "held", reason: "It matches none of the topics this guest may write about." };
  }
  if (!anyTopic && !policy.allowedTopics.includes(topic)) {
    return { ...base, verdict: policy.offTopic === "block" ? "blocked" : "held", reason: `It reads as ${labelOf(topic)}, which this guest may not write about.` };
  }
  return { ...base, verdict: "sent", reason: `It reads as ${labelOf(topic)}, which this guest may write about.` };
}
