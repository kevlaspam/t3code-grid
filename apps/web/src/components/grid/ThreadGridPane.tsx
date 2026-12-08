import { useAtomValue } from "@effect/atom-react";
import { scopedThreadKey, scopeProjectRef } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { useNavigate } from "@tanstack/react-router";
import { Atom } from "effect/reactivity";
import { useGT } from "gt-react";
import {
  ArrowLeftRightIcon,
  CheckIcon,
  ExternalLinkIcon,
  GitBranchIcon,
  Maximize2Icon,
  Minimize2Icon,
  SquareIcon,
  Trash2Icon,
  XIcon,
} from "lucide-react";
import { type DragEvent, useState } from "react";

import { ComposerHandleContext } from "../../composerHandleContext";
import { useGridStore } from "../../gridStore";
import type { SideChatParentPanel } from "../../lib/sideChatPane";
import { cn } from "../../lib/utils";
import { useProject, useQuietThreadShell } from "../../state/entities";
import { useEnvironment, useEnvironments } from "../../state/environments";
import { useEnvironmentShellHasSnapshot } from "../../state/shell";
import { environmentThreadDetails, threadEnvironment } from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { buildThreadRouteParams } from "../../threadRoutes";
import ChatView from "../ChatView";
import { useOpenThreadFamily } from "../ThreadRouteView";
import { BackgroundThreadContext } from "../chat/backgroundThread";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import type { GridDensity } from "./gridLayout";
import { classifyGridThreadStatus } from "./gridThreads";
import { ThreadGridSlotPicker } from "./ThreadGridSlotPicker";

const GRID_DRAG_MIME = "application/x-t3-grid-slot";
const EMPTY_PENDING_REQUESTS_ATOM = Atom.make({ approvals: [] as const, userInputs: [] as const });

interface ThreadGridPaneProps {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly threadRef: ScopedThreadRef | null;
  readonly isFocused: boolean;
  readonly isZoomed: boolean;
  readonly isVoiceTarget: boolean;
  readonly canRemoveSlot: boolean;
  readonly density: GridDensity;
  readonly hidePaneComposers: boolean;
}

export function ThreadGridPane({
  slotId,
  slotNumber,
  threadRef,
  isFocused,
  isZoomed,
  isVoiceTarget,
  canRemoveSlot,
  density,
  hidePaneComposers,
}: ThreadGridPaneProps) {
  const gt = useGT();
  const navigate = useNavigate();
  const [swapping, setSwapping] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [actionBusy, setActionBusy] = useState(false);

  const focusSlot = useGridStore((state) => state.focusSlot);
  const toggleZoomSlot = useGridStore((state) => state.toggleZoomSlot);
  const clearSlot = useGridStore((state) => state.clearSlot);
  const removeSlot = useGridStore((state) => state.removeSlot);
  const swapSlots = useGridStore((state) => state.swapSlots);
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn, {
    label: "interrupt grid pane turn",
    reportFailure: false,
  });
  const respondToApproval = useAtomCommand(threadEnvironment.respondToApproval, {
    label: "approve grid pane request",
    reportFailure: false,
  });

  const shell = useQuietThreadShell(threadRef);
  const pendingRequests = useAtomValue(
    threadRef !== null
      ? environmentThreadDetails.pendingRequestsAtom(threadRef)
      : EMPTY_PENDING_REQUESTS_ATOM,
  );
  const snapshotLoaded = useEnvironmentShellHasSnapshot(threadRef?.environmentId ?? null);
  useOpenThreadFamily(threadRef, snapshotLoaded && threadRef !== null && shell === null);

  const project = useProject(shell ? scopeProjectRef(shell.environmentId, shell.projectId) : null);
  const environment = useEnvironment(threadRef?.environmentId ?? null);
  const { environments } = useEnvironments();
  const multiEnvironment = environments.length > 1;

  const status = shell ? classifyGridThreadStatus(shell) : null;
  const needsAttention = status?.kind === "attention";
  const isWorking = status?.kind === "working";
  const approvableRequest =
    pendingRequests?.approvals.find((item) => item.responseCapability === "live") ?? null;

  const handleApprove = async () => {
    if (!threadRef || !approvableRequest || actionBusy) return;
    setActionBusy(true);
    try {
      await respondToApproval({
        environmentId: threadRef.environmentId,
        input: {
          threadId: threadRef.threadId,
          requestId: approvableRequest.requestId,
          decision: "accept",
        },
      });
    } catch {
      // Failure is already ignored by reportFailure: false.
    }
    setActionBusy(false);
  };

  const handleStop = async () => {
    if (!threadRef || actionBusy) return;
    setActionBusy(true);
    try {
      await interruptTurn({
        environmentId: threadRef.environmentId,
        input: {
          threadId: threadRef.threadId,
        },
      });
    } catch {
      // Failure is already ignored by reportFailure: false.
    }
    setActionBusy(false);
  };

  const openFullThread = () => {
    if (!threadRef) return;
    void navigate({
      to: "/$environmentId/$threadId",
      params: buildThreadRouteParams(threadRef),
    });
  };

  const panel: SideChatParentPanel | null = threadRef
    ? {
        hostRef: threadRef,
        openToolDiff: openFullThread,
        runShellCommand: openFullThread,
      }
    : null;

  const handleDragStart = (event: DragEvent<HTMLDivElement>) => {
    event.dataTransfer.setData(GRID_DRAG_MIME, slotId);
    event.dataTransfer.effectAllowed = "move";
  };

  const handleDragOver = (event: DragEvent<HTMLDivElement>) => {
    if (!event.dataTransfer.types.includes(GRID_DRAG_MIME)) return;
    event.preventDefault();
    event.dataTransfer.dropEffect = "move";
    if (!dragOver) setDragOver(true);
  };

  const handleDragLeave = () => {
    if (dragOver) setDragOver(false);
  };

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragOver(false);
    const sourceSlotId = event.dataTransfer.getData(GRID_DRAG_MIME);
    if (sourceSlotId && sourceSlotId !== slotId) {
      swapSlots(sourceSlotId, slotId);
    }
  };

  const showPicker = threadRef === null || swapping;

  return (
    <section
      data-grid-slot={slotId}
      data-grid-slot-index={slotNumber}
      data-grid-focused={isFocused ? "true" : "false"}
      data-grid-voice-target={isVoiceTarget ? "true" : "false"}
      onPointerDownCapture={() => {
        if (!isFocused) focusSlot(slotId);
      }}
      onFocusCapture={() => {
        if (!isFocused) focusSlot(slotId);
      }}
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
      className={cn(
        "group/pane relative flex min-h-0 min-w-0 flex-col overflow-hidden bg-background transition-shadow",
        "border border-border/70",
        isFocused && "border-primary/60 ring-1 ring-inset ring-primary/35",
        isVoiceTarget && !isFocused && "border-info/60 ring-1 ring-inset ring-info/35",
        needsAttention && !isFocused && "border-warning/60 ring-1 ring-inset ring-warning/25",
        dragOver && "border-primary ring-2 ring-inset ring-primary/50",
      )}
    >
      <div
        draggable
        onDragStart={handleDragStart}
        onDoubleClick={() => toggleZoomSlot(slotId)}
        className={cn(
          "flex h-7 shrink-0 cursor-grab items-center gap-1.5 border-b border-border/60 px-2 select-none active:cursor-grabbing",
          isFocused ? "bg-muted/65" : "bg-muted/30",
          needsAttention && "bg-warning-surface",
        )}
      >
        <span
          className={cn(
            "inline-flex size-4 shrink-0 items-center justify-center rounded-xs font-mono text-3xs font-semibold tabular-nums",
            isFocused
              ? "bg-primary text-primary-foreground"
              : isVoiceTarget
                ? "bg-info text-info-foreground"
                : "bg-muted-foreground/15 text-muted-foreground",
          )}
        >
          {slotNumber}
        </span>

        {status ? (
          <span
            className={cn(
              "size-1.5 shrink-0 rounded-full",
              status.dotClass,
              status.pulse && "animate-pulse",
            )}
          />
        ) : null}

        <div className="flex min-w-0 flex-1 items-baseline gap-1.5 overflow-hidden">
          <span className="truncate font-mono text-2xs font-medium text-foreground">
            {shell ? shell.title || gt`Untitled thread` : threadRef ? gt`Loading…` : gt`Empty pane`}
          </span>
          {project ? (
            <span className="hidden shrink-0 truncate font-mono text-3xs text-muted-foreground sm:inline">
              {project.title}
            </span>
          ) : null}
          {shell?.branch ? (
            <span className="hidden max-w-28 shrink-0 items-center gap-0.5 truncate font-mono text-3xs text-muted-foreground/80 lg:inline-flex">
              <GitBranchIcon className="size-2.5 shrink-0" />
              <span className="truncate">{shell.branch}</span>
            </span>
          ) : null}
          {multiEnvironment && environment ? (
            <span className="hidden shrink-0 rounded bg-background/70 px-1 font-mono text-3xs text-muted-foreground xl:inline">
              @{environment.label}
            </span>
          ) : null}
        </div>

        <div
          className="flex shrink-0 items-center gap-0.5"
          onDoubleClick={(event) => event.stopPropagation()}
        >
          {approvableRequest ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="micro"
                  variant="warning-outline"
                  disabled={actionBusy}
                  aria-label={gt`Approve pending request`}
                  onClick={() => void handleApprove()}
                >
                  <CheckIcon className="size-2.5" />
                  <span>{gt`Approve`}</span>
                </Button>
              }
              label={gt`Approve pending permission request`}
              side="bottom"
            />
          ) : null}

          {isWorking && threadRef ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-destructive"
                  disabled={actionBusy}
                  aria-label={gt`Stop agent`}
                  onClick={() => void handleStop()}
                >
                  <SquareIcon className="size-2.5 fill-current" />
                </Button>
              }
              label={gt`Stop running turn`}
              side="bottom"
            />
          ) : null}

          {threadRef ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-micro"
                  variant={swapping ? "secondary" : "ghost-muted"}
                  aria-label={gt`Switch thread`}
                  onClick={() => setSwapping((prev) => !prev)}
                >
                  <ArrowLeftRightIcon />
                </Button>
              }
              label={gt`Switch thread`}
              side="bottom"
            />
          ) : null}

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-micro"
                variant={isZoomed ? "secondary" : "ghost-muted"}
                aria-label={isZoomed ? gt`Restore grid` : gt`Zoom pane`}
                onClick={() => toggleZoomSlot(slotId)}
              >
                {isZoomed ? <Minimize2Icon /> : <Maximize2Icon />}
              </Button>
            }
            label={isZoomed ? gt`Restore grid (⌘⇧↵)` : gt`Zoom pane (⌘⇧↵)`}
            side="bottom"
          />

          {threadRef ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Open full thread view`}
                  onClick={openFullThread}
                >
                  <ExternalLinkIcon />
                </Button>
              }
              label={gt`Open full view`}
              side="bottom"
            />
          ) : null}

          {threadRef ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Clear pane`}
                  onClick={() => {
                    setSwapping(false);
                    clearSlot(slotId);
                  }}
                >
                  <XIcon />
                </Button>
              }
              label={gt`Clear pane`}
              side="bottom"
            />
          ) : canRemoveSlot ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-micro"
                  variant="ghost-muted"
                  aria-label={gt`Remove pane`}
                  onClick={() => removeSlot(slotId)}
                >
                  <Trash2Icon />
                </Button>
              }
              label={gt`Remove pane`}
              side="bottom"
            />
          ) : null}
        </div>
      </div>

      {showPicker ? (
        <ThreadGridSlotPicker
          slotId={slotId}
          slotNumber={slotNumber}
          currentThreadRef={threadRef}
          onCancel={threadRef ? () => setSwapping(false) : undefined}
        />
      ) : shell === null ? (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 p-4 text-center">
          <p className="font-mono text-xs text-muted-foreground" role="status">
            {snapshotLoaded ? gt`This thread is no longer available.` : gt`Connecting to thread…`}
          </p>
          {snapshotLoaded ? (
            <Button size="xs" variant="outline" onClick={() => clearSlot(slotId)}>
              {gt`Pick another thread`}
            </Button>
          ) : null}
        </div>
      ) : panel !== null ? (
        <div
          data-side-chat-pane={threadRef.threadId}
          data-grid-pane=""
          data-grid-density={density}
          data-grid-hide-composers={hidePaneComposers ? "true" : undefined}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          <BackgroundThreadContext value>
            <ComposerHandleContext value={null}>
              <ChatView
                key={scopedThreadKey(threadRef)}
                environmentId={threadRef.environmentId}
                threadId={threadRef.threadId}
                routeKind="server"
                embedded={panel}
              />
            </ComposerHandleContext>
          </BackgroundThreadContext>
        </div>
      ) : null}
    </section>
  );
}
