import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { EnvironmentId, type RuntimeRequestId, type ScopedThreadRef } from "@t3tools/contracts";
import { useGT } from "gt-react";
import {
  CheckCheckIcon,
  HelpCircleIcon,
  MicIcon,
  MicOffIcon,
  RadioIcon,
  SendHorizontalIcon,
  SquareIcon,
  Volume2Icon,
  VolumeXIcon,
  ZapIcon,
} from "lucide-react";
import { type FormEvent, type KeyboardEvent, useEffect, useRef, useState } from "react";

import { useGridStore, type GridPaneSlot } from "../../gridStore";
import { cn, newMessageId } from "../../lib/utils";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useEnvironmentSpeechInput } from "../../speech/useEnvironmentSpeechInput";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import { classifyGridThreadStatus } from "./gridThreads";
import {
  parseGridVoiceCommand,
  type GridVoiceCommand,
  type GridVoiceSlotSummary,
} from "./voiceRouter";

interface BrowserSpeechRecognitionAlternative {
  readonly transcript: string;
}

interface BrowserSpeechRecognitionResult {
  readonly isFinal: boolean;
  readonly length: number;
  [index: number]: BrowserSpeechRecognitionAlternative | undefined;
}

interface BrowserSpeechRecognitionEvent {
  readonly resultIndex: number;
  readonly results: {
    readonly length: number;
    [index: number]: BrowserSpeechRecognitionResult | undefined;
  };
}

interface BrowserSpeechRecognitionErrorEvent {
  readonly error: string;
}

interface BrowserSpeechRecognition {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type BrowserSpeechRecognitionCtor = new () => BrowserSpeechRecognition;

function getBrowserSpeechRecognitionCtor(): BrowserSpeechRecognitionCtor | null {
  if (typeof window === "undefined") return null;
  const win = window as unknown as {
    SpeechRecognition?: BrowserSpeechRecognitionCtor;
    webkitSpeechRecognition?: BrowserSpeechRecognitionCtor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

function speakBriefing(text: string, enabled: boolean) {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  try {
    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.rate = 1.12;
    utterance.pitch = 1.0;
    window.speechSynthesis.speak(utterance);
  } catch {
    // Ignore speech synthesis errors in restricted webviews.
  }
}

export interface ThreadGridCommandDockProps {
  readonly slots: ReadonlyArray<GridPaneSlot>;
  readonly activeSlotId: string | null;
  readonly shellByKey: ReadonlyMap<string, EnvironmentThreadShell>;
  readonly projectByKey: ReadonlyMap<string, EnvironmentProject>;
  readonly primaryEnvironmentId: EnvironmentId | null;
  readonly onHighlightedSlotIdsChange: (slotIds: ReadonlySet<string>) => void;
}

interface ResolvedPaneEntry {
  readonly slot: GridPaneSlot;
  readonly slotNumber: number;
  readonly threadRef: ScopedThreadRef;
  readonly shell: EnvironmentThreadShell;
  readonly projectTitle: string | null;
}

const VOICE_EXAMPLES: ReadonlyArray<string> = [
  "@all summarize current status",
  "panes 1 and 2 run tests",
  "approve all",
  "stop all",
  "status",
  "hide chat boxes",
];

export function ThreadGridCommandDock({
  slots,
  activeSlotId,
  shellByKey,
  projectByKey,
  primaryEnvironmentId,
  onHighlightedSlotIdsChange,
}: ThreadGridCommandDockProps) {
  const gt = useGT();
  const inputRef = useRef<HTMLInputElement | null>(null);
  const recognitionRef = useRef<BrowserSpeechRecognition | null>(null);
  const handsFreeRef = useRef(false);
  const feedbackTimerRef = useRef<number | null>(null);

  const [inputText, setInputText] = useState("");
  const [interimTranscript, setInterimTranscript] = useState("");
  const [listening, setListening] = useState(false);
  const [handsFree, setHandsFree] = useState(false);
  const [selectedSlotNumbers, setSelectedSlotNumbers] = useState<ReadonlyArray<number>>([]);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{
    readonly tone: "neutral" | "success" | "warning" | "error";
    readonly message: string;
  } | null>(null);
  const [history, setHistory] = useState<ReadonlyArray<string>>([]);
  const [historyIndex, setHistoryIndex] = useState<number>(-1);
  const [helpOpen, setHelpOpen] = useState(false);

  const voiceTarget = useGridStore((state) => state.voiceTarget);
  const voiceAutoSend = useGridStore((state) => state.voiceAutoSend);
  const voiceSpeakStatus = useGridStore((state) => state.voiceSpeakStatus);
  const setVoiceTarget = useGridStore((state) => state.setVoiceTarget);
  const setVoiceAutoSend = useGridStore((state) => state.setVoiceAutoSend);
  const setVoiceSpeakStatus = useGridStore((state) => state.setVoiceSpeakStatus);
  const setPreset = useGridStore((state) => state.setPreset);
  const setDensity = useGridStore((state) => state.setDensity);
  const setHidePaneComposers = useGridStore((state) => state.setHidePaneComposers);
  const focusSlot = useGridStore((state) => state.focusSlot);
  const toggleZoomSlot = useGridStore((state) => state.toggleZoomSlot);
  const clearZoom = useGridStore((state) => state.clearZoom);

  const startTurn = useOrchestrationCommand(threadEnvironment.startTurn, {
    reportFailure: false,
  });
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn, {
    label: "interrupt grid panes",
    reportFailure: false,
  });
  const respondToApproval = useAtomCommand(threadEnvironment.respondToApproval, {
    label: "approve grid panes",
    reportFailure: false,
  });

  // Resolve occupied pane entries with shells and project names.
  const entries: ResolvedPaneEntry[] = [];
  const slotSummaries: GridVoiceSlotSummary[] = [];
  let approvableCount = 0;
  let workingCount = 0;

  for (let index = 0; index < slots.length; index += 1) {
    const slot = slots[index]!;
    const slotNumber = index + 1;
    const shell = slot.threadRef ? (shellByKey.get(scopedThreadKey(slot.threadRef)) ?? null) : null;
    const projectTitle = shell
      ? (projectByKey.get(`${shell.environmentId}:${shell.projectId}`)?.title ?? null)
      : null;

    slotSummaries.push({
      slotId: slot.id,
      slotNumber,
      title: shell?.title ?? null,
      projectTitle,
      hasThread: shell !== null,
    });

    if (slot.threadRef && shell) {
      entries.push({
        slot,
        slotNumber,
        threadRef: slot.threadRef,
        shell,
        projectTitle,
      });
      if (shell.hasPendingApprovals) {
        approvableCount += 1;
      }
      if (classifyGridThreadStatus(shell).kind === "working") {
        workingCount += 1;
      }
    }
  }

  const activeSlotNumber = slots.findIndex((slot) => slot.id === activeSlotId) + 1;

  const showFeedback = (
    message: string,
    tone: "neutral" | "success" | "warning" | "error" = "neutral",
  ) => {
    setFeedback({ tone, message });
    if (feedbackTimerRef.current !== null) {
      window.clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = window.setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 4500);
  };

  const resolveEntriesForTarget = (
    target:
      | { readonly mode: "default" }
      | { readonly mode: "all" }
      | { readonly mode: "slots"; readonly slotNumbers: ReadonlyArray<number> },
  ): ResolvedPaneEntry[] => {
    if (target.mode === "all") return entries;
    if (target.mode === "slots") {
      const requested = new Set(target.slotNumbers);
      return entries.filter((entry) => requested.has(entry.slotNumber));
    }
    if (selectedSlotNumbers.length > 0) {
      const picked = new Set(selectedSlotNumbers);
      return entries.filter((entry) => picked.has(entry.slotNumber));
    }
    if (voiceTarget === "all") return entries;
    const focused = entries.find((entry) => entry.slot.id === activeSlotId);
    return focused ? [focused] : entries.slice(0, 1);
  };

  // Compute live highlighted panes for the current input or target selection.
  const previewText = interimTranscript || inputText;
  const previewCommand = previewText.trim()
    ? parseGridVoiceCommand(previewText, slotSummaries)
    : null;
  const highlightedSlotIdsKey = (() => {
    const ids: string[] = [];
    if (
      previewCommand &&
      (previewCommand.kind === "send" ||
        previewCommand.kind === "stop" ||
        previewCommand.kind === "approve")
    ) {
      for (const entry of resolveEntriesForTarget(previewCommand.target)) {
        ids.push(entry.slot.id);
      }
    } else if (previewCommand?.kind === "focus") {
      const slot = slots[previewCommand.slotNumber - 1];
      if (slot) ids.push(slot.id);
    } else if (previewCommand?.kind === "zoom" && previewCommand.slotNumber !== null) {
      const slot = slots[previewCommand.slotNumber - 1];
      if (slot) ids.push(slot.id);
    } else if (selectedSlotNumbers.length > 0) {
      const picked = new Set(selectedSlotNumbers);
      for (const entry of entries) {
        if (picked.has(entry.slotNumber)) ids.push(entry.slot.id);
      }
    } else if (voiceTarget === "all") {
      for (const entry of entries) ids.push(entry.slot.id);
    }
    return ids.join(",");
  })();

  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- publish live voice/omni target highlights to parent grid panes
  useEffect(() => {
    const nextSet = new Set(highlightedSlotIdsKey ? highlightedSlotIdsKey.split(",") : []);
    onHighlightedSlotIdsChange(nextSet);
  }, [highlightedSlotIdsKey, onHighlightedSlotIdsChange]);

  const executeCommand = async (raw: string, fromVoice: boolean) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const parsed: GridVoiceCommand | null = parseGridVoiceCommand(trimmed, slotSummaries);
    if (!parsed) return;

    setHistory((prev) => [trimmed, ...prev.filter((item) => item !== trimmed)].slice(0, 30));
    setHistoryIndex(-1);

    switch (parsed.kind) {
      case "status": {
        const attentionPanes = entries.filter((entry) => entry.shell.hasPendingApprovals);
        const runningPanes = entries.filter(
          (entry) => classifyGridThreadStatus(entry.shell).kind === "working",
        );
        const parts = [
          `${entries.length} active ${entries.length === 1 ? "pane" : "panes"}`,
          `${runningPanes.length} running`,
          attentionPanes.length > 0
            ? `${attentionPanes.length} awaiting approval (${attentionPanes
                .map((item) => `pane ${item.slotNumber}`)
                .join(", ")})`
            : "0 waiting for approval",
        ];
        const summary = parts.join(" · ");
        showFeedback(summary, attentionPanes.length > 0 ? "warning" : "success");
        speakBriefing(summary.replaceAll(" · ", ", "), voiceSpeakStatus || fromVoice);
        return;
      }

      case "unzoom": {
        clearZoom();
        showFeedback(gt`Restored full grid`, "success");
        return;
      }

      case "toggle_composers": {
        setHidePaneComposers(parsed.hide);
        showFeedback(
          parsed.hide ? gt`Chatboxes hidden (Command Dock mode)` : gt`Per-pane chatboxes visible`,
          "success",
        );
        return;
      }

      case "density": {
        setDensity(parsed.density);
        showFeedback(
          parsed.density === "compact" ? gt`Compact terminal density` : gt`Standard density`,
          "success",
        );
        return;
      }

      case "layout": {
        setPreset(parsed.preset);
        showFeedback(`${gt`Grid layout`}: ${parsed.preset}`, "success");
        return;
      }

      case "focus": {
        const targetSlot = slots[parsed.slotNumber - 1];
        if (!targetSlot) {
          showFeedback(`${gt`No pane`} ${parsed.slotNumber}`, "warning");
          return;
        }
        focusSlot(targetSlot.id);
        setSelectedSlotNumbers([]);
        setVoiceTarget("focused");
        showFeedback(`${gt`Focused pane`} ${parsed.slotNumber}`, "success");
        return;
      }

      case "zoom": {
        const targetSlot =
          parsed.slotNumber !== null
            ? slots[parsed.slotNumber - 1]
            : (slots.find((slot) => slot.id === activeSlotId) ?? slots[0]);
        if (!targetSlot) {
          showFeedback(gt`No pane to zoom`, "warning");
          return;
        }
        toggleZoomSlot(targetSlot.id);
        showFeedback(gt`Toggled pane zoom`, "success");
        return;
      }

      case "stop": {
        const targets = resolveEntriesForTarget(parsed.target);
        if (targets.length === 0) {
          showFeedback(gt`No target panes to stop`, "warning");
          return;
        }
        setBusy(true);
        await Promise.allSettled(
          targets.map((entry) =>
            interruptTurn({
              environmentId: entry.threadRef.environmentId,
              input: { threadId: entry.threadRef.threadId },
            }),
          ),
        );
        const label =
          targets.length === 1
            ? `Stopped pane ${targets[0]!.slotNumber}`
            : `Stopped ${targets.length} panes (${targets.map((t) => t.slotNumber).join(", ")})`;
        showFeedback(label, "success");
        speakBriefing(label, fromVoice && voiceSpeakStatus);
        setBusy(false);
        return;
      }

      case "approve": {
        const candidateTargets = resolveEntriesForTarget(parsed.target);
        const approvalJobs: Array<{
          readonly entry: ResolvedPaneEntry;
          readonly requestId: RuntimeRequestId;
        }> = [];
        for (const entry of candidateTargets) {
          const requests = appAtomRegistry.get(
            environmentThreadDetails.pendingRequestsAtom(entry.threadRef),
          );
          if (!requests) continue;
          for (const approval of requests.approvals) {
            if (approval.responseCapability === "live") {
              approvalJobs.push({ entry, requestId: approval.requestId });
            }
          }
        }
        if (approvalJobs.length === 0) {
          showFeedback(gt`No pending approvals in target panes`, "neutral");
          speakBriefing("No pending approvals", fromVoice && voiceSpeakStatus);
          return;
        }
        setBusy(true);
        await Promise.allSettled(
          approvalJobs.map((job) =>
            respondToApproval({
              environmentId: job.entry.threadRef.environmentId,
              input: {
                threadId: job.entry.threadRef.threadId,
                requestId: job.requestId,
                decision: "accept",
              },
            }),
          ),
        );
        const approvedSlots = [...new Set(approvalJobs.map((job) => job.entry.slotNumber))].sort(
          (a, b) => a - b,
        );
        const label =
          approvedSlots.length === 1
            ? `Approved pane ${approvedSlots[0]!}`
            : `Approved ${approvedSlots.length} panes (${approvedSlots.join(", ")})`;
        showFeedback(label, "success");
        speakBriefing(label, fromVoice && voiceSpeakStatus);
        setBusy(false);
        return;
      }

      case "send": {
        const targets = resolveEntriesForTarget(parsed.target);
        if (targets.length === 0) {
          showFeedback(gt`No active panes match target`, "warning");
          return;
        }
        setBusy(true);
        const createdAt = new Date().toISOString();
        const results = await Promise.allSettled(
          targets.map((entry) =>
            startTurn({
              environmentId: entry.threadRef.environmentId,
              input: {
                threadId: entry.threadRef.threadId,
                message: {
                  messageId: newMessageId(),
                  role: "user",
                  text: parsed.text,
                  attachments: [],
                },
                runtimeMode: entry.shell.runtimeMode,
                interactionMode: entry.shell.interactionMode,
                createdAt,
              },
            }),
          ),
        );
        const succeeded = results.filter(
          (result) => result.status === "fulfilled" && result.value._tag === "Success",
        ).length;
        const paneList = targets.map((t) => t.slotNumber).join(", ");
        const label =
          succeeded === targets.length
            ? targets.length === 1
              ? `Sent to pane ${paneList}`
              : `Broadcast to ${succeeded} panes (${paneList})`
            : `Sent to ${succeeded}/${targets.length} panes`;
        showFeedback(label, succeeded > 0 ? "success" : "error");
        speakBriefing(label, fromVoice && voiceSpeakStatus);
        setBusy(false);
        return;
      }
    }
  };

  // Ref for async speech recognition callbacks so they always read fresh state/dispatchers.
  const latestExecuteRef = useRef({
    executeCommand,
    voiceAutoSend,
    showFeedback,
  });
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- keep speech callbacks synchronized with latest command dispatcher
  useEffect(() => {
    latestExecuteRef.current = { executeCommand, voiceAutoSend, showFeedback };
  });

  // Fallback to T3 Code's built-in server/Apple Speech recorder when browser SpeechRecognition is unavailable.
  const serverSpeech = useEnvironmentSpeechInput({
    environmentId: primaryEnvironmentId ?? EnvironmentId.make(""),
    ownerKey: "grid-command-dock",
    disabled: primaryEnvironmentId === null,
    offerSetup: false,
    readDraft: () => ({
      text: inputText,
      selection: { start: inputText.length, end: inputText.length },
    }),
    commitDraft: (nextText) => {
      if (latestExecuteRef.current.voiceAutoSend && nextText.trim()) {
        setInputText("");
        void latestExecuteRef.current.executeCommand(nextText, true);
      } else {
        setInputText(nextText);
        inputRef.current?.focus();
      }
    },
  });

  const serverSpeechRecording =
    serverSpeech.state.phase === "recording" || serverSpeech.state.phase === "transcribing";

  const toggleServerSpeech = () => {
    if (serverSpeechRecording) {
      void serverSpeech.stop();
    } else {
      void serverSpeech.start();
    }
  };

  const hasBrowserSpeech = getBrowserSpeechRecognitionCtor() !== null;

  const stopBrowserRecognition = () => {
    handsFreeRef.current = false;
    setHandsFree(false);
    setListening(false);
    setInterimTranscript("");
    const active = recognitionRef.current;
    recognitionRef.current = null;
    if (active) {
      active.onend = null;
      active.onerror = null;
      active.onresult = null;
      try {
        active.stop();
      } catch {
        // Ignore already-stopped recognition.
      }
    }
  };

  const startBrowserRecognition = (continuous: boolean) => {
    const Ctor = getBrowserSpeechRecognitionCtor();
    if (!Ctor) {
      if (serverSpeech.available) {
        toggleServerSpeech();
      } else {
        showFeedback(gt`Voice recognition unavailable in this browser`, "warning");
      }
      return;
    }

    if (recognitionRef.current) {
      try {
        recognitionRef.current.onend = null;
        recognitionRef.current.stop();
      } catch {
        // Ignore stop error.
      }
    }

    const recognition = new Ctor();
    recognition.continuous = continuous;
    recognition.interimResults = true;
    recognition.lang = typeof navigator !== "undefined" ? navigator.language || "en-US" : "en-US";
    recognitionRef.current = recognition;
    handsFreeRef.current = continuous;
    setHandsFree(continuous);
    setListening(true);

    recognition.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const result = event.results[i];
        const transcript = result?.[0]?.transcript ?? "";
        if (!transcript) continue;
        if (result?.isFinal) {
          finalChunk += `${transcript} `;
        } else {
          interim += transcript;
        }
      }
      setInterimTranscript(interim.trim());
      const finalized = finalChunk.trim();
      if (finalized) {
        setInterimTranscript("");
        if (latestExecuteRef.current.voiceAutoSend) {
          void latestExecuteRef.current.executeCommand(finalized, true);
        } else {
          setInputText(finalized);
          inputRef.current?.focus();
        }
      }
    };

    recognition.onerror = (event) => {
      if (event.error === "no-speech" && handsFreeRef.current) {
        return;
      }
      if (event.error === "not-allowed" || event.error === "service-not-allowed") {
        handsFreeRef.current = false;
        setHandsFree(false);
        setListening(false);
        latestExecuteRef.current.showFeedback(
          gt`Microphone permission denied: allow mic access to use voice control`,
          "error",
        );
        return;
      }
      if (!handsFreeRef.current) {
        setListening(false);
      }
    };

    recognition.onend = () => {
      if (handsFreeRef.current && recognitionRef.current === recognition) {
        try {
          recognition.start();
          return;
        } catch {
          // Fall through to clean stop if browser blocks restart.
        }
      }
      setListening(false);
      setInterimTranscript("");
    };

    try {
      recognition.start();
    } catch {
      setListening(false);
      setHandsFree(false);
      handsFreeRef.current = false;
    }
  };

  const togglePushToTalk = () => {
    if (!hasBrowserSpeech && serverSpeech.available) {
      toggleServerSpeech();
      return;
    }
    if (listening) {
      stopBrowserRecognition();
    } else {
      startBrowserRecognition(false);
    }
  };

  const toggleHandsFree = () => {
    if (handsFree) {
      stopBrowserRecognition();
    } else {
      startBrowserRecognition(true);
    }
  };

  // Cleanup recognition and timers on unmount.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- release microphone and timers on unmount
  useEffect(() => {
    return () => {
      handsFreeRef.current = false;
      const active = recognitionRef.current;
      recognitionRef.current = null;
      if (active) {
        active.onend = null;
        active.onerror = null;
        active.onresult = null;
        try {
          active.stop();
        } catch {
          // Ignore already-stopped recognition.
        }
      }
      if (feedbackTimerRef.current !== null) {
        window.clearTimeout(feedbackTimerRef.current);
      }
    };
  }, []);

  // Global shortcut: Alt+Space toggles Voice Command Dock mic; Mod+Shift+V toggles hands-free.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard shortcuts for voice command dock
  useEffect(() => {
    const onKeyDown = (event: globalThis.KeyboardEvent) => {
      if (event.defaultPrevented) return;
      if (event.altKey && !event.metaKey && !event.ctrlKey && event.code === "Space") {
        event.preventDefault();
        event.stopPropagation();
        togglePushToTalk();
        return;
      }
      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "v") {
        event.preventDefault();
        event.stopPropagation();
        toggleHandsFree();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  });

  const handleSubmit = (event: FormEvent) => {
    event.preventDefault();
    const toRun = inputText.trim();
    if (!toRun) return;
    setInputText("");
    void executeCommand(toRun, false);
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === "ArrowUp" && history.length > 0) {
      event.preventDefault();
      const nextIdx = Math.min(historyIndex + 1, history.length - 1);
      setHistoryIndex(nextIdx);
      setInputText(history[nextIdx] ?? "");
    } else if (event.key === "ArrowDown" && historyIndex >= 0) {
      event.preventDefault();
      const nextIdx = historyIndex - 1;
      setHistoryIndex(nextIdx);
      setInputText(nextIdx >= 0 ? (history[nextIdx] ?? "") : "");
    } else if (event.key === "Escape") {
      setHelpOpen(false);
    }
  };

  const handleTargetPillClick = (slotNumber: number, slotId: string, multiSelect: boolean) => {
    if (multiSelect) {
      setVoiceTarget("focused");
      setSelectedSlotNumbers((prev) =>
        prev.includes(slotNumber)
          ? prev.filter((item) => item !== slotNumber)
          : [...prev, slotNumber].sort((a, b) => a - b),
      );
      return;
    }
    setSelectedSlotNumbers([]);
    setVoiceTarget("focused");
    focusSlot(slotId);
  };

  const isMicActive = listening || serverSpeechRecording;
  const activeTargetSummary =
    selectedSlotNumbers.length > 0
      ? `Panes ${selectedSlotNumbers.join(", ")}`
      : voiceTarget === "all"
        ? `ALL (${entries.length})`
        : activeSlotNumber > 0
          ? `Pane ${activeSlotNumber}`
          : "Grid";

  return (
    <div
      data-grid-command-dock=""
      className="relative shrink-0 border-t border-border/80 bg-muted/35 px-2 py-1.5 backdrop-blur-xs"
    >
      {helpOpen ? (
        <div className="mb-1.5 flex flex-wrap items-center gap-1.5 rounded-md border border-border/70 bg-background/95 px-2.5 py-1.5 font-mono text-3xs shadow-sm">
          <span className="font-semibold text-foreground">{gt`Voice & Omni Commands:`}</span>
          {VOICE_EXAMPLES.map((command) => (
            <button
              key={command}
              type="button"
              onClick={() => {
                setInputText(command);
                setHelpOpen(false);
                inputRef.current?.focus();
              }}
              className="rounded border border-border/70 bg-muted/40 px-1.5 py-0.5 text-muted-foreground transition-colors hover:border-primary/50 hover:text-foreground"
            >
              <span className="text-foreground">{command}</span>
            </button>
          ))}
          <span className="ml-auto text-muted-foreground">
            {gt`⌥Space Push-to-Talk · ⌘⇧V Hands-Free · Shift+Click panes for squad`}
          </span>
        </div>
      ) : null}

      <div className="flex items-center gap-1.5">
        {/* Mic / Push-to-Talk + Hands-Free Controls */}
        <div className="flex shrink-0 items-center gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5">
          <SharedTooltipTrigger
            render={
              <Button
                size="xs"
                variant={isMicActive ? "destructive" : "ghost"}
                aria-label={isMicActive ? gt`Stop voice listening` : gt`Start voice command`}
                aria-pressed={isMicActive}
                onClick={togglePushToTalk}
              >
                {isMicActive ? (
                  <MicOffIcon className="size-3 animate-pulse" />
                ) : (
                  <MicIcon className="size-3" />
                )}
                <span className="hidden sm:inline">{isMicActive ? gt`Listening` : gt`Voice`}</span>
              </Button>
            }
            label={gt`Push-to-Talk voice command (⌥Space)`}
            side="top"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={handsFree ? "default" : "ghost-muted"}
                aria-label={handsFree ? gt`Disable hands-free mode` : gt`Enable hands-free voice`}
                aria-pressed={handsFree}
                onClick={toggleHandsFree}
              >
                <RadioIcon className={cn("size-3", handsFree && "animate-pulse")} />
              </Button>
            }
            label={
              handsFree
                ? gt`Hands-Free Continuous Listening ON (⌘⇧V to stop)`
                : gt`Hands-Free Continuous Listening (⌘⇧V)`
            }
            side="top"
          />
        </div>

        {/* Target Squad Selector Pills */}
        <div
          role="group"
          aria-label={gt`Voice and command target panes`}
          className="hidden shrink-0 items-center gap-0.5 rounded-md border border-border/70 bg-background/80 p-0.5 md:flex"
        >
          <button
            type="button"
            onClick={() => {
              setSelectedSlotNumbers([]);
              setVoiceTarget(voiceTarget === "all" ? "focused" : "all");
            }}
            aria-pressed={voiceTarget === "all" && selectedSlotNumbers.length === 0}
            className={cn(
              "rounded-xs px-1.5 py-0.5 font-mono text-3xs font-semibold transition-colors",
              voiceTarget === "all" && selectedSlotNumbers.length === 0
                ? "bg-info text-info-foreground"
                : "text-muted-foreground hover:bg-accent hover:text-foreground",
            )}
          >
            {gt`ALL`}
          </button>

          {slots.map((slot, index) => {
            const slotNumber = index + 1;
            const shell = slot.threadRef
              ? (shellByKey.get(scopedThreadKey(slot.threadRef)) ?? null)
              : null;
            const status = shell ? classifyGridThreadStatus(shell) : null;
            const isSelected =
              selectedSlotNumbers.includes(slotNumber) ||
              (selectedSlotNumbers.length === 0 &&
                voiceTarget === "focused" &&
                slot.id === activeSlotId);
            const paneTooltip = shell
              ? `${slotNumber}: ${shell.title || gt`Untitled`} (${gt`Shift+Click to multi-select`})`
              : `${gt`Pane`} ${slotNumber}`;

            return (
              <SharedTooltipTrigger
                key={slot.id}
                render={
                  <button
                    type="button"
                    onClick={(event) =>
                      handleTargetPillClick(
                        slotNumber,
                        slot.id,
                        event.shiftKey || event.metaKey || event.ctrlKey,
                      )
                    }
                    aria-pressed={isSelected}
                    aria-label={paneTooltip}
                    className={cn(
                      "inline-flex h-5 min-w-5 items-center justify-center gap-0.5 rounded-xs px-1 font-mono text-3xs font-semibold tabular-nums transition-colors",
                      isSelected
                        ? "bg-primary text-primary-foreground"
                        : shell
                          ? "text-foreground/80 hover:bg-accent"
                          : "text-muted-foreground/45 hover:bg-accent/50",
                    )}
                  >
                    <span>{slotNumber}</span>
                    {status ? (
                      <span
                        className={cn(
                          "size-1.5 rounded-full",
                          status.dotClass,
                          status.pulse && "animate-pulse",
                        )}
                      />
                    ) : null}
                  </button>
                }
                label={paneTooltip}
                side="top"
              />
            );
          })}
        </div>

        {/* Unified Omni / Voice Command Input */}
        <form
          onSubmit={handleSubmit}
          className={cn(
            "flex h-7 min-w-0 flex-1 items-center gap-1.5 rounded-md border border-border/75 bg-background px-1.5 focus-within:border-primary/60 focus-within:ring-1 focus-within:ring-inset focus-within:ring-primary/35",
            isMicActive && "border-destructive/60 ring-1 ring-inset ring-destructive/25",
          )}
        >
          <span className="shrink-0 rounded-xs bg-muted px-1.5 py-0.5 font-mono text-3xs font-semibold text-muted-foreground">
            {activeTargetSummary}
          </span>
          <input
            ref={inputRef}
            type="text"
            value={
              interimTranscript
                ? `${inputText}${inputText ? " " : ""}${interimTranscript}`
                : inputText
            }
            onChange={(event) => {
              setInterimTranscript("");
              setInputText(event.target.value);
            }}
            onKeyDown={handleInputKeyDown}
            placeholder={
              isMicActive
                ? gt`Speak: "panes 1 and 3 run tests", "approve all", "status"…`
                : gt`Command or speak… ("@all …", "pane 2 fix lint", "approve all", "stop all")`
            }
            aria-label={gt`Grid voice and omni command input`}
            className="h-full min-w-0 flex-1 bg-transparent font-mono text-xs text-foreground placeholder:text-muted-foreground/65 focus:outline-none"
          />
          <button
            type="submit"
            disabled={busy || !inputText.trim()}
            aria-label={gt`Run command`}
            className="inline-flex size-5 shrink-0 items-center justify-center rounded-xs text-muted-foreground transition-colors hover:bg-accent hover:text-foreground disabled:opacity-35"
          >
            <SendHorizontalIcon className="size-3" />
          </button>
        </form>

        {/* Live Feedback / Quick Fleet Controls */}
        {feedback ? (
          <span
            role="status"
            className={cn(
              "hidden max-w-52 shrink-0 truncate rounded-md border px-2 py-0.5 font-mono text-3xs lg:inline-flex",
              feedback.tone === "success" &&
                "border-success/40 bg-success/10 text-success-foreground",
              feedback.tone === "warning" &&
                "border-warning/40 bg-warning-surface text-warning-foreground",
              feedback.tone === "error" &&
                "border-destructive/40 bg-destructive/10 text-destructive",
              feedback.tone === "neutral" && "border-border/70 bg-background text-muted-foreground",
            )}
          >
            {feedback.message}
          </span>
        ) : null}

        {approvableCount > 0 ? (
          <Button
            size="xs"
            variant="warning-outline"
            disabled={busy}
            onClick={() => void executeCommand("approve all", false)}
          >
            <CheckCheckIcon className="size-3" />
            <span>
              {gt`Approve`} ({approvableCount})
            </span>
          </Button>
        ) : null}

        {workingCount > 0 ? (
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-destructive"
                disabled={busy}
                aria-label={gt`Stop all running panes`}
                onClick={() => void executeCommand("stop all", false)}
              >
                <SquareIcon className="size-2.5 fill-current" />
              </Button>
            }
            label={gt`Stop all running agents`}
            side="top"
          />
        ) : null}

        <div className="hidden shrink-0 items-center gap-0.5 sm:flex">
          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={voiceAutoSend ? "secondary" : "ghost-muted"}
                aria-label={gt`Toggle voice auto-send`}
                aria-pressed={voiceAutoSend}
                onClick={() => setVoiceAutoSend(!voiceAutoSend)}
              >
                <ZapIcon className="size-3" />
              </Button>
            }
            label={
              voiceAutoSend
                ? gt`Voice Auto-Send ON (executes immediately when you finish speaking)`
                : gt`Voice Auto-Send OFF (fills command bar for review)`
            }
            side="top"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={voiceSpeakStatus ? "secondary" : "ghost-muted"}
                aria-label={gt`Toggle spoken voice feedback`}
                aria-pressed={voiceSpeakStatus}
                onClick={() => setVoiceSpeakStatus(!voiceSpeakStatus)}
              >
                {voiceSpeakStatus ? (
                  <Volume2Icon className="size-3" />
                ) : (
                  <VolumeXIcon className="size-3" />
                )}
              </Button>
            }
            label={
              voiceSpeakStatus
                ? gt`Spoken voice confirmations & status briefings ON`
                : gt`Spoken voice confirmations OFF`
            }
            side="top"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={helpOpen ? "secondary" : "ghost-muted"}
                aria-label={gt`Show voice command examples`}
                onClick={() => setHelpOpen((prev) => !prev)}
              >
                <HelpCircleIcon className="size-3" />
              </Button>
            }
            label={gt`Voice & omni command syntax`}
            side="top"
          />
        </div>
      </div>
    </div>
  );
}
