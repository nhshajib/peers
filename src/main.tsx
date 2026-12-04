import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import "@fontsource/source-sans-3/latin-400.css";
import "@fontsource/source-sans-3/latin-500.css";
import "@fontsource/source-sans-3/latin-600.css";
import "@fontsource/source-serif-4/latin-600.css";
import "./index.css";
import App from "./App";
import { clearLegacyDeviceData } from "@/lib/legacyCleanup";
import { initTheme } from "@/lib/theme";
import { redirectAuthLink } from "@/lib/authLinkRedirect";

// Invite and recovery emails land on the site root; send them to the set-password page.
redirectAuthLink();
clearLegacyDeviceData();
initTheme();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
