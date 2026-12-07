import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
} from "@t3tools/client-runtime/environment";
import type { EnvironmentProject } from "@t3tools/client-runtime/state/shell";
import { useGT } from "gt-react";
import { GitBranchIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useGridStore } from "../../gridStore";
import { cn } from "../../lib/utils";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { useEnvironments } from "../../state/environments";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  classifyGridThreadStatus,
  sortThreadsForGrid,
  threadShellKey,
  threadShellToRef,
} from "./gridThreads";

interface ThreadGridDrawerProps {
  readonly open: boolean;
  readonly onClose: () => void;
}

export function ThreadGridDrawer({ open, onClose }: ThreadGridDrawerProps) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const threads = useVisibleThreadShells(open);
  const projects = useProjects();
  const { environments } = useEnvironments();
  const slots = useGridStore((state) => state.slots);
  const openThreadInGrid = useGridStore((state) => state.openThreadInGrid);

  if (!open) return null;

  const multiEnvironment = environments.length > 1;
  const environmentLabelById = new Map<string, string>();
  for (const env of environments) {
    environmentLabelById.set(env.environmentId, env.label);
  }

  const projectByKey = new Map<string, EnvironmentProject>();
  for (const project of projects) {
    projectByKey.set(scopedProjectKey(scopeProjectRef(project.environmentId, project.id)), project);
  }

  const slotIndexByThreadKey = new Map<string, number>();
  for (let i = 0; i < slots.length; i += 1) {
    const ref = slots[i]?.threadRef;
    if (ref) {
      slotIndexByThreadKey.set(scopedThreadKey(ref), i + 1);
    }
  }

  const normalizedQuery = query.trim().toLowerCase();
  const sorted = sortThreadsForGrid(threads);
  const filtered = normalizedQuery
    ? sorted.filter((thread) => {
        const project = projectByKey.get(
          scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
        );
        const envLabel = environmentLabelById.get(thread.environmentId) ?? "";
        return `${thread.title} ${project?.title ?? ""} ${thread.branch ?? ""} ${envLabel}`
          .toLowerCase()
          .includes(normalizedQuery);
      })
    : sorted;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div role="presentation" onClick={onClose} className="flex-1 bg-black/35 backdrop-blur-xs" />
      <aside
        aria-label={gt`All threads`}
        className="flex h-full w-80 max-w-[85vw] flex-col border-l border-border bg-background shadow-2xl"
      >
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-border px-3">
          <span className="font-mono text-xs font-semibold text-foreground">
            {gt`Threads`} ({filtered.length})
          </span>
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Close`} onClick={onClose}>
            <XIcon />
          </Button>
        </div>

        <div className="border-b border-border/70 p-2">
          <Input
            size="compact"
            font="mono"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={gt`Filter threads across devices…`}
            aria-label={gt`Filter threads`}
          />
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-1.5">
          {filtered.length === 0 ? (
            <p className="p-4 text-center font-mono text-xs text-muted-foreground">
              {gt`No matching threads.`}
            </p>
          ) : (
            <div className="flex flex-col gap-0.5">
              {filtered.map((thread) => {
                const key = threadShellKey(thread);
                const status = classifyGridThreadStatus(thread);
                const project = projectByKey.get(
                  scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
                );
                const envLabel = environmentLabelById.get(thread.environmentId);
                const openInPane = slotIndexByThreadKey.get(key);

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => {
                      openThreadInGrid(threadShellToRef(thread));
                    }}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/70",
                      openInPane !== undefined && "bg-accent/40",
                    )}
                  >
                    <span
                      className={cn(
                        "size-2 shrink-0 rounded-full",
                        status.dotClass,
                        status.pulse && "animate-pulse",
                      )}
                    />
                    <div className="min-w-0 flex-1">
                      <div className="truncate font-medium text-foreground">
                        {thread.title || gt`Untitled thread`}
                      </div>
                      <div className="flex items-center gap-1.5 truncate font-mono text-3xs text-muted-foreground">
                        {project ? <span className="truncate">{project.title}</span> : null}
                        {thread.branch ? (
                          <span className="inline-flex items-center gap-0.5 truncate">
                            <GitBranchIcon className="size-2.5 shrink-0" />
                            <span className="truncate">{thread.branch}</span>
                          </span>
                        ) : null}
                        {multiEnvironment && envLabel ? (
                          <span className="shrink-0">@{envLabel}</span>
                        ) : null}
                      </div>
                    </div>
                    {openInPane !== undefined ? (
                      <span className="shrink-0 rounded bg-primary/15 px-1.5 py-0.5 font-mono text-3xs font-medium text-primary">
                        #{openInPane}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </aside>
    </div>
  );
}
