export type ThemePref = "light" | "dark" | "system";
const KEY = "pf-theme";
const media = () => window.matchMedia("(prefers-color-scheme: dark)");

export function getThemePref(): ThemePref {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" ? v : "system";
  } catch {
    return "system";
  }
}

function apply(pref: ThemePref) {
  const dark = pref === "dark" || (pref === "system" && media().matches);
  document.documentElement.dataset.theme = dark ? "dark" : "light";
}

export function setThemePref(pref: ThemePref) {
  try {
    if (pref === "system") localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, pref);
  } catch {
    // storage blocked: still apply for this page view
  }
  apply(pref);
}

/** Follow OS changes while the preference is "system". */
export function initTheme() {
  apply(getThemePref());
  media().addEventListener("change", () => {
    if (getThemePref() === "system") apply("system");
  });
}
