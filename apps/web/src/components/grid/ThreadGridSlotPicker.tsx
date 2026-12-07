import {
  scopedProjectKey,
  scopedThreadKey,
  scopeProjectRef,
  scopeThreadRef,
} from "@t3tools/client-runtime/environment";
import type {
  EnvironmentProject,
  EnvironmentThreadShell,
} from "@t3tools/client-runtime/state/shell";
import { DEFAULT_SERVER_SETTINGS, type ScopedThreadRef } from "@t3tools/contracts";
import { AsyncResult } from "effect/reactivity";
import { useGT } from "gt-react";
import { FolderIcon, GitBranchIcon, PlusIcon, SearchIcon, TerminalIcon, XIcon } from "lucide-react";
import { useState } from "react";

import { useGridStore } from "../../gridStore";
import { cn, newThreadId } from "../../lib/utils";
import { resolveProjectDefaultProviderModelSelection } from "../../providerInstances";
import { appAtomRegistry } from "../../rpc/atomRegistry";
import { useProjects, useVisibleThreadShells } from "../../state/entities";
import { readEnvironmentProviders, useEnvironments } from "../../state/environments";
import { environmentServerConfigsAtom } from "../../state/server";
import { threadEnvironment } from "../../state/threads";
import { useOrchestrationCommand } from "../../state/use-orchestration-command";
import { Button } from "../ui/button";
import { Input } from "../ui/input";
import {
  classifyGridThreadStatus,
  sortThreadsForGrid,
  threadShellKey,
  threadShellToRef,
} from "./gridThreads";

interface ThreadGridSlotPickerProps {
  readonly slotId: string;
  readonly slotNumber: number;
  readonly currentThreadRef: ScopedThreadRef | null;
  readonly onCancel?: (() => void) | undefined;
}

export function ThreadGridSlotPicker({
  slotId,
  slotNumber,
  currentThreadRef,
  onCancel,
}: ThreadGridSlotPickerProps) {
  const gt = useGT();
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState<"threads" | "new-thread">("threads");
  const [creatingProjectKey, setCreatingProjectKey] = useState<string | null>(null);
  const [createError, setCreateError] = useState<string | null>(null);

  const threads = useVisibleThreadShells();
  const projects = useProjects();
  const { environments } = useEnvironments();
  const slots = useGridStore((state) => state.slots);
  const assignThread = useGridStore((state) => state.assignThread);
  const createThreadCommand = useOrchestrationCommand(threadEnvironment.create, {
    reportFailure: false,
  });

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
  const sortedThreads = sortThreadsForGrid(threads);
  const filteredThreads = normalizedQuery
    ? sortedThreads.filter((thread) => {
        const project = projectByKey.get(
          scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
        );
        const envLabel = environmentLabelById.get(thread.environmentId) ?? "";
        const haystack = [thread.title, project?.title ?? "", thread.branch ?? "", envLabel]
          .join(" ")
          .toLowerCase();
        return haystack.includes(normalizedQuery);
      })
    : sortedThreads;

  const filteredProjects = normalizedQuery
    ? projects.filter((project) => {
        const envLabel = environmentLabelById.get(project.environmentId) ?? "";
        return `${project.title} ${project.workspaceRoot} ${envLabel}`
          .toLowerCase()
          .includes(normalizedQuery);
      })
    : projects;

  const handleSelectThread = (thread: EnvironmentThreadShell) => {
    assignThread(slotId, threadShellToRef(thread));
    onCancel?.();
  };

  const handleCreateInProject = async (project: EnvironmentProject) => {
    const projectKey = scopedProjectKey(scopeProjectRef(project.environmentId, project.id));
    if (creatingProjectKey !== null) return;
    setCreateError(null);

    const providers = readEnvironmentProviders(project.environmentId) ?? [];
    const serverConfig = appAtomRegistry
      .get(environmentServerConfigsAtom)
      .get(project.environmentId);
    const modelSelection = resolveProjectDefaultProviderModelSelection(
      providers,
      serverConfig?.settings ?? DEFAULT_SERVER_SETTINGS,
      project.id,
    );
    if (modelSelection === null) {
      setCreateError(gt`No ready provider found for this environment.`);
      return;
    }

    setCreatingProjectKey(projectKey);
    const threadId = newThreadId();
    const result = await createThreadCommand({
      environmentId: project.environmentId,
      input: {
        threadId,
        projectId: project.id,
        title: gt`New thread`,
        modelSelection,
        runtimeMode: "full-access",
        interactionMode: "default",
        branch: null,
        worktreePath: null,
      },
    });
    setCreatingProjectKey(null);
    if (!AsyncResult.isSuccess(result)) {
      setCreateError(gt`Could not create thread.`);
      return;
    }
    assignThread(slotId, scopeThreadRef(project.environmentId, threadId));
    onCancel?.();
  };

  const currentKey = currentThreadRef ? scopedThreadKey(currentThreadRef) : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col bg-background/95 p-3">
      <div className="mb-2 flex items-center gap-1.5">
        <div className="flex min-w-0 flex-1 items-center gap-1.5">
          <SearchIcon className="size-3.5 shrink-0 text-muted-foreground" />
          <Input
            size="compact"
            font="mono"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.currentTarget.value)}
            placeholder={
              mode === "threads"
                ? gt`Pick thread for pane ${slotNumber}…`
                : gt`Pick project to start a thread…`
            }
            aria-label={gt`Filter threads`}
            className="min-w-0 flex-1"
          />
        </div>
        <Button
          size="xs"
          variant={mode === "new-thread" ? "secondary" : "outline"}
          onClick={() => {
            setCreateError(null);
            setMode(mode === "threads" ? "new-thread" : "threads");
          }}
        >
          <PlusIcon />
          {mode === "threads" ? gt`New` : gt`Threads`}
        </Button>
        {onCancel ? (
          <Button size="icon-xs" variant="ghost-muted" aria-label={gt`Cancel`} onClick={onCancel}>
            <XIcon />
          </Button>
        ) : null}
      </div>

      {createError ? (
        <p className="mb-2 rounded-md border border-destructive/30 bg-destructive/10 px-2.5 py-1.5 text-xs text-destructive">
          {createError}
        </p>
      ) : null}

      <div className="min-h-0 flex-1 overflow-y-auto">
        {mode === "threads" ? (
          filteredThreads.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 py-8 text-center">
              <TerminalIcon className="size-6 text-muted-foreground/50" />
              <p className="font-mono text-xs text-muted-foreground">
                {normalizedQuery ? gt`No matching threads.` : gt`No threads yet.`}
              </p>
              {projects.length > 0 ? (
                <Button size="xs" variant="outline" onClick={() => setMode("new-thread")}>
                  <PlusIcon />
                  {gt`Start new thread`}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="flex flex-col gap-0.5">
              {filteredThreads.slice(0, 60).map((thread) => {
                const key = threadShellKey(thread);
                const status = classifyGridThreadStatus(thread);
                const project = projectByKey.get(
                  scopedProjectKey(scopeProjectRef(thread.environmentId, thread.projectId)),
                );
                const envLabel = environmentLabelById.get(thread.environmentId);
                const openInPane = slotIndexByThreadKey.get(key);
                const isCurrent = key === currentKey;

                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleSelectThread(thread)}
                    className={cn(
                      "flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/70 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring",
                      isCurrent && "bg-accent/60",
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
                          <span className="shrink-0 text-muted-foreground/75">@{envLabel}</span>
                        ) : null}
                      </div>
                    </div>
                    {openInPane !== undefined ? (
                      <span className="shrink-0 rounded bg-muted px-1.5 py-0.5 font-mono text-3xs text-muted-foreground">
                        #{openInPane}
                      </span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          )
        ) : filteredProjects.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-1.5 py-8 text-center">
            <FolderIcon className="size-6 text-muted-foreground/50" />
            <p className="font-mono text-xs text-muted-foreground">{gt`No projects found.`}</p>
          </div>
        ) : (
          <div className="flex flex-col gap-0.5">
            {filteredProjects.map((project) => {
              const projectKey = scopedProjectKey(
                scopeProjectRef(project.environmentId, project.id),
              );
              const envLabel = environmentLabelById.get(project.environmentId);
              const isCreating = creatingProjectKey === projectKey;
              return (
                <button
                  key={projectKey}
                  type="button"
                  disabled={creatingProjectKey !== null}
                  onClick={() => void handleCreateInProject(project)}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs transition-colors hover:bg-accent/70 disabled:opacity-50"
                >
                  <FolderIcon className="size-3.5 shrink-0 text-muted-foreground" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-medium text-foreground">
                      {isCreating ? gt`Starting…` : project.title}
                    </div>
                    <div className="flex items-center gap-1.5 truncate font-mono text-3xs text-muted-foreground">
                      <span className="truncate">{project.workspaceRoot}</span>
                      {multiEnvironment && envLabel ? (
                        <span className="shrink-0">@{envLabel}</span>
                      ) : null}
                    </div>
                  </div>
                  <PlusIcon className="size-3.5 shrink-0 text-muted-foreground" />
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
