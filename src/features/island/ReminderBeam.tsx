import {
  cloneElement,
  useSyncExternalStore,
  type ReactElement,
  type ReactNode,
} from "react";

const reducedMotion = globalThis.matchMedia?.(
  "(prefers-reduced-motion: reduce)",
);
function subscribe(onChange: () => void) {
  reducedMotion?.addEventListener("change", onChange);
  return () => reducedMotion?.removeEventListener("change", onChange);
}

/** Always keep the same wrapper so changing reminders never remounts the panel. */
export function ReminderBeam({
  enabled,
  children,
}: {
  enabled: boolean;
  children: ReactElement;
}) {
  const reduce = useSyncExternalStore(
    subscribe,
    () => reducedMotion?.matches ?? true,
    () => true,
  );
  // Keep the original host (including its ref and radius) as the containing
  // block. Only the final, non-interactive overlay ever mounts or unmounts.
  const host = children as ReactElement<{ children?: ReactNode }>;
  return cloneElement(
    host,
    undefined,
    host.props.children,
    enabled && (
      <span
        className="reminder-beam"
        aria-hidden="true"
        data-motion={reduce ? "off" : "on"}
      />
    ),
  );
}
