import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import { useNavigate } from "@tanstack/react-router";
import { useGT } from "gt-react";
import {
  LayersIcon,
  Maximize2Icon,
  MessageSquareIcon,
  MessageSquareOffIcon,
  Minimize2Icon,
  PanelLeftIcon,
  PlusIcon,
  RefreshCwIcon,
  Rows3Icon,
  SettingsIcon,
  TerminalIcon,
} from "lucide-react";
import { type CSSProperties, useEffect, useRef, useState } from "react";

import { isElectron } from "../../env";
import { MAX_GRID_SLOTS, useGridStore } from "../../gridStore";
import { observeResize } from "../../lib/observeResize";
import { cn, isMacPlatform } from "../../lib/utils";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { useNavigateToMainApp } from "../sidebar/mainAppLocation";
import { Button } from "../ui/button";
import { SharedTooltipTrigger } from "../ui/shared-tooltip";
import {
  GRID_PRESET_ORDER,
  GRID_PRESET_TARGETS,
  resolveAdaptiveGridLayout,
  type GridLayoutPreset,
} from "./gridLayout";
import { classifyGridThreadStatus, sortThreadsForGrid, threadShellToRef } from "./gridThreads";
import { ThreadGridCommandDock } from "./ThreadGridCommandDock";
import { ThreadGridDrawer } from "./ThreadGridDrawer";
import { ThreadGridPane } from "./ThreadGridPane";

function focusPaneComposer(slotId: string) {
  const pane = document.querySelector(`[data-grid-slot="${CSS.escape(slotId)}"]`);
  if (!(pane instanceof HTMLElement)) return;
  const editor = pane.querySelector('[data-testid="composer-editor"]');
  if (editor instanceof HTMLElement) {
    editor.focus();
  }
}

export function ThreadGridView() {
  const gt = useGT();
  const navigate = useNavigate();
  const navigateToMainApp = useNavigateToMainApp();
  const canvasRef = useRef<HTMLDivElement | null>(null);
  const [containerSize, setContainerSize] = useState({ width: 0, height: 0 });
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [highlightedSlotIds, setHighlightedSlotIds] = useState<ReadonlySet<string>>(
    () => new Set(),
  );

  const preset = useGridStore((state) => state.preset);
  const density = useGridStore((state) => state.density);
  const hidePaneComposers = useGridStore((state) => state.hidePaneComposers);
  const slots = useGridStore((state) => state.slots);
  const focusedSlotId = useGridStore((state) => state.focusedSlotId);
  const zoomedSlotId = useGridStore((state) => state.zoomedSlotId);
  const initializedOnce = useGridStore((state) => state.initializedOnce);
  const setPreset = useGridStore((state) => state.setPreset);
  const setDensity = useGridStore((state) => state.setDensity);
  const setHidePaneComposers = useGridStore((state) => state.setHidePaneComposers);
  const addSlot = useGridStore((state) => state.addSlot);
  const focusSlot = useGridStore((state) => state.focusSlot);
  const toggleZoomSlot = useGridStore((state) => state.toggleZoomSlot);
  const clearZoom = useGridStore((state) => state.clearZoom);
  const autoFillThreads = useGridStore((state) => state.autoFillThreads);

  const visibleThreads = useVisibleThreadShells();
  const projects = useProjects();
  const { environments } = useEnvironments();
  const sortedThreads = sortThreadsForGrid(visibleThreads);

  let workingCount = 0;
  let attentionCount = 0;
  const shellByKey = new Map<string, (typeof visibleThreads)[number]>();
  for (const thread of visibleThreads) {
    shellByKey.set(scopedThreadKey(threadShellToRef(thread)), thread);
    if (thread.archivedAt !== null || thread.lineage.sideChat === true) continue;
    const status = classifyGridThreadStatus(thread);
    if (status.kind === "working") workingCount += 1;
    else if (status.kind === "attention") attentionCount += 1;
  }

  const projectByKey = new Map<string, (typeof projects)[number]>();
  for (const project of projects) {
    projectByKey.set(`${project.environmentId}:${project.id}`, project);
  }

  // Auto-populate empty grid slots on the very first visit once threads load.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- one-time initial population of empty grid slots when threads arrive
  useEffect(() => {
    if (initializedOnce) return;
    if (sortedThreads.length === 0) return;
    const anyOccupied = slots.some((slot) => slot.threadRef !== null);
    if (anyOccupied) return;
    autoFillThreads(sortedThreads.map(threadShellToRef));
  }, [autoFillThreads, initializedOnce, slots, sortedThreads]);

  // Measure the grid canvas so columns, rows, and narrow-screen tabs adapt continuously.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- ResizeObserver subscription for adaptive grid layout
  useEffect(() => {
    const node = canvasRef.current;
    if (!node) return;
    const update = () => {
      setContainerSize((prev) =>
        prev.width === node.clientWidth && prev.height === node.clientHeight
          ? prev
          : { width: node.clientWidth, height: node.clientHeight },
      );
    };
    update();
    return observeResize(node, update);
  }, []);

  // Tmux-style keyboard navigation: Alt+1..9 jumps to pane, Mod+Shift+Enter zooms active pane, Mod+Shift+C toggles per-pane chatboxes.
  // oxlint-disable-next-line t3code/no-unreasoned-state-sync -- window keyboard shortcuts for grid pane focus, zoom, and composer visibility
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;

      if (event.key === "Escape") {
        if (drawerOpen) {
          event.preventDefault();
          setDrawerOpen(false);
          return;
        }
        if (zoomedSlotId !== null) {
          event.preventDefault();
          clearZoom();
          return;
        }
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key === "Enter") {
        const targetId = focusedSlotId ?? slots[0]?.id ?? null;
        if (targetId) {
          event.preventDefault();
          event.stopPropagation();
          toggleZoomSlot(targetId);
        }
        return;
      }

      if ((event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "c") {
        event.preventDefault();
        event.stopPropagation();
        setHidePaneComposers(!hidePaneComposers);
        return;
      }

      if (event.altKey && !event.metaKey && !event.ctrlKey && !event.shiftKey) {
        const digitMatch = /^Digit([1-9])$/.exec(event.code);
        if (digitMatch) {
          const index = Number(digitMatch[1]) - 1;
          const targetSlot = slots[index];
          if (targetSlot) {
            event.preventDefault();
            event.stopPropagation();
            focusSlot(targetSlot.id);
            if (zoomedSlotId !== null && zoomedSlotId !== targetSlot.id) {
              toggleZoomSlot(targetSlot.id);
            }
            if (!hidePaneComposers) {
              focusPaneComposer(targetSlot.id);
            }
          }
        }
      }
    };

    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [
    clearZoom,
    drawerOpen,
    focusSlot,
    focusedSlotId,
    hidePaneComposers,
    setHidePaneComposers,
    slots,
    toggleZoomSlot,
    zoomedSlotId,
  ]);

  const layout = resolveAdaptiveGridLayout({
    preset,
    slotCount: slots.length,
    containerWidth: containerSize.width,
    containerHeight: containerSize.height,
    density,
  });

  const activeSlotId = slots.find((slot) => slot.id === focusedSlotId)?.id ?? slots[0]?.id ?? null;
  const activeSlot = slots.find((slot) => slot.id === activeSlotId) ?? null;
  const primaryEnvironmentId =
    activeSlot?.threadRef?.environmentId ??
    slots.find((slot) => slot.threadRef !== null)?.threadRef?.environmentId ??
    environments[0]?.environmentId ??
    null;

  const activeZoomedSlotId =
    zoomedSlotId !== null && slots.some((slot) => slot.id === zoomedSlotId) ? zoomedSlotId : null;
  const isMacDesktop = isElectron && isMacPlatform(navigator.platform);
  const headerInsetStyle: CSSProperties | undefined = isMacDesktop
    ? { paddingLeft: "var(--workspace-controls-left, 90px)" }
    : undefined;

  const gridStyle: CSSProperties =
    activeZoomedSlotId !== null || layout.mode === "tabs"
      ? {
          gridTemplateColumns: "minmax(0, 1fr)",
          gridTemplateRows: "minmax(0, 1fr)",
        }
      : {
          gridTemplateColumns: `repeat(${layout.columns}, minmax(0, 1fr))`,
          ...(layout.scrollable
            ? { gridAutoRows: `minmax(${layout.minPaneHeight}px, 1fr)` }
            : { gridTemplateRows: `repeat(${layout.rows}, minmax(0, 1fr))` }),
        };

  const presetLabel = (candidate: GridLayoutPreset) =>
    candidate === "auto" ? gt`Auto` : GRID_PRESET_TARGETS[candidate].label;

  return (
    <div className="flex h-dvh min-h-0 w-full min-w-0 flex-1 flex-col overflow-hidden bg-background">
      <header
        style={headerInsetStyle}
        className="flex h-9 shrink-0 items-center justify-between gap-2 border-b border-border/80 bg-muted/25 px-2 select-none"
      >
        <div className="flex min-w-0 items-center gap-1.5">
          <SharedTooltipTrigger
            render={
              <Button
                size="xs"
                variant="ghost"
                aria-label={gt`Back to sidebar view`}
                onClick={() => void navigateToMainApp()}
              >
                <PanelLeftIcon />
                <span className="hidden sm:inline">{gt`Sidebar`}</span>
              </Button>
            }
            label={gt`Return to normal view (⌘⇧G)`}
            side="bottom"
          />

          <div className="h-4 w-px bg-border/80" />

          <div
            role="group"
            aria-label={gt`Grid layout`}
            className="flex items-center gap-0.5 rounded-md border border-border/70 bg-background/70 p-0.5"
          >
            {GRID_PRESET_ORDER.map((candidate) => (
              <button
                key={candidate}
                type="button"
                onClick={() => setPreset(candidate)}
                aria-pressed={preset === candidate}
                className={cn(
                  "rounded-xs px-1.5 py-0.5 font-mono text-2xs font-medium transition-colors",
                  preset === candidate
                    ? "bg-primary text-primary-foreground"
                    : "text-muted-foreground hover:bg-accent hover:text-foreground",
                )}
              >
                {presetLabel(candidate)}
              </button>
            ))}
          </div>
        </div>

        <div className="hidden min-w-0 items-center gap-2 font-mono text-2xs text-muted-foreground md:flex">
          <span className="inline-flex items-center gap-1.5">
            <TerminalIcon className="size-3.5 text-muted-foreground/80" />
            <span>
              {slots.length} {slots.length === 1 ? gt`pane` : gt`panes`}
            </span>
          </span>
          {workingCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-success/12 px-2 py-0.5 text-success-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-success" />
              {workingCount} {gt`running`}
            </span>
          ) : null}
          {attentionCount > 0 ? (
            <span className="inline-flex items-center gap-1 rounded-full bg-warning-surface px-2 py-0.5 text-warning-foreground">
              <span className="size-1.5 animate-pulse rounded-full bg-warning" />
              {attentionCount} {gt`needs input`}
            </span>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          <SharedTooltipTrigger
            render={
              <Button
                size="xs"
                variant="ghost"
                disabled={sortedThreads.length === 0}
                onClick={() =>
                  autoFillThreads(sortedThreads.map(threadShellToRef), { replaceAll: true })
                }
              >
                <RefreshCwIcon />
                <span className="hidden lg:inline">{gt`Auto-fill`}</span>
              </Button>
            }
            label={gt`Fill grid with active & recent threads`}
            side="bottom"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="xs"
                variant="outline"
                disabled={slots.length >= MAX_GRID_SLOTS}
                onClick={() => addSlot(null)}
              >
                <PlusIcon />
                <span className="hidden sm:inline">{gt`Pane`}</span>
              </Button>
            }
            label={gt`Add pane`}
            side="bottom"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={hidePaneComposers ? "secondary" : "ghost-muted"}
                aria-label={
                  hidePaneComposers
                    ? gt`Show per-pane chatboxes`
                    : gt`Hide per-pane chatboxes (Command Dock only)`
                }
                aria-pressed={hidePaneComposers}
                onClick={() => setHidePaneComposers(!hidePaneComposers)}
              >
                {hidePaneComposers ? <MessageSquareOffIcon /> : <MessageSquareIcon />}
              </Button>
            }
            label={
              hidePaneComposers
                ? gt`Chatboxes hidden: Terminal-only mode (⌘⇧C to show)`
                : gt`Hide per-pane chatboxes for maximum log space (⌘⇧C)`
            }
            side="bottom"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={density === "compact" ? "secondary" : "ghost-muted"}
                aria-label={
                  density === "compact"
                    ? gt`Switch to standard density`
                    : gt`Switch to compact density`
                }
                onClick={() => setDensity(density === "compact" ? "standard" : "compact")}
              >
                <Rows3Icon />
              </Button>
            }
            label={
              density === "compact"
                ? gt`Compact terminal density (click for standard)`
                : gt`Standard density (click for compact)`
            }
            side="bottom"
          />

          {activeZoomedSlotId !== null ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="secondary"
                  aria-label={gt`Restore grid`}
                  onClick={clearZoom}
                >
                  <Minimize2Icon />
                </Button>
              }
              label={gt`Restore grid (Esc)`}
              side="bottom"
            />
          ) : activeSlotId !== null ? (
            <SharedTooltipTrigger
              render={
                <Button
                  size="icon-xs"
                  variant="ghost-muted"
                  aria-label={gt`Zoom active pane`}
                  onClick={() => toggleZoomSlot(activeSlotId)}
                >
                  <Maximize2Icon />
                </Button>
              }
              label={gt`Zoom active pane (⌘⇧↵)`}
              side="bottom"
            />
          ) : null}

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant={drawerOpen ? "secondary" : "ghost-muted"}
                aria-label={gt`Browse all threads`}
                onClick={() => setDrawerOpen((prev) => !prev)}
              >
                <LayersIcon />
              </Button>
            }
            label={gt`Browse all threads`}
            side="bottom"
          />

          <SharedTooltipTrigger
            render={
              <Button
                size="icon-xs"
                variant="ghost-muted"
                aria-label={gt`Settings`}
                onClick={() => void navigate({ to: "/settings" })}
              >
                <SettingsIcon />
              </Button>
            }
            label={gt`Settings`}
            side="bottom"
          />
        </div>
      </header>

      {layout.mode === "tabs" ? (
        <div
          role="tablist"
          aria-label={gt`Grid panes`}
          className="flex shrink-0 items-center gap-1 overflow-x-auto border-b border-border/70 bg-muted/20 px-2 py-1"
        >
          {slots.map((slot, index) => {
            const shell = slot.threadRef
              ? (shellByKey.get(scopedThreadKey(slot.threadRef)) ?? null)
              : null;
            const status = shell ? classifyGridThreadStatus(shell) : null;
            const isSelected = slot.id === activeSlotId;
            return (
              <button
                key={slot.id}
                role="tab"
                type="button"
                aria-selected={isSelected}
                onClick={() => focusSlot(slot.id)}
                className={cn(
                  "flex max-w-44 shrink-0 items-center gap-1.5 rounded-md border px-2 py-1 font-mono text-2xs transition-colors",
                  isSelected
                    ? "border-primary/60 bg-background text-foreground shadow-xs"
                    : "border-transparent bg-transparent text-muted-foreground hover:bg-accent/50",
                )}
              >
                <span className="font-semibold tabular-nums">{index + 1}</span>
                {status ? (
                  <span
                    className={cn(
                      "size-1.5 shrink-0 rounded-full",
                      status.dotClass,
                      status.pulse && "animate-pulse",
                    )}
                  />
                ) : null}
                <span className="truncate">{shell ? shell.title || gt`Untitled` : gt`Empty`}</span>
              </button>
            );
          })}
        </div>
      ) : null}

      <main
        ref={canvasRef}
        className={cn(
          "grid min-h-0 flex-1 gap-1 bg-border/40 p-1",
          layout.scrollable && activeZoomedSlotId === null ? "overflow-y-auto" : "overflow-hidden",
        )}
        style={gridStyle}
      >
        {slots.map((slot, index) => {
          const isHidden =
            (activeZoomedSlotId !== null && slot.id !== activeZoomedSlotId) ||
            (layout.mode === "tabs" && slot.id !== activeSlotId);
          const isVoiceTarget = highlightedSlotIds.has(slot.id);

          if (isHidden) {
            return (
              <div key={slot.id} className="hidden">
                <ThreadGridPane
                  slotId={slot.id}
                  slotNumber={index + 1}
                  threadRef={slot.threadRef}
                  isFocused={false}
                  isZoomed={false}
                  isVoiceTarget={isVoiceTarget}
                  canRemoveSlot={slots.length > 1}
                  density={density}
                  hidePaneComposers={hidePaneComposers}
                />
              </div>
            );
          }

          return (
            <ThreadGridPane
              key={slot.id}
              slotId={slot.id}
              slotNumber={index + 1}
              threadRef={slot.threadRef}
              isFocused={slot.id === activeSlotId}
              isZoomed={slot.id === activeZoomedSlotId}
              isVoiceTarget={isVoiceTarget}
              canRemoveSlot={slots.length > 1}
              density={density}
              hidePaneComposers={hidePaneComposers}
            />
          );
        })}
      </main>

      <ThreadGridCommandDock
        slots={slots}
        activeSlotId={activeSlotId}
        shellByKey={shellByKey}
        projectByKey={projectByKey}
        primaryEnvironmentId={primaryEnvironmentId}
        onHighlightedSlotIdsChange={setHighlightedSlotIds}
      />

      <ThreadGridDrawer open={drawerOpen} onClose={() => setDrawerOpen(false)} />
    </div>
  );
}
