import { useAtomValue } from "@effect/atom-react";
import { scopeThreadRef } from "@t3tools/client-runtime/environment";
import type { EnvironmentThreadShell } from "@t3tools/client-runtime/state/shell";
import { MessageId, type RuntimeRequestId } from "@t3tools/contracts";
import { StackActions, useNavigation } from "@react-navigation/native";
import { useGT } from "gt-react-native";
import { useMemo, useRef, useState } from "react";
import {
  KeyboardAvoidingView,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  View,
} from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { AppText as Text, AppTextInput } from "../../components/ui/AppText";
import { ScreenContent } from "../../components/ui/ScreenContent";
import { uuidv4 } from "../../lib/uuid";
import { NativeStackScreenOptions } from "../../native/StackHeader";
import { appAtomRegistry } from "../../state/atom-registry";
import { useProjects } from "../../state/entities";
import {
  environmentThreadDetails,
  steadyNavigationThreadShellsAtom,
  threadEnvironment,
} from "../../state/threads";
import { useAtomCommand } from "../../state/use-atom-command";
import { useVoiceInputController } from "../voice-input/useVoiceInputController";
import { parseMobileGridVoiceCommand, type MobileGridSlotSummary } from "./mobileVoiceRouter";

type MobileAgentStatusKind = "attention" | "working" | "error" | "idle";
type MobileAgentBadgeKey = "approval" | "input" | "running" | "failed" | "idle";

function classifyMobileAgentStatus(thread: EnvironmentThreadShell): {
  readonly kind: MobileAgentStatusKind;
  readonly badgeKey: MobileAgentBadgeKey;
  readonly priority: number;
  readonly dotClass: string;
} {
  if (thread.hasPendingApprovals || thread.pendingSubagentRequest === "approval") {
    return { kind: "attention", badgeKey: "approval", priority: 0, dotClass: "bg-amber-500" };
  }
  if (thread.hasPendingUserInput || thread.pendingSubagentRequest === "user_input") {
    return { kind: "attention", badgeKey: "input", priority: 1, dotClass: "bg-sky-500" };
  }
  if (
    thread.remoteWorking ||
    (thread.runtime?.status === "running" && thread.blockedOnThreadWait !== true) ||
    thread.runtime?.status === "waiting" ||
    thread.runtime?.status === "preparing" ||
    thread.runtime?.status === "starting" ||
    thread.runtime?.status === "queued"
  ) {
    return { kind: "working", badgeKey: "running", priority: 2, dotClass: "bg-emerald-500" };
  }
  if (thread.latestRun?.status === "failed") {
    return { kind: "error", badgeKey: "failed", priority: 3, dotClass: "bg-red-500" };
  }
  return { kind: "idle", badgeKey: "idle", priority: 4, dotClass: "bg-muted-foreground/45" };
}

function sortableTimestamp(value: string | null | undefined): number {
  if (!value) return 0;
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? 0 : parsed;
}

const MAX_MOBILE_GRID_AGENTS = 12;

export function GridCockpitScreen() {
  const gt = useGT();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const isTwoColumn = width >= 680;

  const badgeLabel = (key: MobileAgentBadgeKey): string => {
    switch (key) {
      case "approval":
        return gt`Approval needed`;
      case "input":
        return gt`Input needed`;
      case "running":
        return gt`Running`;
      case "failed":
        return gt`Failed`;
      case "idle":
        return gt`Idle`;
    }
  };

  const allThreads = useAtomValue(steadyNavigationThreadShellsAtom);
  const projects = useProjects();

  const [commandText, setCommandText] = useState("");
  const [selection, setSelection] = useState({ start: 0, end: 0 });
  const [selectedSlots, setSelectedSlots] = useState<ReadonlyArray<number>>([]);
  const [broadcastAll, setBroadcastAll] = useState(true);
  const [autoSendVoice, setAutoSendVoice] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const startTurn = useAtomCommand(threadEnvironment.startTurn, { reportFailure: false });
  const interruptTurn = useAtomCommand(threadEnvironment.interruptTurn, { reportFailure: false });
  const respondToApproval = useAtomCommand(threadEnvironment.respondToApproval, {
    reportFailure: false,
  });

  const projectByKey = useMemo(() => {
    const map = new Map<string, string>();
    for (const project of projects) {
      map.set(`${project.environmentId}:${project.id}`, project.title);
    }
    return map;
  }, [projects]);

  const activeAgents = useMemo(() => {
    const filtered = allThreads.filter(
      (thread) => thread.archivedAt === null && thread.lineage.sideChat !== true,
    );
    filtered.sort((a, b) => {
      const statusA = classifyMobileAgentStatus(a);
      const statusB = classifyMobileAgentStatus(b);
      if (statusA.priority !== statusB.priority) return statusA.priority - statusB.priority;
      const timeB = sortableTimestamp(b.updatedAt) || sortableTimestamp(b.createdAt);
      const timeA = sortableTimestamp(a.updatedAt) || sortableTimestamp(a.createdAt);
      return timeB - timeA;
    });
    return filtered.slice(0, MAX_MOBILE_GRID_AGENTS);
  }, [allThreads]);

  const slotSummaries = useMemo<ReadonlyArray<MobileGridSlotSummary>>(
    () =>
      activeAgents.map((thread, index) => ({
        slotNumber: index + 1,
        title: thread.title,
        projectTitle: projectByKey.get(`${thread.environmentId}:${thread.projectId}`) ?? null,
      })),
    [activeAgents, projectByKey],
  );

  let workingCount = 0;
  let approvalCount = 0;
  for (const agent of activeAgents) {
    if (agent.hasPendingApprovals) approvalCount += 1;
    if (classifyMobileAgentStatus(agent).kind === "working") workingCount += 1;
  }

  const showToast = (message: string) => {
    setFeedback(message);
    if (feedbackTimerRef.current !== null) {
      clearTimeout(feedbackTimerRef.current);
    }
    feedbackTimerRef.current = setTimeout(() => {
      setFeedback(null);
      feedbackTimerRef.current = null;
    }, 3500);
  };

  const resolveTargets = (
    target:
      | { readonly mode: "default" }
      | { readonly mode: "all" }
      | { readonly mode: "slots"; readonly slotNumbers: ReadonlyArray<number> },
  ): Array<{ readonly slotNumber: number; readonly thread: EnvironmentThreadShell }> => {
    const indexed = activeAgents.map((thread, idx) => ({ slotNumber: idx + 1, thread }));
    if (target.mode === "all") return indexed;
    if (target.mode === "slots") {
      const wanted = new Set(target.slotNumbers);
      return indexed.filter((item) => wanted.has(item.slotNumber));
    }
    if (selectedSlots.length > 0) {
      const picked = new Set(selectedSlots);
      return indexed.filter((item) => picked.has(item.slotNumber));
    }
    if (broadcastAll) return indexed;
    return indexed.slice(0, 1);
  };

  const openAgentThread = (thread: EnvironmentThreadShell) => {
    navigation.dispatch(
      StackActions.push("Thread", {
        environmentId: String(thread.environmentId),
        threadId: String(thread.id),
      }),
    );
  };

  const approveThreads = async (
    targets: ReadonlyArray<{
      readonly slotNumber: number;
      readonly thread: EnvironmentThreadShell;
    }>,
  ) => {
    const jobs: Array<{
      readonly slotNumber: number;
      readonly thread: EnvironmentThreadShell;
      readonly requestId: RuntimeRequestId;
    }> = [];
    for (const item of targets) {
      const ref = scopeThreadRef(item.thread.environmentId, item.thread.id);
      const pending = appAtomRegistry.get(environmentThreadDetails.pendingRequestsAtom(ref));
      if (!pending) continue;
      for (const approval of pending.approvals) {
        if (approval.responseCapability === "live") {
          jobs.push({
            slotNumber: item.slotNumber,
            thread: item.thread,
            requestId: approval.requestId,
          });
        }
      }
    }
    if (jobs.length === 0) {
      showToast(gt`No live approvals pending`);
      return;
    }
    setBusy(true);
    await Promise.allSettled(
      jobs.map((job) =>
        respondToApproval({
          environmentId: job.thread.environmentId,
          input: {
            threadId: job.thread.id,
            requestId: job.requestId,
            decision: "accept",
          },
        }),
      ),
    );
    const slots = [...new Set(jobs.map((j) => j.slotNumber))].sort((a, b) => a - b);
    showToast(
      slots.length === 1
        ? `${gt`Approved agent`} #${slots[0]!}`
        : `${gt`Approved`} ${slots.length} ${gt`agents`} (${slots.join(", ")})`,
    );
    setBusy(false);
  };

  const stopThreads = async (
    targets: ReadonlyArray<{
      readonly slotNumber: number;
      readonly thread: EnvironmentThreadShell;
    }>,
  ) => {
    if (targets.length === 0) return;
    setBusy(true);
    await Promise.allSettled(
      targets.map((item) =>
        interruptTurn({
          environmentId: item.thread.environmentId,
          input: { threadId: item.thread.id },
        }),
      ),
    );
    showToast(
      targets.length === 1
        ? `${gt`Stopped agent`} #${targets[0]!.slotNumber}`
        : `${gt`Stopped`} ${targets.length} ${gt`agents`}`,
    );
    setBusy(false);
  };

  const executeVoiceOrOmniCommand = async (raw: string) => {
    const trimmed = raw.trim();
    if (!trimmed) return;
    const parsed = parseMobileGridVoiceCommand(trimmed, slotSummaries);
    if (!parsed) return;

    if (parsed.kind === "status") {
      showToast(
        `${activeAgents.length} active · ${workingCount} running · ${approvalCount} approvals`,
      );
      return;
    }

    if (parsed.kind === "open") {
      const target = activeAgents[parsed.slotNumber - 1];
      if (!target) {
        showToast(`${gt`No agent`} #${parsed.slotNumber}`);
        return;
      }
      openAgentThread(target);
      return;
    }

    if (parsed.kind === "approve") {
      await approveThreads(resolveTargets(parsed.target));
      return;
    }

    if (parsed.kind === "stop") {
      await stopThreads(resolveTargets(parsed.target));
      return;
    }

    const targets = resolveTargets(parsed.target);
    if (targets.length === 0) {
      showToast(gt`No active agents match target`);
      return;
    }
    setBusy(true);
    const createdAt = new Date().toISOString();
    const results = await Promise.allSettled(
      targets.map((item) =>
        startTurn({
          environmentId: item.thread.environmentId,
          input: {
            threadId: item.thread.id,
            message: {
              messageId: MessageId.make(uuidv4()),
              role: "user",
              text: parsed.text,
              attachments: [],
            },
            runtimeMode: item.thread.runtimeMode,
            interactionMode: item.thread.interactionMode,
            createdAt,
          },
        }),
      ),
    );
    const succeeded = results.filter(
      (result) => result.status === "fulfilled" && result.value._tag === "Success",
    ).length;
    const nums = targets.map((t) => t.slotNumber).join(", ");
    showToast(
      targets.length === 1
        ? `${gt`Sent to agent`} #${nums}`
        : `${gt`Broadcast to`} ${succeeded}/${targets.length} (${nums})`,
    );
    setBusy(false);
  };

  const voice = useVoiceInputController({
    ownerKey: "mobile-grid-cockpit",
    label: gt`Grid Voice Command`,
    readDraftMessage: () => commandText,
    selection,
    onChangeDraftMessage: (nextText) => {
      if (autoSendVoice && nextText.trim()) {
        setCommandText("");
        void executeVoiceOrOmniCommand(nextText);
      } else {
        setCommandText(nextText);
      }
    },
    onChangeSelection: setSelection,
  });

  const isRecording = voice.state.phase === "recording" || voice.state.phase === "transcribing";

  const toggleSlotSelection = (slotNumber: number) => {
    setBroadcastAll(false);
    setSelectedSlots((prev) =>
      prev.includes(slotNumber)
        ? prev.filter((item) => item !== slotNumber)
        : [...prev, slotNumber].sort((a, b) => a - b),
    );
  };

  const targetSummary =
    selectedSlots.length > 0
      ? `#${selectedSlots.join(",")}`
      : broadcastAll
        ? `${gt`ALL`} (${activeAgents.length})`
        : "#1";

  return (
    <ScreenContent surface="screen">
      <NativeStackScreenOptions
        optionsVersion={[gt`Grid Cockpit`]}
        options={{ title: gt`Grid Cockpit` }}
      />
      <KeyboardAvoidingView
        className="flex-1 bg-background"
        behavior={Platform.OS === "ios" ? "padding" : "height"}
        keyboardVerticalOffset={Platform.OS === "ios" ? 88 : 0}
      >
        {/* Fleet Telemetry + Global Actions Bar */}
        <View className="flex-row items-center justify-between border-b border-border/70 bg-card/70 px-3 py-2">
          <View className="flex-row items-center gap-2">
            <Text className="font-mono text-xs font-semibold text-foreground">
              {activeAgents.length} {activeAgents.length === 1 ? gt`agent` : gt`agents`}
            </Text>
            {workingCount > 0 ? (
              <View className="flex-row items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5">
                <View className="size-1.5 rounded-full bg-emerald-500" />
                <Text className="font-mono text-[11px] font-medium text-emerald-500">
                  {workingCount} {gt`running`}
                </Text>
              </View>
            ) : null}
            {approvalCount > 0 ? (
              <View className="flex-row items-center gap-1 rounded-full bg-amber-500/15 px-2 py-0.5">
                <View className="size-1.5 rounded-full bg-amber-500" />
                <Text className="font-mono text-[11px] font-medium text-amber-500">
                  {approvalCount} {gt`approval`}
                </Text>
              </View>
            ) : null}
          </View>

          <View className="flex-row items-center gap-1.5">
            {approvalCount > 0 ? (
              <Pressable
                disabled={busy}
                onPress={() => void approveThreads(resolveTargets({ mode: "all" }))}
                className="rounded-md bg-amber-500 px-2.5 py-1 active:opacity-80"
              >
                <Text className="font-mono text-[11px] font-bold text-black">
                  {gt`Approve All`} ({approvalCount})
                </Text>
              </Pressable>
            ) : null}
            {workingCount > 0 ? (
              <Pressable
                disabled={busy}
                onPress={() => void stopThreads(resolveTargets({ mode: "all" }))}
                className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 active:opacity-80"
              >
                <Text className="font-mono text-[11px] font-semibold text-red-500">
                  {gt`Stop All`}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>

        {/* Adaptive Multi-Agent Live Grid */}
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 10, paddingBottom: 16 }}
          keyboardDismissMode="interactive"
          keyboardShouldPersistTaps="handled"
        >
          {activeAgents.length === 0 ? (
            <View className="items-center justify-center py-16">
              <Text className="font-mono text-sm font-semibold text-foreground">
                {gt`No active agents`}
              </Text>
              <Text className="mt-1 text-center text-xs text-muted-foreground">
                {gt`Start a thread on any connected machine and it will appear live in Grid Cockpit.`}
              </Text>
            </View>
          ) : (
            <View className="flex-row flex-wrap gap-2">
              {activeAgents.map((agent, index) => {
                const slotNumber = index + 1;
                const status = classifyMobileAgentStatus(agent);
                const projectTitle =
                  projectByKey.get(`${agent.environmentId}:${agent.projectId}`) ?? null;
                const isTargeted =
                  broadcastAll && selectedSlots.length === 0
                    ? true
                    : selectedSlots.includes(slotNumber);

                return (
                  <Pressable
                    key={`${agent.environmentId}:${agent.id}`}
                    onPress={() => openAgentThread(agent)}
                    style={{ width: isTwoColumn ? "48.8%" : "100%" }}
                    className={`rounded-xl border p-2.5 active:opacity-85 ${
                      agent.hasPendingApprovals
                        ? "border-amber-500/70 bg-amber-500/5"
                        : isTargeted
                          ? "border-primary/50 bg-card"
                          : "border-border/75 bg-card/70"
                    }`}
                  >
                    <View className="flex-row items-center gap-2">
                      <Pressable
                        onPress={() => toggleSlotSelection(slotNumber)}
                        hitSlop={8}
                        className={`size-6 items-center justify-center rounded-md ${
                          isTargeted ? "bg-primary" : "bg-muted"
                        }`}
                      >
                        <Text
                          className={`font-mono text-xs font-bold ${
                            isTargeted ? "text-primary-foreground" : "text-muted-foreground"
                          }`}
                        >
                          {slotNumber}
                        </Text>
                      </Pressable>

                      <View className={`size-2 rounded-full ${status.dotClass}`} />

                      <View className="min-w-0 flex-1">
                        <Text
                          numberOfLines={1}
                          className="font-mono text-xs font-semibold text-foreground"
                        >
                          {agent.title || gt`Untitled thread`}
                        </Text>
                        <View className="mt-0.5 flex-row items-center gap-1.5">
                          {projectTitle ? (
                            <Text
                              numberOfLines={1}
                              className="font-mono text-[10px] text-muted-foreground"
                            >
                              {projectTitle}
                            </Text>
                          ) : null}
                          {agent.branch ? (
                            <Text
                              numberOfLines={1}
                              className="font-mono text-[10px] text-muted-foreground/80"
                            >
                              · {agent.branch}
                            </Text>
                          ) : null}
                        </View>
                      </View>

                      <View className="flex-row items-center gap-1">
                        {agent.hasPendingApprovals ? (
                          <Pressable
                            disabled={busy}
                            onPress={() => void approveThreads([{ slotNumber, thread: agent }])}
                            className="rounded-md bg-amber-500 px-2 py-1 active:opacity-80"
                          >
                            <Text className="font-mono text-[10px] font-bold text-black">
                              {gt`Approve`}
                            </Text>
                          </Pressable>
                        ) : null}
                        {status.kind === "working" ? (
                          <Pressable
                            disabled={busy}
                            onPress={() => void stopThreads([{ slotNumber, thread: agent }])}
                            className="rounded-md border border-red-500/40 bg-red-500/10 px-2 py-1 active:opacity-80"
                          >
                            <Text className="font-mono text-[10px] font-semibold text-red-500">
                              {gt`Stop`}
                            </Text>
                          </Pressable>
                        ) : null}
                      </View>
                    </View>

                    <View className="mt-2 flex-row items-center justify-between border-t border-border/50 pt-1.5">
                      <Text className="font-mono text-[10px] text-muted-foreground">
                        {badgeLabel(status.badgeKey)}
                      </Text>
                      <Text className="font-mono text-[10px] text-muted-foreground">
                        {gt`Tap to open →`}
                      </Text>
                    </View>
                  </Pressable>
                );
              })}
            </View>
          )}
        </ScrollView>

        {/* Bottom Native Voice + Omni Broadcast Dock */}
        <View
          style={{ paddingBottom: Math.max(insets.bottom, 10) }}
          className="border-t border-border/80 bg-card px-2.5 pt-2"
        >
          {feedback ? (
            <View className="mb-1.5 rounded-md border border-border/70 bg-muted/60 px-2.5 py-1">
              <Text className="font-mono text-[11px] font-medium text-foreground">{feedback}</Text>
            </View>
          ) : null}

          {/* Squad Target Chips */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            className="mb-2"
            contentContainerStyle={{ gap: 6, alignItems: "center" }}
          >
            <Pressable
              onPress={() => {
                setSelectedSlots([]);
                setBroadcastAll(true);
              }}
              className={`rounded-md px-2 py-1 ${
                broadcastAll && selectedSlots.length === 0 ? "bg-sky-500" : "bg-muted"
              }`}
            >
              <Text
                className={`font-mono text-[11px] font-bold ${
                  broadcastAll && selectedSlots.length === 0
                    ? "text-white"
                    : "text-muted-foreground"
                }`}
              >
                {gt`ALL`}
              </Text>
            </Pressable>

            {activeAgents.map((agent, index) => {
              const slotNumber = index + 1;
              const picked = selectedSlots.includes(slotNumber);
              const status = classifyMobileAgentStatus(agent);
              return (
                <Pressable
                  key={`chip-${agent.environmentId}:${agent.id}`}
                  onPress={() => toggleSlotSelection(slotNumber)}
                  className={`flex-row items-center gap-1 rounded-md px-2 py-1 ${
                    picked ? "bg-primary" : "bg-muted"
                  }`}
                >
                  <Text
                    className={`font-mono text-[11px] font-bold ${
                      picked ? "text-primary-foreground" : "text-foreground"
                    }`}
                  >
                    {slotNumber}
                  </Text>
                  <View className={`size-1.5 rounded-full ${status.dotClass}`} />
                </Pressable>
              );
            })}

            <Pressable
              onPress={() => setAutoSendVoice((prev) => !prev)}
              className={`ml-1 rounded-md border px-2 py-1 ${
                autoSendVoice
                  ? "border-primary/50 bg-primary/10"
                  : "border-border/70 bg-transparent"
              }`}
            >
              <Text className="font-mono text-[10px] font-semibold text-foreground">
                {autoSendVoice ? gt`Auto-send ON` : gt`Auto-send OFF`}
              </Text>
            </Pressable>
          </ScrollView>

          {/* Voice Mic + Omni Input Row */}
          <View className="flex-row items-center gap-1.5">
            <Pressable
              disabled={!voice.isAvailable && !isRecording}
              onPress={() => {
                if (isRecording) {
                  void voice.stop();
                } else {
                  voice.start();
                }
              }}
              className={`h-10 items-center justify-center rounded-xl px-3 active:opacity-80 ${
                isRecording
                  ? "bg-red-500"
                  : voice.isAvailable
                    ? "bg-primary"
                    : "bg-muted opacity-50"
              }`}
            >
              <Text
                className={`font-mono text-xs font-bold ${
                  isRecording
                    ? "text-white"
                    : voice.isAvailable
                      ? "text-primary-foreground"
                      : "text-muted-foreground"
                }`}
              >
                {isRecording ? `${gt`Stop`} ${voice.elapsedSeconds}s` : gt`Voice`}
              </Text>
            </Pressable>

            <View className="h-10 flex-1 flex-row items-center rounded-xl border border-border/80 bg-background px-2">
              <View className="mr-1.5 rounded bg-muted px-1.5 py-0.5">
                <Text className="font-mono text-[10px] font-bold text-muted-foreground">
                  {targetSummary}
                </Text>
              </View>
              <AppTextInput
                value={commandText}
                onChangeText={setCommandText}
                onSelectionChange={(event) => setSelection(event.nativeEvent.selection)}
                onSubmitEditing={() => {
                  const text = commandText.trim();
                  if (!text) return;
                  setCommandText("");
                  void executeVoiceOrOmniCommand(text);
                }}
                returnKeyType="send"
                placeholder={gt`Say or type "@all ...", "pane 2 ...", "approve all"`}
                placeholderTextColorClassName="accent-placeholder"
                className="flex-1 py-1 font-mono text-[13px] text-foreground"
              />
            </View>

            <Pressable
              disabled={busy || !commandText.trim()}
              onPress={() => {
                const text = commandText.trim();
                if (!text) return;
                setCommandText("");
                void executeVoiceOrOmniCommand(text);
              }}
              className={`h-10 items-center justify-center rounded-xl px-3 active:opacity-80 ${
                commandText.trim() ? "bg-primary" : "bg-muted opacity-50"
              }`}
            >
              <Text
                className={`font-mono text-xs font-bold ${
                  commandText.trim() ? "text-primary-foreground" : "text-muted-foreground"
                }`}
              >
                {gt`Send`}
              </Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>
    </ScreenContent>
  );
}
