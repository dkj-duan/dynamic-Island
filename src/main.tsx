import React from "react";
import ReactDOM from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import App from "./App";
import { IslandPeekWindow } from "./features/island/IslandPeekWindow";
import { IslandWindow } from "./features/island/IslandWindow";
import { watchDisplayTier } from "./services/display";

// Applies <html data-large-display> now and on resolution or DPI changes.
watchDisplayTier();

const surface = new URLSearchParams(window.location.search).get("window");
function diagnostic(event: string, error?: unknown) {
  if (surface !== "island" || !isTauri()) return;
  const e = error instanceof Error ? error : undefined;
  const kind =
    e &&
    [
      "Error",
      "TypeError",
      "RangeError",
      "ReferenceError",
      "SyntaxError",
    ].includes(e.name)
      ? e.name
      : "unknown";
  const positions =
    e?.stack
      ?.match(/(?:index-[a-zA-Z0-9_-]+\.js|IslandWindow\.tsx):\d+:\d+/g)
      ?.slice(0, 4)
      .join(",") ?? "";
  void invoke("island_diagnostic", {
    event,
    detail: `${kind} ${positions}`,
  }).catch(() => {});
}
class IslandErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { failed: boolean }
> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: Error) {
    diagnostic("render_error", error);
  }
  render() {
    return this.state.failed ? null : this.props.children;
  }
}
if (surface === "island") {
  diagnostic("startup");
  window.addEventListener("error", (event) =>
    diagnostic("js_error", event.error),
  );
  window.addEventListener("unhandledrejection", (event) =>
    diagnostic("promise_error", event.reason),
  );
}
if (surface === "island" || surface === "peek") {
  document.documentElement.classList.add("island-window");
}

ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
  <React.StrictMode>
    {surface === "peek" ? (
      <IslandPeekWindow />
    ) : surface === "island" ? (
      <IslandErrorBoundary>
        <IslandWindow />
      </IslandErrorBoundary>
    ) : (
      <App />
    )}
  </React.StrictMode>,
);
