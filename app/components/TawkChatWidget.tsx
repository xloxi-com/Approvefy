import { useEffect } from "react";

declare global {
  interface Window {
    Tawk_API?: Record<string, unknown>;
    Tawk_LoadStart?: Date;
  }
}

const TAWK_SCRIPT_SRC =
  "https://embed.tawk.to/6b394b2b964244431df8909c/1kbbsr905";

/** One bootstrap per tab — avoids re-injecting on every React route change. */
let tawkBootstrapScheduled = false;

function injectTawkScript() {
  if (typeof document === "undefined") return;
  if (document.querySelector(`script[src="${TAWK_SCRIPT_SRC}"]`)) return;

  window.Tawk_API = window.Tawk_API || {};
  window.Tawk_LoadStart = new Date();

  const script = document.createElement("script");
  const firstScript = document.getElementsByTagName("script")[0];
  script.async = true;
  script.src = TAWK_SCRIPT_SRC;
  script.charset = "UTF-8";
  script.setAttribute("crossorigin", "*");
  if (firstScript?.parentNode) {
    firstScript.parentNode.insertBefore(script, firstScript);
  } else {
    document.head.appendChild(script);
  }
}

/**
 * Loads the Tawk.to chat widget once in the embedded admin.
 * Deferred until idle so App Home first paint is not blocked.
 */
function scheduleTawkOnce() {
  if (typeof document === "undefined") return;
  if (document.querySelector(`script[src="${TAWK_SCRIPT_SRC}"]`)) return;
  if (tawkBootstrapScheduled) return;
  tawkBootstrapScheduled = true;

  const run = () => {
    injectTawkScript();
  };

  if (typeof requestIdleCallback !== "undefined") {
    requestIdleCallback(run, { timeout: 4000 });
  } else {
    window.setTimeout(run, 1200);
  }
}

export function TawkChatWidget(): null {
  useEffect(() => {
    scheduleTawkOnce();
  }, []);

  return null;
}
