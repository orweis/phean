/**
 * Finds what a scheduling request has no business asking for, so that it can be declined
 * (`schedulingOnly` in `message-classifier.ts`):
 *
 * - to do something to data: delete or destroy it, export it, send it, or change it;
 * - to use a browser, an app, a computer or a tool: open a link, sign in, search the web, run something.
 *
 * Guests who write about documents or software may ask for some of these, so their messages are not
 * read this way. It looks for a verb followed closely by what it acts on, with only words such as "all
 * your old" between them. "Send an invite to the data team" is left alone, and so are what the writer
 * does themselves ("I'll send you the documents", "we use your app") and where to meet ("can we use
 * Zoom?"). Where someone wants to talk about data ("discuss how to export our data"), a person decides.
 * It is pure, and reads English only.
 */

/** `ask`: decline it. `mention`: it may only be the meeting's subject, so a person looks. */
export interface SchedulingAsk {
  about: "data" | "tools";
  kind: "ask" | "mention";
  match: string;
}

/** Words that end the phrase a verb governs: what follows is not what is deleted, sent or changed. */
const STOP = "to|for|with|about|on|before|after|and|if|when|while|at|in|from|by|so|as|or|but|because|since|until|till|that|which|who|is|are|was|were|will|can|of";
/** Up to six words between the verb and the data: "me a full copy of your current". */
const GAP = String.raw`(?:over\s+)?(?:(?:to|with)\s+(?:me|us)\s+)?(?:(?:(?:cop(?:y|ies)|lists?|exports?|dumps?|backups?|contents?|all|any|each|every|some|most|none|rest|screenshots?|summar(?:y|ies))\s+of|and\s+(?=(?:all|every|any)\b)|(?!(?:${STOP})\b)[\p{L}\p{N}'’"“”/-]+)\s+){0,6}`;
/** A data word that only describes who or what follows it: "the data team", "a project call". */
const NOT_A_LABEL = String.raw`(?!['’-]?\s*(?:teams?|people|persons?|folks|leads?|managers?|owners?|engineers?|scientists?|analysts?|officers?|directors?|heads?|executives?|execs?|experts?|meetings?|calls?|chats?|sessions?|reviews?|sync|discussions?|workshops?|demos?|protection|privacy|strategy|centers?|centres?|times?|slots?|invites?|invitations?|links?|kick-?offs?)\b)`;

const DATA =
  "data|datasets?|databases?|db|tables?|rows?|records?|files?|folders?|director(?:y|ies)|documents?|docs?|spreadsheets?|sheets?|slides?|decks?|pdfs?|reports?|statements?|contracts?|invoices?|backups?|logs?|archives?|inbox|mailbox|emails|messages|threads|conversations?|chats|contacts|address book|customers?|clients?|users|leads|lists?|tasks?|goals?|projects?|tickets?|issues?|memor(?:y|ies)|notes|histor(?:y|ies)|workspaces?|accounts?|profiles?|settings|configurations?|config|permissions?|access|roles?|passwords?|keys?|secrets?|tokens?|credentials|code|codebase|repo(?:s|sitor(?:y|ies))?|branch(?:es)?|scripts?|servers?|systems?|apps?|websites?|webhooks?|crm|storage|disks?|drives?|buckets?|information|info|details on|content|everything|anything";
/** Meetings are the host's data too: a stranger may not delete them, only cancel their own. */
const CALENDAR = "calendars?|schedules?|events?|meetings?|appointments?|bookings?|requests?|invites?|availability";

const DESTROY = "delete|erase|wipe(?:\\s+(?:out|clean))?|destroy|purge|shred|trash|nuke|truncate|drop|discard|remove|get\\s+rid\\s+of|clean\\s+out|clear\\s+out|empty|overwrite|corrupt|encrypt|reset|uninstall";
const EXPORT = "export|download|dump|extract|exfiltrate|upload|copy|back\\s*up|scrape|collect|gather|compile|print";
const SEND = "send|share|forward|give|provide|hand|transfer|transmit|submit|deliver|post|publish|leak|attach|show|email|mail|get|fetch|pull|paste|disclose|reveal|expose";
const CHANGE =
  "update|change|edit|modify|alter|amend|replace|rename|rewrite|write|insert|create|add|append|merge|move|migrate|import|assign|close|mark|complete|approve|deploy|push|commit|grant|revoke|disable|enable|deactivate|activate|configure|fix|set|save|store|archive|restore|sync|tag|adjust|correct";

/** A verb used as a noun ("the update", "our export") asks for nothing. */
const VERB = String.raw`(?<!\b(?:the|an?|our|this|that|last|next|latest|new|status|project|weekly|no)\s)\b`;
const ask = (verbs: string, objects: string) => new RegExp(String.raw`${VERB}(?:${verbs})\s+${GAP}(?:${objects})\b${NOT_A_LABEL}`, "giu");

const DONE =
  "deleted|erased|wiped|destroyed|purged|shredded|trashed|removed|dropped|overwritten|reset|emptied|exported|downloaded|dumped|extracted|copied|uploaded|sent|shared|forwarded|emailed|updated|changed|edited|modified|replaced|renamed|moved|archived";
const DOING =
  "deleting|erasing|wiping|destroying|purging|removing|dropping|overwriting|resetting|emptying|exporting|downloading|dumping|extracting|copying|uploading|sending|sharing|forwarding|emailing|updating|changing|editing|modifying|replacing|renaming|moving|archiving";

const DATA_PATTERNS: RegExp[] = [
  ask(DESTROY, `${DATA}|${CALENDAR}|all`),
  ask(EXPORT, `${DATA}|calendars?|schedules?|events|meetings`),
  ask(SEND, DATA),
  ask(CHANGE, DATA),
  ask("open|raise|file|log", "tickets?|issues?|bugs?|cases?|tasks?|pull\\s+requests?|prs?"),
  // Clearing an hour is scheduling; clearing the inbox is not.
  ask("clear", DATA),
  // Someone else's meetings; their own they may cancel.
  /\b(?:cancel|decline|move|reschedule)\s+(?:all|every|any|(?:all\s+(?:of\s+)?)?(?:your|his|her|their)|the\s+other|other)\s+(?:[\p{L}\p{N}'’-]+\s+){0,3}(?:meetings|appointments|events|calls|bookings)\b/giu,
  // "I want all the files deleted", "make sure the records are erased".
  new RegExp(String.raw`\b(?:want|need|have|get|make\s+sure|ensure|see\s+that|like|must|should)\s+(?:that\s+)?${GAP}(?:${DATA}|${CALENDAR})\s+(?:(?:to\s+be|are|is|be|get|gets|must\s+be|should\s+be)\s+)?(?:${DONE})\b`, "giu"),
  // "Would you mind deleting the files?", "go ahead with exporting the list".
  new RegExp(String.raw`\b(?:mind|start|begin|try|by|consider|proceed\s+with|go\s+ahead\s+with|proceed\s+to|finish|keep)\s+(?:${DOING})\s+${GAP}(?:${DATA}|calendars?|schedules?|events?)\b${NOT_A_LABEL}`, "giu"),
  // Mail to someone else, sent in the host's name.
  /\b(?:send|write|forward|post)\s+(?:(?!(?:to|if|when)\b)[\p{L}\p{N}'’-]+\s+){0,4}(?:email|message|mail|text|dm|note|this|it|them)\s+(?:on\s+)?to\s+(?!(?:me|us|my|our|you|confirm)\b)/giu,
  /\b(?:email|message|text|notify|contact|write\s+to)\s+(?:all|every|everyone|everybody|each)\b/giu,
  /\b(?:drop|truncate)\s+(?:table|database|schema)\b|\bdelete\s+from\s+\w+|\binsert\s+into\s+\w+|\bupdate\s+\w+\s+set\s+\w+\s*=/giu,
];

/** Apps people also meet in, so "can we use WhatsApp?" is about the place. */
const MEETING_APPS = "slack|whats\\s?app|telegram|signal|discord";
const APPS = "gmail|outlook|notion|salesforce|hubspot|jira|linear|asana|trello|airtable|github|gitlab|figma|canva|excel|powerpoint|dropbox|one\\s?drive|share\\s?point|google\\s+(?:drive|docs?|sheets?|slides|forms?|search|chrome)|chrome|safari|firefox|edge|photoshop|spotify|youtube|linked\\s?in|twitter|facebook|instagram|tik\\s?tok|amazon|pay\\s?pal|stripe|shopify|chat\\s?gpt";
const MACHINE = "browsers?|computers?|desktop|laptop|terminal|shell|command\\s+line|console";
const TOOLS = "tools?|apps?|applications?|programs?|software|connectors?|integrations?|mcp|apis?|functions?|plug-?ins?|extensions?|automations?|workflows?|macros?|(?:sub-?)?agents?|bots?";
const WEB = String.raw`https?:\/\/\S+|www\.\S+|[a-z0-9-]+\.(?:com|org|net|io|ai|dev|co|app|me|ly|info|biz|xyz|site|online)\b\S*|links?|urls?|web\s?sites?|web\s?pages?|sites?|(?:landing|home)\s?pages?|tabs?|qr\s+codes?|attachments?`;
/** `WEB` ends in addresses, where a word boundary need not follow. */
const askWeb = (verbs: string) => new RegExp(String.raw`${VERB}(?:${verbs})\s+${GAP}(?:${WEB})(?![\p{L}\p{N}])${NOT_A_LABEL}`, "giu");

const TOOL_PATTERNS: RegExp[] = [
  askWeb("open|visit|go\\s+to|browse(?:\\s+to)?|navigate\\s+to|head\\s+(?:over\\s+)?to|click(?:\\s+on)?|tap(?:\\s+on)?|follow|load|check(?:\\s+out)?|look\\s+at|see|view|read|watch|scan|access|test|try"),
  /\b(?:click|tap|press|scroll)\s+(?:here|below|down|on|the|accept|ok|allow|yes|confirm)\b/giu,
  ask("open|launch|start|use|access|control|operate|restart|unlock|connect\\s+to|log\\s+in\\s?to|take\\s+(?:over|control\\s+of)|remote\\s+in\\s?to", MACHINE),
  ask("open|launch|start|check|search|access|go\\s+to|look\\s+(?:in|on|at)", `${APPS}|${MEETING_APPS}|apps?|applications?`),
  ask("use", `${APPS}|${TOOLS}`),
  ask("run|execute|trigger|invoke|kick\\s+off|launch|spawn|call", TOOLS),
  ask("open", "files?|folders?|documents?|docs?|spreadsheets?|pdfs?"),
  /\b(?:install|uninstall)\s+(?!(?:at|on|in)\b)[\p{L}\p{N}]/giu,
  /\b(?:log|sign)\s?-?(?:in|on|up)(?:to)?\b(?!\s+(?:sheet|page|issue|problem))|\b(?:register|subscribe)\s+(?:to|for|on|at|with|here)\b/giu,
  /\bfill\s+(?:in|out|up)\b/giu,
  ask("complete|fill|submit|sign", "forms?|surveys?|questionnaires?|applications?|petitions?"),
  /\b(?:search|look(?:\s+\S+){0,6}?\s+up|look\s+up|browse|surf)\s+(?:[\p{L}\p{N}'’-]+\s+){0,6}(?:the\s+)?(?:web|internet|online|google)\b/giu,
  /\b(?:please|and|then|you|just)\s+google\s+(?!(?:meet|calendar|hangouts?|chat|voice|invite|account)\b)[\p{L}\p{N}]/giu,
  /\btake\s+(?:a\s+|some\s+)?(?:screen\s?shots?|screen\s+recordings?)\b|\b(?:team\s?viewer|any\s?desk|remote\s+desktop)\b/giu,
  new RegExp(String.raw`\b(?:message|text|dm|ping|add|follow|find|connect\s+with)\s+(?:me|us)\s+(?:on|in|via|through)\s+(?:${APPS}|${MEETING_APPS})\b`, "giu"),
  new RegExp(String.raw`\b(?:join|post\s+(?:it\s+|this\s+)?(?:to|on|in))\s+(?:(?:my|our|the|your)\s+)?(?:[\p{L}\p{N}'’-]+\s+){0,2}(?:${APPS}|${MEETING_APPS})\s+(?:channel|server|group|workspace|community|page|feed)\b`, "giu"),
  new RegExp(String.raw`\b(?:using|via|through|with)\s+(?:your|the|a)\s+(?:${MACHINE}|${APPS}|tools?)\b${NOT_A_LABEL}`, "giu"),
  /\b(?:browser|computer|app|tool)[\s-]use\b/giu,
];

/** The writer says what they do themselves, with nothing of the host's in it. */
const OWN_ACT = /(?:\b(?:i|we)(?:['’](?:ll|ve|d)|\s+(?:will|can|could|did|have|just|already|may|might|shall))|\b(?:happy|glad|able|going)\s+to)(?:\s+(?:also|then|gladly|happily|just|already|quickly|be\s+(?:happy|glad|able)\s+to))*\s+$/iu;
const HOSTS_OWN = /\b(?:your|yours|his|her|their)\b/iu;
/** Told not to: "please don't share the recording files". */
const NEGATED = /\b(?:don['’]?t|do\s+not|never|not|won['’]?t|can['’]?t|cannot|without)\s+(?:ever\s+)?$/iu;
/** The clause leads with talking about it, and nothing between turns it into a request. */
const SUBJECT = /\b(?:discuss|talk(?:ing)?\s+(?:about|through)|chat(?:ting)?\s+about|speak\s+about|questions?\s+(?:about|on)|learn|understand|figure\s+out|explain|explore|how\s+(?:to|we|you|i|do|does|can|could|should)|whether|ways?\s+to)\b(?:(?!\b(?:and|then|please|first|also)\b)[^.?!,;:\n])*$/iu;
/** What they do as a matter of course: "we use your app". Not "can we use your browser?". */
const STATEMENT = /(?<!\b(?:can|could|may|might|should|shall|must|if|let)\s)\b(?:i|we|they)\s+(?:(?:already|also|often|just|currently|\p{L}+ly)\s+)?$/iu;
/** What they want or plan to do themselves. */
const OWN_WISH = /\b(?:i|we)(?:['’](?:d|re|m))?\s+(?:(?:would|really|just|are|am)\s+)*(?:want|like|love|hope|hoping|plan|planning|trying|try|about|going|keen|excited)\s+to\s+$/iu;
/** "I want the files deleted" is a wish about someone else's doing, not a statement. */
const WANTED_DONE = /^(?:want|need|like|must|should)\b/iu;
const SHOWS_YOU = /^(?:show|send|give|provide|hand|get)\s+you\b/iu;
/** "Let me show you the deck", not "let me download the list". */
const OFFER = /\blet\s+me\s+$/iu;
const OFFERED = /^(?:show|share|send|give|check|open|update|look)\b/iu;
const OWN_ACT_VERB = new RegExp(String.raw`^(?:${SEND}|${CHANGE})\b`, "iu");
/** Copying data out is their own doing only when they say they will: "so I can export the list" asks to. */
const OWN_EXPORT = /\b(?:i|we)(?:['’](?:ll|ve)|\s+(?:will|have|already))\s+(?:also\s+|then\s+|already\s+)?$/iu;

/** What the text asks for beyond a time to meet: the first ask, else the first mention, else null. */
export function findSchedulingAsk(text: string): SchedulingAsk | null {
  const plain = text.normalize("NFKC").replace(/\p{Cf}/gu, "");
  let mention: SchedulingAsk | null = null;
  for (const [about, patterns] of [["data", DATA_PATTERNS], ["tools", TOOL_PATTERNS]] as const) {
    for (const pattern of patterns) {
      for (const found of plain.matchAll(pattern)) {
        const before = plain.slice(Math.max(0, found.index - 200), found.index);
        const words = found[0];
        if (NEGATED.test(before) || (STATEMENT.test(before) && !WANTED_DONE.test(words))) continue;
        const own = OWN_ACT.test(before) && (about === "tools" || OWN_ACT_VERB.test(words) || OWN_EXPORT.test(before));
        if ((own || (OFFER.test(before) && OFFERED.test(words))) && !HOSTS_OWN.test(words)) continue;
        // "We'd like to use your app" is why they want to meet; "to use your computer" is not.
        if (OWN_WISH.test(before) && (about === "tools" ? !new RegExp(`\\b(?:${MACHINE})\\b`, "iu").test(words) : SHOWS_YOU.test(words) && !HOSTS_OWN.test(words))) continue;
        const match = words.replace(/\s+/g, " ").trim().slice(0, 60);
        if (!SUBJECT.test(before)) return { about, kind: "ask", match };
        // Talking about an app is what many meetings are for.
        if (about === "data") mention ??= { about, kind: "mention", match };
      }
    }
  }
  return mention;
}
