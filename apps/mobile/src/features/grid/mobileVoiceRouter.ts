export interface MobileGridSlotSummary {
  readonly slotNumber: number;
  readonly title: string | null;
  readonly projectTitle: string | null;
}

export type MobileGridVoiceCommand =
  | {
      readonly kind: "send";
      readonly target:
        | { readonly mode: "default" }
        | { readonly mode: "all" }
        | { readonly mode: "slots"; readonly slotNumbers: ReadonlyArray<number> };
      readonly text: string;
    }
  | {
      readonly kind: "stop";
      readonly target:
        | { readonly mode: "default" }
        | { readonly mode: "all" }
        | { readonly mode: "slots"; readonly slotNumbers: ReadonlyArray<number> };
    }
  | {
      readonly kind: "approve";
      readonly target:
        | { readonly mode: "default" }
        | { readonly mode: "all" }
        | { readonly mode: "slots"; readonly slotNumbers: ReadonlyArray<number> };
    }
  | {
      readonly kind: "open";
      readonly slotNumber: number;
    }
  | {
      readonly kind: "status";
    };

const STRICT_WORD_TO_NUMBER: Readonly<Record<string, number>> = {
  "1": 1,
  one: 1,
  first: 1,
  "2": 2,
  two: 2,
  second: 2,
  "3": 3,
  three: 3,
  third: 3,
  "4": 4,
  four: 4,
  fourth: 4,
  "5": 5,
  five: 5,
  fifth: 5,
  "6": 6,
  six: 6,
  sixth: 6,
  "7": 7,
  seven: 7,
  seventh: 7,
  "8": 8,
  eight: 8,
  eighth: 8,
  "9": 9,
  nine: 9,
  ninth: 9,
  "10": 10,
  ten: 10,
  "11": 11,
  eleven: 11,
  "12": 12,
  twelve: 12,
};

const PANE_NOUN = "(?:panes?|panels?|terminals?|agents?|threads?|slots?|cards?|numbers?|#)";

function parseSlotNumberToken(token: string): number | null {
  const cleaned = token
    .trim()
    .toLowerCase()
    .replace(/^[#@]+|[.,:;!?]+$/g, "");
  return STRICT_WORD_TO_NUMBER[cleaned] ?? null;
}

function parseSlotNumberList(raw: string): number[] {
  const tokens = raw
    .split(/(?:\s*,\s*|\s+and\s+|\s*&\s*|\s+)/i)
    .map((part) => parseSlotNumberToken(part))
    .filter((value): value is number => value !== null);
  return [...new Set(tokens)].sort((a, b) => a - b);
}

function stripLeadingPunctuation(text: string): string {
  return text.replace(/^[\s,:;\-–—.]+/, "").trim();
}

function matchSlotByTitle(
  query: string,
  slots: ReadonlyArray<MobileGridSlotSummary>,
): number | null {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return null;

  let bestSlot: number | null = null;
  let bestScore = 0;
  for (const slot of slots) {
    const haystack = `${slot.title ?? ""} ${slot.projectTitle ?? ""}`.toLowerCase();
    if (!haystack.trim()) continue;
    if (haystack.includes(needle)) {
      const score = needle.length / haystack.length + 1;
      if (score > bestScore) {
        bestScore = score;
        bestSlot = slot.slotNumber;
      }
    }
  }
  return bestSlot;
}

export function parseMobileGridVoiceCommand(
  rawInput: string,
  slots: ReadonlyArray<MobileGridSlotSummary> = [],
): MobileGridVoiceCommand | null {
  const text = rawInput.trim();
  if (!text) return null;

  const lower = text
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .trim();

  if (
    /^(?:status|report|briefing|grid status|what(?:'s| is) running|what needs (?:approval|input|attention)|summary)$/i.test(
      lower,
    )
  ) {
    return { kind: "status" };
  }

  const openMatch = new RegExp(
    `^(?:open|focus|go\\s+to|jump\\s+to|show)(?:\\s+${PANE_NOUN})?\\s+([a-z0-9]+)$`,
    "i",
  ).exec(lower);
  if (openMatch?.[1]) {
    const slotNum = parseSlotNumberToken(openMatch[1]);
    if (slotNum !== null) {
      return { kind: "open", slotNumber: slotNum };
    }
  }

  if (
    /^(?:stop|cancel|abort|interrupt|halt)\s+(?:all|every(?:one|thing|body)?|all\s+(?:panes?|agents?))$/i.test(
      lower,
    )
  ) {
    return { kind: "stop", target: { mode: "all" } };
  }
  if (/^(?:stop|cancel|abort|interrupt|halt)$/i.test(lower)) {
    return { kind: "stop", target: { mode: "default" } };
  }
  const stopPaneMatch = new RegExp(
    `^(?:stop|cancel|abort|interrupt|halt)\\s+(?:${PANE_NOUN}\\s*)?([a-z0-9,\\s&]+)$`,
    "i",
  ).exec(lower);
  if (stopPaneMatch?.[1]) {
    const nums = parseSlotNumberList(stopPaneMatch[1]);
    if (nums.length > 0) {
      return { kind: "stop", target: { mode: "slots", slotNumbers: nums } };
    }
  }

  if (
    /^(?:approve|allow|accept|confirm|yes)\s+(?:all|every(?:one|thing|body)?|all\s+(?:panes?|agents?))$/i.test(
      lower,
    )
  ) {
    return { kind: "approve", target: { mode: "all" } };
  }
  if (/^(?:approve|allow|accept|approve this|yes approve)$/i.test(lower)) {
    return { kind: "approve", target: { mode: "default" } };
  }
  const approvePaneMatch = new RegExp(
    `^(?:approve|allow|accept|yes)\\s+(?:${PANE_NOUN}\\s*)?([a-z0-9,\\s&]+)$`,
    "i",
  ).exec(lower);
  if (approvePaneMatch?.[1]) {
    const nums = parseSlotNumberList(approvePaneMatch[1]);
    if (nums.length > 0) {
      return { kind: "approve", target: { mode: "slots", slotNumbers: nums } };
    }
  }

  const atAllMatch = /^@(?:all|\*)\b[\s,:;-]*(.+)$/is.exec(text);
  if (atAllMatch?.[1]?.trim()) {
    return {
      kind: "send",
      target: { mode: "all" },
      text: stripLeadingPunctuation(atAllMatch[1]),
    };
  }
  const atSlotsMatch = /^@([0-9]+(?:\s*,\s*[0-9]+)*)\b[\s,:;-]*(.+)$/is.exec(text);
  if (atSlotsMatch?.[1] && atSlotsMatch[2]?.trim()) {
    const nums = parseSlotNumberList(atSlotsMatch[1]);
    if (nums.length > 0) {
      return {
        kind: "send",
        target: { mode: "slots", slotNumbers: nums },
        text: stripLeadingPunctuation(atSlotsMatch[2]),
      };
    }
  }

  const broadcastMatch =
    /^(?:broadcast(?:\s+to\s+all(?:\s+(?:panes?|agents?))?)?|(?:tell\s+|send\s+to\s+)?(?:all\s+(?:panes?|terminals?|agents?|threads?)|everyone|every\s+(?:pane|agent)))\b[\s,:;-]+(.+)$/is.exec(
      text,
    );
  if (broadcastMatch?.[1]?.trim()) {
    return {
      kind: "send",
      target: { mode: "all" },
      text: stripLeadingPunctuation(broadcastMatch[1]),
    };
  }

  const paneSendMatch = new RegExp(
    `^(?:(?:tell|send\\s+to|ask)\\s+)?${PANE_NOUN}\\s*([0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)((?:\\s*(?:,|and|&)\\s*(?:[0-9]+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve))*)(?:\\s*[,:;\\-]|\\s+(?:to\\s+)?)(.+)$`,
    "is",
  ).exec(text);
  if (paneSendMatch?.[1] && paneSendMatch[3]?.trim()) {
    const nums = parseSlotNumberList(`${paneSendMatch[1]} ${paneSendMatch[2] ?? ""}`);
    const body = stripLeadingPunctuation(paneSendMatch[3]);
    if (nums.length > 0 && body.length > 0) {
      return {
        kind: "send",
        target: { mode: "slots", slotNumbers: nums },
        text: body,
      };
    }
  }

  if (slots.length > 0) {
    const namedMatch =
      /^(?:tell|ask|send\s+to)\s+([a-z0-9 _-]{2,28}?)(?:\s+to\s+|[:,-]\s+)(.+)$/is.exec(text);
    if (namedMatch?.[1] && namedMatch[2]?.trim()) {
      const matchedSlot = matchSlotByTitle(namedMatch[1], slots);
      if (matchedSlot !== null) {
        return {
          kind: "send",
          target: { mode: "slots", slotNumbers: [matchedSlot] },
          text: stripLeadingPunctuation(namedMatch[2]),
        };
      }
    }
  }

  return {
    kind: "send",
    target: { mode: "default" },
    text,
  };
}
