import React from "react";
import ReactDOM from "react-dom/client";
import { invoke, isTauri } from "@tauri-apps/api/core";
import { applyDisplayTier } from "./services/display";
import "./styles/base.css";

const surface = new URLSearchParams(window.location.search).get("window");
// Settings and island start watching resolution and DPI changes after mount.
if (surface !== "peek") applyDisplayTier();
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
      ?.match(
        /(?:(?:index|IslandWindow)-[a-zA-Z0-9_-]+\.js|IslandWindow\.tsx):\d+:\d+/g,
      )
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

async function loadSurface() {
  if (surface === "peek") {
    const { IslandPeekWindow } =
      await import("./features/island/IslandPeekWindow");
    return <IslandPeekWindow />;
  }
  if (surface === "island") {
    const { IslandWindow } = await import("./features/island/IslandWindow");
    return (
      <IslandErrorBoundary>
        <IslandWindow />
      </IslandErrorBoundary>
    );
  }
  const { default: App } = await import("./App");
  return <App />;
}

void loadSurface()
  .then((content) => {
    ReactDOM.createRoot(document.getElementById("root") as HTMLElement).render(
      <React.StrictMode>{content}</React.StrictMode>,
    );
  })
  .catch((error: unknown) => {
    diagnostic("promise_error", error);
    console.error(error);
  });
