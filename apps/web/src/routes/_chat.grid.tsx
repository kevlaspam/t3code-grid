import { createFileRoute } from "@tanstack/react-router";

import { ThreadGridView } from "../components/grid/ThreadGridView";

export const Route = createFileRoute("/_chat/grid")({
  component: ThreadGridView,
});
