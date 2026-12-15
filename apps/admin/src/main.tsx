import "./csp-zod";
import "./i18n";
import React from "react";
import { createRoot } from "react-dom/client";
import { ClerkProvider } from "@clerk/react";
import { frFR } from "@clerk/localizations";
import { lang } from "@quicksort/i18n";
import App from "./App";
import { installSaveShortcut } from "./save-shortcut";
import { captureGmailCallback } from "./assistant/gmail-callback";
import "./index.css";
import "@quicksort/hr-ui/styles.css";
import "./admin-theme.css";
captureGmailCallback();
installSaveShortcut();
// @quicksort-sas/ui switches palettes on the `dark` class; the admin (and the
// shared ThemeToggle) switch on data-theme. Keep the class in step with it.
const root = document.documentElement;
const syncDarkClass = () => root.classList.toggle("dark", root.getAttribute("data-theme") === "dark");
syncDarkClass();
new MutationObserver(syncDarkClass).observe(root, { attributes: true, attributeFilter: ["data-theme"] });
const publishableKey = import.meta.env.VITE_CLERK_PUBLISHABLE_KEY;
// Clerk's sign-in and account screens in French. @clerk/localizations types
// against a newer @clerk/shared than @clerk/react pins; the resource is plain
// strings and unknown keys are ignored, so the cast is safe.
const clerkLocalization = lang === "fr" ? (frFR as never) : undefined;
createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    {publishableKey ? <ClerkProvider publishableKey={publishableKey} localization={clerkLocalization} afterSignOutUrl="/" appearance={{options:{unsafe_disableDevelopmentModeWarnings:true},variables:{colorPrimary:"#CCFF00",colorPrimaryForeground:"#141414",colorBackground:"#1D1D1B",colorForeground:"#ECE8DF",colorMutedForeground:"#B5B0A7",colorInput:"#141413",colorInputForeground:"#ECE8DF",borderRadius:"0.125rem",fontFamily:"\"Host Grotesk Variable\", \"Host Grotesk\", system-ui, sans-serif"}}}><App /></ClerkProvider> : <main className="loading" role="alert">Sign-in is not configured: set <code>VITE_CLERK_PUBLISHABLE_KEY</code> in <code>.env.local</code> (see <code>.env.example</code>) and restart the dev server.</main>}
  </React.StrictMode>,
);
