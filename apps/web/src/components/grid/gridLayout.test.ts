import { describe, expect, it } from "vite-plus/test";

import { resolveAdaptiveGridLayout } from "./gridLayout";

describe("resolveAdaptiveGridLayout", () => {
  it("switches to tabbed single-pane mode on narrow mobile viewports", () => {
    const layout = resolveAdaptiveGridLayout({
      preset: "3x2",
      slotCount: 6,
      containerWidth: 420,
      containerHeight: 800,
      density: "compact",
    });
    expect(layout.mode).toBe("tabs");
    expect(layout.columns).toBe(1);
    expect(layout.rows).toBe(1);
  });

  it("renders a true 3x2 grid on wide screens without outer scrolling", () => {
    const layout = resolveAdaptiveGridLayout({
      preset: "3x2",
      slotCount: 6,
      containerWidth: 1440,
      containerHeight: 900,
      density: "compact",
    });
    expect(layout).toEqual({
      mode: "grid",
      columns: 3,
      rows: 2,
      scrollable: false,
      minPaneHeight: 260,
    });
  });

  it("clamps columns on medium laptop widths so 6 panes wrap to 2x3 instead of crushing", () => {
    const layout = resolveAdaptiveGridLayout({
      preset: "3x2",
      slotCount: 6,
      containerWidth: 900,
      containerHeight: 720,
      density: "compact",
    });
    expect(layout.mode).toBe("grid");
    expect(layout.columns).toBe(2);
    expect(layout.rows).toBe(3);
    expect(layout.scrollable).toBe(true);
  });

  it("auto preset chooses 2x2 for 4 panes and 3x2 for 6 panes on desktop", () => {
    const four = resolveAdaptiveGridLayout({
      preset: "auto",
      slotCount: 4,
      containerWidth: 1440,
      containerHeight: 900,
      density: "standard",
    });
    expect(four.columns).toBe(2);
    expect(four.rows).toBe(2);

    const six = resolveAdaptiveGridLayout({
      preset: "auto",
      slotCount: 6,
      containerWidth: 1440,
      containerHeight: 900,
      density: "standard",
    });
    expect(six.columns).toBe(3);
    expect(six.rows).toBe(2);
  });
});
