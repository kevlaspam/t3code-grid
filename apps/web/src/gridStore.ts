import { scopedThreadKey } from "@t3tools/client-runtime/environment";
import type { ScopedThreadRef } from "@t3tools/contracts";
import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";

import {
  GRID_PRESET_TARGETS,
  type GridDensity,
  type GridLayoutPreset,
} from "./components/grid/gridLayout";
import { resolveStorage } from "./lib/storage";

export const MAX_GRID_SLOTS = 12;

export interface GridPaneSlot {
  readonly id: string;
  readonly threadRef: ScopedThreadRef | null;
}

interface GridStoreState {
  readonly preset: GridLayoutPreset;
  readonly density: GridDensity;
  readonly hidePaneComposers: boolean;
  readonly voiceAutoSend: boolean;
  readonly voiceSpeakStatus: boolean;
  readonly voiceTarget: "focused" | "all";
  readonly slots: ReadonlyArray<GridPaneSlot>;
  readonly focusedSlotId: string | null;
  readonly zoomedSlotId: string | null;
  readonly initializedOnce: boolean;
  setPreset: (preset: GridLayoutPreset) => void;
  setDensity: (density: GridDensity) => void;
  setHidePaneComposers: (hide: boolean) => void;
  setVoiceAutoSend: (autoSend: boolean) => void;
  setVoiceSpeakStatus: (speak: boolean) => void;
  setVoiceTarget: (target: "focused" | "all") => void;
  assignThread: (slotId: string, threadRef: ScopedThreadRef) => void;
  clearSlot: (slotId: string) => void;
  addSlot: (threadRef?: ScopedThreadRef | null) => string | null;
  removeSlot: (slotId: string) => void;
  swapSlots: (sourceSlotId: string, targetSlotId: string) => void;
  focusSlot: (slotId: string | null) => void;
  toggleZoomSlot: (slotId: string) => void;
  clearZoom: () => void;
  openThreadInGrid: (threadRef: ScopedThreadRef) => void;
  autoFillThreads: (
    refs: ReadonlyArray<ScopedThreadRef>,
    options?: { readonly replaceAll?: boolean },
  ) => void;
  markInitialized: () => void;
}

let slotCounter = 0;

function createSlotId(): string {
  slotCounter += 1;
  return `grid-slot-${Date.now().toString(36)}-${slotCounter.toString(36)}`;
}

function createEmptySlots(count: number): GridPaneSlot[] {
  return Array.from({ length: count }, () => ({
    id: createSlotId(),
    threadRef: null,
  }));
}

function sameThreadRef(a: ScopedThreadRef | null, b: ScopedThreadRef | null): boolean {
  if (a === null || b === null) return false;
  return a.environmentId === b.environmentId && a.threadId === b.threadId;
}

function adjustSlotsForPreset(
  currentSlots: ReadonlyArray<GridPaneSlot>,
  preset: GridLayoutPreset,
): GridPaneSlot[] {
  if (preset === "auto") {
    return currentSlots.length > 0 ? [...currentSlots] : createEmptySlots(4);
  }
  const targetCount = GRID_PRESET_TARGETS[preset].slotCount;
  if (currentSlots.length === targetCount) {
    return [...currentSlots];
  }
  if (currentSlots.length < targetCount) {
    return [...currentSlots, ...createEmptySlots(targetCount - currentSlots.length)];
  }
  // Shrink toward targetCount by dropping empty trailing slots first; preserve occupied threads.
  const next = [...currentSlots];
  for (let i = next.length - 1; i >= 0 && next.length > targetCount; i -= 1) {
    if (next[i]?.threadRef === null) {
      next.splice(i, 1);
    }
  }
  return next;
}

const initialSlots = createEmptySlots(4);

export const useGridStore = create<GridStoreState>()(
  persist(
    (set, get) => ({
      preset: "2x2",
      density: "compact",
      hidePaneComposers: false,
      voiceAutoSend: true,
      voiceSpeakStatus: true,
      voiceTarget: "focused",
      slots: initialSlots,
      focusedSlotId: initialSlots[0]?.id ?? null,
      zoomedSlotId: null,
      initializedOnce: false,

      setPreset: (preset) =>
        set((state) => {
          const slots = adjustSlotsForPreset(state.slots, preset);
          const focusedStillPresent = slots.some((slot) => slot.id === state.focusedSlotId);
          const zoomedStillPresent = slots.some((slot) => slot.id === state.zoomedSlotId);
          return {
            preset,
            slots,
            focusedSlotId: focusedStillPresent ? state.focusedSlotId : (slots[0]?.id ?? null),
            zoomedSlotId: zoomedStillPresent ? state.zoomedSlotId : null,
          };
        }),

      setDensity: (density) => set({ density }),
      setHidePaneComposers: (hidePaneComposers) => set({ hidePaneComposers }),
      setVoiceAutoSend: (voiceAutoSend) => set({ voiceAutoSend }),
      setVoiceSpeakStatus: (voiceSpeakStatus) => set({ voiceSpeakStatus }),
      setVoiceTarget: (voiceTarget) => set({ voiceTarget }),

      assignThread: (slotId, threadRef) =>
        set((state) => {
          const targetIndex = state.slots.findIndex((slot) => slot.id === slotId);
          if (targetIndex === -1) return state;
          const existingIndex = state.slots.findIndex((slot) =>
            sameThreadRef(slot.threadRef, threadRef),
          );
          const next = [...state.slots];
          if (existingIndex !== -1 && existingIndex !== targetIndex) {
            const targetPrevious = next[targetIndex]?.threadRef ?? null;
            next[existingIndex] = {
              id: next[existingIndex]!.id,
              threadRef: targetPrevious,
            };
          }
          next[targetIndex] = {
            id: next[targetIndex]!.id,
            threadRef,
          };
          return {
            slots: next,
            focusedSlotId: slotId,
            initializedOnce: true,
          };
        }),

      clearSlot: (slotId) =>
        set((state) => ({
          slots: state.slots.map((slot) =>
            slot.id === slotId ? { id: slot.id, threadRef: null } : slot,
          ),
          zoomedSlotId: state.zoomedSlotId === slotId ? null : state.zoomedSlotId,
        })),

      addSlot: (threadRef = null) => {
        const state = get();
        if (state.slots.length >= MAX_GRID_SLOTS) return null;
        if (threadRef !== null) {
          const existing = state.slots.find((slot) => sameThreadRef(slot.threadRef, threadRef));
          if (existing) {
            set({ focusedSlotId: existing.id });
            return existing.id;
          }
        }
        const id = createSlotId();
        set({
          slots: [...state.slots, { id, threadRef }],
          focusedSlotId: id,
          zoomedSlotId: null,
          initializedOnce: true,
        });
        return id;
      },

      removeSlot: (slotId) =>
        set((state) => {
          if (state.slots.length <= 1) {
            return {
              slots: [{ id: state.slots[0]!.id, threadRef: null }],
              focusedSlotId: state.slots[0]!.id,
              zoomedSlotId: null,
            };
          }
          const removedIndex = state.slots.findIndex((slot) => slot.id === slotId);
          if (removedIndex === -1) return state;
          const next = state.slots.filter((slot) => slot.id !== slotId);
          const fallbackIndex = Math.min(removedIndex, next.length - 1);
          return {
            slots: next,
            focusedSlotId:
              state.focusedSlotId === slotId
                ? (next[fallbackIndex]?.id ?? null)
                : state.focusedSlotId,
            zoomedSlotId: state.zoomedSlotId === slotId ? null : state.zoomedSlotId,
          };
        }),

      swapSlots: (sourceSlotId, targetSlotId) =>
        set((state) => {
          if (sourceSlotId === targetSlotId) return state;
          const sourceIndex = state.slots.findIndex((slot) => slot.id === sourceSlotId);
          const targetIndex = state.slots.findIndex((slot) => slot.id === targetSlotId);
          if (sourceIndex === -1 || targetIndex === -1) return state;
          const next = [...state.slots];
          const sourceSlot = next[sourceIndex]!;
          const targetSlot = next[targetIndex]!;
          next[sourceIndex] = targetSlot;
          next[targetIndex] = sourceSlot;
          return { slots: next };
        }),

      focusSlot: (slotId) => set({ focusedSlotId: slotId }),

      toggleZoomSlot: (slotId) =>
        set((state) => ({
          zoomedSlotId: state.zoomedSlotId === slotId ? null : slotId,
          focusedSlotId: slotId,
        })),

      clearZoom: () => set({ zoomedSlotId: null }),

      openThreadInGrid: (threadRef) =>
        set((state) => {
          const existing = state.slots.find((slot) => sameThreadRef(slot.threadRef, threadRef));
          if (existing) {
            return { focusedSlotId: existing.id, zoomedSlotId: null };
          }
          const emptyIndex = state.slots.findIndex((slot) => slot.threadRef === null);
          if (emptyIndex !== -1) {
            const next = [...state.slots];
            const target = next[emptyIndex]!;
            next[emptyIndex] = { id: target.id, threadRef };
            return {
              slots: next,
              focusedSlotId: target.id,
              zoomedSlotId: null,
              initializedOnce: true,
            };
          }
          if (state.slots.length < MAX_GRID_SLOTS) {
            const id = createSlotId();
            return {
              slots: [...state.slots, { id, threadRef }],
              focusedSlotId: id,
              zoomedSlotId: null,
              initializedOnce: true,
            };
          }
          // Replace the focused slot when at capacity.
          const replaceIndex = Math.max(
            0,
            state.slots.findIndex((slot) => slot.id === state.focusedSlotId),
          );
          const next = [...state.slots];
          const target = next[replaceIndex]!;
          next[replaceIndex] = { id: target.id, threadRef };
          return {
            slots: next,
            focusedSlotId: target.id,
            zoomedSlotId: null,
            initializedOnce: true,
          };
        }),

      autoFillThreads: (refs, options) =>
        set((state) => {
          const replaceAll = options?.replaceAll ?? false;
          const usedKeys = new Set<string>();
          if (!replaceAll) {
            for (const slot of state.slots) {
              if (slot.threadRef) {
                usedKeys.add(scopedThreadKey(slot.threadRef));
              }
            }
          }
          const queue = refs.filter((ref) => {
            const key = scopedThreadKey(ref);
            if (usedKeys.has(key)) return false;
            usedKeys.add(key);
            return true;
          });
          let queueIndex = 0;
          const nextSlots = state.slots.map((slot) => {
            if (!replaceAll && slot.threadRef !== null) {
              return slot;
            }
            const nextRef = queue[queueIndex] ?? null;
            if (nextRef !== null) queueIndex += 1;
            return {
              id: slot.id,
              threadRef: nextRef,
            };
          });
          return {
            slots: nextSlots,
            focusedSlotId:
              state.focusedSlotId ??
              nextSlots.find((slot) => slot.threadRef !== null)?.id ??
              nextSlots[0]?.id ??
              null,
            zoomedSlotId: null,
            initializedOnce: true,
          };
        }),

      markInitialized: () => set({ initializedOnce: true }),
    }),
    {
      name: "t3code:thread-grid:v1",
      version: 1,
      storage: createJSONStorage(() =>
        resolveStorage(typeof window !== "undefined" ? window.localStorage : undefined),
      ),
      partialize: (state) => ({
        preset: state.preset,
        density: state.density,
        hidePaneComposers: state.hidePaneComposers,
        voiceAutoSend: state.voiceAutoSend,
        voiceSpeakStatus: state.voiceSpeakStatus,
        voiceTarget: state.voiceTarget,
        slots: state.slots,
        focusedSlotId: state.focusedSlotId,
        initializedOnce: state.initializedOnce,
      }),
    },
  ),
);
