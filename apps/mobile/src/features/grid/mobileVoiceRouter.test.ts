import { describe, expect, it } from "vite-plus/test";
import { parseMobileGridVoiceCommand } from "./mobileVoiceRouter";

describe("parseMobileGridVoiceCommand", () => {
  it("routes broadcasts, multi-pane targeting, and named agents", () => {
    expect(parseMobileGridVoiceCommand("all agents summarize your diff")).toEqual({
      kind: "send",
      target: { mode: "all" },
      text: "summarize your diff",
    });

    expect(parseMobileGridVoiceCommand("panes 1 and 3 run unit tests")).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [1, 3] },
      text: "run unit tests",
    });

    expect(
      parseMobileGridVoiceCommand("tell redis to check pool size", [
        { slotNumber: 1, title: "Fix auth", projectTitle: "api" },
        { slotNumber: 2, title: "Redis cache migration", projectTitle: "worker" },
      ]),
    ).toEqual({
      kind: "send",
      target: { mode: "slots", slotNumbers: [2] },
      text: "check pool size",
    });
  });

  it("parses approve, stop, open, and status commands", () => {
    expect(parseMobileGridVoiceCommand("approve all")).toEqual({
      kind: "approve",
      target: { mode: "all" },
    });
    expect(parseMobileGridVoiceCommand("stop pane 2")).toEqual({
      kind: "stop",
      target: { mode: "slots", slotNumbers: [2] },
    });
    expect(parseMobileGridVoiceCommand("open agent 4")).toEqual({
      kind: "open",
      slotNumber: 4,
    });
    expect(parseMobileGridVoiceCommand("what is running?")).toEqual({
      kind: "status",
    });
  });
});
