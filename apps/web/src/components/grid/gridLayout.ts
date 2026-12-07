export type GridLayoutPreset = "auto" | "2x1" | "2x2" | "3x2" | "4x2" | "3x3";
export type GridDensity = "compact" | "standard";

export interface GridLayoutSpec {
  readonly mode: "grid" | "tabs";
  readonly columns: number;
  readonly rows: number;
  readonly scrollable: boolean;
  readonly minPaneHeight: number;
}

export const GRID_PRESET_TARGETS: Record<
  Exclude<GridLayoutPreset, "auto">,
  {
    readonly columns: number;
    readonly rows: number;
    readonly slotCount: number;
    readonly label: string;
  }
> = {
  "2x1": { columns: 2, rows: 1, slotCount: 2, label: "2×1" },
  "2x2": { columns: 2, rows: 2, slotCount: 4, label: "2×2" },
  "3x2": { columns: 3, rows: 2, slotCount: 6, label: "3×2" },
  "4x2": { columns: 4, rows: 2, slotCount: 8, label: "4×2" },
  "3x3": { columns: 3, rows: 3, slotCount: 9, label: "3×3" },
};

export const GRID_PRESET_ORDER: ReadonlyArray<GridLayoutPreset> = [
  "2x1",
  "2x2",
  "3x2",
  "4x2",
  "3x3",
  "auto",
];

const NARROW_TABS_BREAKPOINT_PX = 680;

function minPaneDimensions(density: GridDensity): {
  readonly width: number;
  readonly height: number;
} {
  return density === "compact" ? { width: 320, height: 260 } : { width: 360, height: 300 };
}

function desiredColumnsForAuto(slotCount: number, maxColumns: number): number {
  if (slotCount <= 1) return 1;
  if (slotCount === 2) return Math.min(2, maxColumns);
  if (slotCount === 3) return Math.min(maxColumns >= 3 ? 3 : 2, maxColumns);
  if (slotCount === 4) return Math.min(2, maxColumns);
  if (slotCount <= 6) return Math.min(3, maxColumns);
  if (slotCount <= 8) return Math.min(maxColumns >= 4 ? 4 : 3, maxColumns);
  return Math.min(3, maxColumns);
}

/**
 * Computes an adaptive grid specification for any viewport size so panes never crush into
 * unreadable slivers and narrow screens cleanly switch to a tmux-style tabbed pane switcher.
 */
export function resolveAdaptiveGridLayout(input: {
  readonly preset: GridLayoutPreset;
  readonly slotCount: number;
  readonly containerWidth: number;
  readonly containerHeight: number;
  readonly density: GridDensity;
}): GridLayoutSpec {
  const safeSlots = Math.max(1, input.slotCount);
  const { width: minPaneWidth, height: minPaneHeight } = minPaneDimensions(input.density);

  if (input.containerWidth > 0 && input.containerWidth < NARROW_TABS_BREAKPOINT_PX) {
    return {
      mode: "tabs",
      columns: 1,
      rows: 1,
      scrollable: false,
      minPaneHeight,
    };
  }

  const maxColumns =
    input.containerWidth > 0 ? Math.max(1, Math.floor(input.containerWidth / minPaneWidth)) : 4;

  const desiredColumns =
    input.preset === "auto"
      ? desiredColumnsForAuto(safeSlots, maxColumns)
      : Math.min(GRID_PRESET_TARGETS[input.preset].columns, safeSlots);

  const columns = Math.max(1, Math.min(desiredColumns, maxColumns));
  const rows = Math.max(1, Math.ceil(safeSlots / columns));

  const scrollable =
    input.containerHeight > 0 && rows > 1 && input.containerHeight / rows < minPaneHeight;

  return {
    mode: "grid",
    columns,
    rows,
    scrollable,
    minPaneHeight,
  };
}
