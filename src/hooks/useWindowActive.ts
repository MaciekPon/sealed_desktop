import { useEffect, useState } from "react";

/**
 * True while the user can actually see and is using the app window: the
 * page is visible (not hidden to tray / minimized) AND the window has
 * focus (not sitting behind another app).
 *
 * Used to gate "mark conversation as read". Without it, a message arriving
 * in the currently-open conversation while the window was hidden to tray
 * or in the background got marked read instantly by the background poll's
 * `messages-updated` refetch — so the taskbar/Dock unread badge (driven by
 * the DB's unread count) never had anything to show for that conversation.
 */
export function useWindowActive(): boolean {
  const compute = () => document.visibilityState === "visible" && document.hasFocus();
  const [active, setActive] = useState(compute);

  useEffect(() => {
    const update = () => setActive(compute());
    document.addEventListener("visibilitychange", update);
    window.addEventListener("focus", update);
    window.addEventListener("blur", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      window.removeEventListener("focus", update);
      window.removeEventListener("blur", update);
    };
  }, []);

  return active;
}
