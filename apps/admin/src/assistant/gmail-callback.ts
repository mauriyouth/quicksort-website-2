// Google sends the browser back to /gmail-callback?code&state after "Connect
// Gmail". captureGmailCallback runs before React mounts: it moves the code out
// of the address bar (and history) into sessionStorage and puts back the page
// the user was on; the assistant then finishes the connection with the Clerk token.
const CALLBACK_PATH = "/gmail-callback";
const PENDING_KEY = "quicksort.gmail.pending";
const RETURN_KEY = "quicksort.gmail.return";

export type GmailCallback = { code: string; state: string; error: string | null };

const store = () => { try { return window.sessionStorage; } catch { return null; } };

export function rememberGmailReturn(path: string) {
  store()?.setItem(RETURN_KEY, path);
}

export function captureGmailCallback() {
  if (window.location.pathname !== CALLBACK_PATH) return;
  const params = new URLSearchParams(window.location.search);
  const pending: GmailCallback = { code: params.get("code") || "", state: params.get("state") || "", error: params.get("error") };
  const s = store();
  s?.setItem(PENDING_KEY, JSON.stringify(pending));
  const back = s?.getItem(RETURN_KEY) || "/";
  s?.removeItem(RETURN_KEY);
  window.history.replaceState(null, "", back.startsWith("/") && !back.startsWith("//") ? back : "/");
}

/** The callback waiting to be finished, once. */
export function takeGmailCallback(): GmailCallback | null {
  const s = store();
  const raw = s?.getItem(PENDING_KEY);
  if (!raw) return null;
  s?.removeItem(PENDING_KEY);
  try {
    const value = JSON.parse(raw) as GmailCallback;
    return value.error || (value.code && value.state) ? value : null;
  } catch {
    return null;
  }
}
