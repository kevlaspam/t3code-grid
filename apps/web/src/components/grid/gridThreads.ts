import { scopedThreadKey, scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import type { ScopedThreadRef } from "@t3tools/contracts";

export type GridThreadStateKind = "attention" | "working" | "error" | "idle";

export interface GridThreadStatusSummary {
  readonly kind: GridThreadStateKind;
  readonly dotClass: string;
  readonly pulse: boolean;
  readonly priority: number;
}

export function classifyGridThreadStatus(
  thread: Pick<
    EnvironmentThreadShell,
    | "hasPendingApprovals"
    | "hasPendingUserInput"
    | "pendingSubagentRequest"
    | "remoteWorking"
    | "runtime"
    | "blockedOnThreadWait"
    | "latestRun"
  >,
): GridThreadStatusSummary {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return {
      kind: "attention",
      dotClass: "bg-warning",
      pulse: true,
      priority: 0,
    };
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return {
      kind: "attention",
      dotClass: "bg-info",
      pulse: true,
      priority: 1,
    };
  }
  if (
    thread.remoteWorking ||
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
    thread.runtime?.status === "waiting" ||
    thread.runtime?.status === "preparing" ||
    thread.runtime?.status === "starting" ||
    thread.runtime?.status === "queued"
  ) {
    return {
      kind: "working",
      dotClass: "bg-success",
      pulse: true,
      priority: 2,
    };
  }
  if (thread.latestRun?.status === "failed") {
    return {
      kind: "error",
      dotClass: "bg-error",
      pulse: false,
      priority: 3,
    };
  }
  return {
    kind: "idle",
    dotClass: "bg-muted-foreground/45",
    pulse: false,
    priority: 4,
  };
}

function sortableTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

/**
 * Sorts visible threads for the terminal grid: threads needing approval/input first,
 * actively streaming/working threads next, then most recently updated threads.
 */
export function sortThreadsForGrid(
  threads: ReadonlyArray<EnvironmentThreadShell>,
): EnvironmentThreadShell[] {
  return [...threads]
    .filter((thread) => thread.archivedAt === null && thread.lineage.sideChat !== true)
    .toSorted((a, b) => {
      const statusA = classifyGridThreadStatus(a);
      const statusB = classifyGridThreadStatus(b);
      if (statusA.priority !== statusB.priority) {
        return statusA.priority - statusB.priority;
      }
      const timeB = sortableTimestamp(b.updatedAt) || sortableTimestamp(b.createdAt);
      const timeA = sortableTimestamp(a.updatedAt) || sortableTimestamp(a.createdAt);
      return timeB - timeA;
    });
}

export function threadShellToRef(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "id">,
): ScopedThreadRef {
  return scopeThreadRef(thread.environmentId, thread.id);
}

export function threadShellKey(
  thread: Pick<EnvironmentThreadShell, "environmentId" | "id">,
): string {
  return scopedThreadKey(threadShellToRef(thread));
}
