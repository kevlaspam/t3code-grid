import type { GridDensity, GridLayoutPreset } from "./gridLayout";

export interface GridVoiceSlotSummary {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly title: string | null;
  readonly projectTitle: string | null;
  readonly hasThread: boolean;
}

export type GridVoiceCommand =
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
      readonly kind: "focus";
      readonly slotNumber: number;
    }
  | {
      readonly kind: "zoom";
      readonly slotNumber: number | null;
    }
  | {
      readonly kind: "unzoom";
    }
  | {
      readonly kind: "layout";
      readonly preset: GridLayoutPreset;
    }
  | {
      readonly kind: "density";
      readonly density: GridDensity;
    }
  | {
      readonly kind: "toggle_composers";
      readonly hide: boolean;
    }
  | {
      readonly kind: "status";
    };

const WORD_TO_NUMBER: Readonly<Record<string, number>> = {
  "1": 1,
  one: 1,
  first: 1,
  won: 1,
  "2": 2,
  two: 2,
  second: 2,
  to: 2,
  too: 2,
  "3": 3,
  three: 3,
  third: 3,
  "4": 4,
  four: 4,
  fourth: 4,
  for: 4,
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

const PANE_NOUN = "(?:panes?|panels?|terminals?|tabs?|windows?|boxes?|threads?|slots?|numbers?|#)";

function parseSlotNumberToken(token: string, strict = true): number | null {
  const cleaned = token
    .trim()
    .toLowerCase()
    .replace(/^[#@]+|[.,:;!?]+$/g, "");
  const map = strict ? STRICT_WORD_TO_NUMBER : WORD_TO_NUMBER;
  return map[cleaned] ?? null;
}

function parseSlotNumberList(raw: string): number[] {
  const tokens = raw
    .split(/(?:\s*,\s*|\s+and\s+|\s*&\s*|\s+)/i)
    .map((part) => parseSlotNumberToken(part, true))
    .filter((value): value is number => value !== null);
  return [...new Set(tokens)].sort((a, b) => a - b);
}

function stripLeadingPunctuation(text: string): string {
  return text.replace(/^[\s,:;\-–—.]+/, "").trim();
}

function matchSlotByTitle(
  query: string,
  slots: ReadonlyArray<GridVoiceSlotSummary>,
): number | null {
  const needle = query.trim().toLowerCase();
  if (needle.length < 2) return null;

  let bestSlot: number | null = null;
  let bestScore = 0;
  for (const slot of slots) {
    if (!slot.hasThread) continue;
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

/**
 * Parses a natural spoken or typed Grid Command Dock utterance into a structured action.
 * Supports multi-pane targeting ("pane 1 and 3 ...", "@2 ..."), broadcast ("all panes ...",
 * "broadcast ..."), approvals, interrupts, focus/zoom, layout switching, and status briefings.
 */
export function parseGridVoiceCommand(
  rawInput: string,
  slots: ReadonlyArray<GridVoiceSlotSummary> = [],
): GridVoiceCommand | null {
  const text = rawInput.trim();
  if (!text) return null;

  const lower = text
    .toLowerCase()
    .replace(/[.!?]+$/g, "")
    .trim();

  // 1) Status / briefing queries
  if (
    /^(?:status|report|briefing|grid status|what(?:'s| is) running|what needs (?:approval|input|attention)|summary)$/i.test(
      lower,
    )
  ) {
    return { kind: "status" };
  }

  // 2) Unzoom / show grid
  if (/^(?:unzoom|exit zoom|reset zoom|show all panes|show grid|back to grid)$/i.test(lower)) {
    return { kind: "unzoom" };
  }

  // 3) Hide / show per-pane chatboxes
  if (
    /^(?:hide|collapse|minimize)\s+(?:the\s+)?(?:chat\s*boxes?|composers?|inputs?|prompts?)$/i.test(
      lower,
    ) ||
    /^(?:terminal only|output only|command bar only)$/i.test(lower)
  ) {
    return { kind: "toggle_composers", hide: true };
  }
  if (
    /^(?:show|expand|restore)\s+(?:the\s+)?(?:chat\s*boxes?|composers?|inputs?|prompts?)$/i.test(
      lower,
    )
  ) {
    return { kind: "toggle_composers", hide: false };
  }

  // 4) Density toggle
  if (/^(?:compact|dense|tight)\s*(?:mode|density|view)?$/i.test(lower)) {
    return { kind: "density", density: "compact" };
  }
  if (/^(?:standard|normal|comfortable|spacious)\s*(?:mode|density|view)?$/i.test(lower)) {
    return { kind: "density", density: "standard" };
  }

  // 5) Layout presets ("layout 3 by 2", "switch to 2x2", "auto layout")
  const layoutMatch =
    /^(?:(?:set|switch|change)?\s*(?:to\s+)?)?(?:layout|grid)?\s*(2|3|4)\s*(?:x|by|×)\s*(1|2|3)$/i.exec(
      lower,
    );
  if (layoutMatch) {
    const key = `${layoutMatch[1]}x${layoutMatch[2]}`;
    if (key === "2x1" || key === "2x2" || key === "3x2" || key === "4x2" || key === "3x3") {
      return { kind: "layout", preset: key };
    }
  }
  if (/^(?:auto\s+layout|layout\s+auto|auto\s+grid)$/i.test(lower)) {
    return { kind: "layout", preset: "auto" };
  }

  // 6) Zoom / maximize pane
  const zoomMatch = new RegExp(
    `^(?:zoom|maximize|fullscreen|expand)(?:\\s+(?:in(?:\\s+on)?\\s+)?(?:${PANE_NOUN}\\s*)?([a-z0-9]+))?$`,
    "i",
  ).exec(lower);
  if (zoomMatch) {
    if (!zoomMatch[1]) {
      return { kind: "zoom", slotNumber: null };
    }
    const slotNum = parseSlotNumberToken(zoomMatch[1], false);
    if (slotNum !== null) {
      return { kind: "zoom", slotNumber: slotNum };
    }
  }

  // 7) Focus / switch pane
  const focusMatch = new RegExp(
    `^(?:focus|select|switch\\s+to|go\\s+to|jump\\s+to|open)(?:\\s+${PANE_NOUN})?\\s+([a-z0-9]+)$`,
    "i",
  ).exec(lower);
  if (focusMatch?.[1]) {
    const slotNum = parseSlotNumberToken(focusMatch[1], false);
    if (slotNum !== null) {
      return { kind: "focus", slotNumber: slotNum };
    }
  }

  // 8) Stop / interrupt / cancel
  if (
    /^(?:stop|cancel|abort|interrupt|halt)\s+(?:all|every(?:one|thing|body)?|all\s+panes?)$/i.test(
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

  // 9) Approve / allow pending permission requests
  if (
    /^(?:approve|allow|accept|confirm|yes)\s+(?:all|every(?:one|thing|body)?|all\s+panes?)$/i.test(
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

  // 10) Shorthand @all or @1,3 syntax (great for both typing and voice)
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

  // 11) Spoken broadcast ("all panes ...", "broadcast ...", "tell everyone ...")
  const broadcastMatch =
    /^(?:broadcast(?:\s+to\s+all(?:\s+panes?)?)?|(?:tell\s+|send\s+to\s+)?(?:all\s+(?:panes?|terminals?|agents?|threads?)|everyone|every\s+pane))\b[\s,:;-]+(.+)$/is.exec(
      text,
    );
  if (broadcastMatch?.[1]?.trim()) {
    return {
      kind: "send",
      target: { mode: "all" },
      text: stripLeadingPunctuation(broadcastMatch[1]),
    };
  }

  // 12) Spoken multi-pane or single-pane send ("pane 2 fix tests", "panes 1 and 3 run lint")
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

  // 13) Named pane routing ("tell redis to run tests", "send to tailscale: check QR")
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

  // 14) Default: send directly to the dock's currently active target
  return {
    kind: "send",
    target: { mode: "default" },
    text,
  };
}
