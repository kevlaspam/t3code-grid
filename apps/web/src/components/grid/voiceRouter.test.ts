import { describe, expect, it } from "vite-plus/test";

import { parseGridVoiceCommand, type GridVoiceSlotSummary } from "./voiceRouter";

const SAMPLE_SLOTS: ReadonlyArray<GridVoiceSlotSummary> = [
  {
    slotId: "s1",
    slotNumber: 1,
    title: "Redis sliding window limiter",
    projectTitle: "api-server",
    hasThread: true,
  },
  {
    slotId: "s2",
    slotNumber: 2,
    title: "Windows NSIS auto-updater",
    projectTitle: "t3code",
    hasThread: true,
  },
  {
    slotId: "s3",
    slotNumber: 3,
    title: "Tailscale peer pairing QR",
    projectTitle: "t3code",
    hasThread: true,
  },
];

describe("parseGridVoiceCommand", () => {
  it("routes single and multi-pane spoken and shorthand prompts", () => {
    expect(parseGridVoiceCommand("pane 2 fix the failing tests")).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [2] },
      text: "fix the failing tests",
    });

    expect(parseGridVoiceCommand("panes one and three, run typecheck")).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [1, 3] },
      text: "run typecheck",
    });

    expect(parseGridVoiceCommand("@1,3 check git status")).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [1, 3] },
      text: "check git status",
    });
  });

  it("routes broadcast prompts to all panes", () => {
    expect(parseGridVoiceCommand("all panes pull latest main")).toEqual({
      kind: "send",
      target: { mode: "all" },
      text: "pull latest main",
    });

    expect(parseGridVoiceCommand("@all run tests and report")).toEqual({
      kind: "send",
      target: { mode: "all" },
      text: "run tests and report",
    });
  });

  it("matches named threads cleanly", () => {
    expect(parseGridVoiceCommand("tell redis to add burst unit tests", SAMPLE_SLOTS)).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [1] },
      text: "add burst unit tests",
    });
  });

  it("parses stop, approve, zoom, focus, layout, chatbox, and status commands", () => {
    expect(parseGridVoiceCommand("stop all")).toEqual({
      kind: "stop",
      target: { mode: "all" },
    });
    expect(parseGridVoiceCommand("approve pane 3")).toEqual({
      kind: "approve",
      target: { mode: "slots", slotNumbers: [3] },
    });
    expect(parseGridVoiceCommand("zoom pane two")).toEqual({
      kind: "zoom",
      slotNumber: 2,
    });
    expect(parseGridVoiceCommand("unzoom")).toEqual({ kind: "unzoom" });
    expect(parseGridVoiceCommand("focus pane 4")).toEqual({
      kind: "focus",
      slotNumber: 4,
    });
    expect(parseGridVoiceCommand("layout 3 by 2")).toEqual({
      kind: "layout",
      preset: "3x2",
    });
    expect(parseGridVoiceCommand("hide chat boxes")).toEqual({
      kind: "toggle_composers",
      hide: true,
    });
    expect(parseGridVoiceCommand("status")).toEqual({ kind: "status" });
  });

  it("falls back to default target for plain utterances", () => {
    expect(parseGridVoiceCommand("refactor the sidebar spacing")).toEqual({
      kind: "send",
      target: { mode: "default" },
      text: "refactor the sidebar spacing",
    });
  });
});
