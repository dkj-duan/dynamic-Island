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
      ?.match(/[a-zA-Z0-9_.-]+\.(?:js|tsx|ts):\d+:\d+/g)
      ?.slice(0, 4)
      .join(",") ?? "";
  void invoke("island_diagnostic", {
    event,
    detail: `${kind} ${positions}`,
  }).catch(() => {});
}
const retryDelays = [1000, 3000, 8000];
class IslandErrorBoundary extends React.Component<
  React.PropsWithChildren,
  { failed: boolean; retries: number }
> {
  state = { failed: false, retries: 0 };
  private retryTimer?: number;
  private recoveryButton = React.createRef<HTMLButtonElement>();
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidMount() {
    // Strict Mode replays mount and cleanup after an initial render failure.
    if (this.state.failed) this.scheduleRetry();
  }
  componentDidCatch(error: Error) {
    diagnostic("render_error", error);
    if (isTauri()) {
      void invoke("set_island_expanded", {
        expanded: false,
        passive: false,
      }).catch(() => {});
      // The previous region may still be at the taskbar or expanded size.
      const rect = this.recoveryButton.current?.getBoundingClientRect();
      if (rect) {
        const { x, y, width, height } = rect;
        void invoke("set_island_panel_bounds", {
          x,
          y,
          width,
          height,
          settled: true,
          peek: false,
        }).catch(() => {});
      }
    }
    this.scheduleRetry();
  }
  private scheduleRetry() {
    window.clearTimeout(this.retryTimer);
    const delay = retryDelays[this.state.retries];
    if (delay !== undefined) {
      this.retryTimer = window.setTimeout(() => {
        this.setState(({ retries }) => ({
          failed: false,
          retries: retries + 1,
        }));
      }, delay);
    }
  }
  componentWillUnmount() {
    window.clearTimeout(this.retryTimer);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    if (this.state.retries < retryDelays.length) return null;
    return (
      <button
        ref={this.recoveryButton}
        type="button"
        className="island-recover"
        onClick={() => window.location.reload()}
      >
        点击恢复
      </button>
    );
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
