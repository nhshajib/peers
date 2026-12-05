import type { Config } from "tailwindcss";
import animate from "tailwindcss-animate";

// Semantic tokens from design/final/DESIGN-SYSTEM.md (CSS variables in src/index.css).
const token = (name: string) => `hsl(var(--${name}) / <alpha-value>)`;
const pair = (name: string) => ({ DEFAULT: token(name), foreground: token(`${name}-foreground`) });

export default {
  darkMode: ["selector", '[data-theme="dark"]'],
  content: ["./index.html", "./src/**/*.{ts,tsx}"],
  theme: {
    container: { center: true, padding: "1.25rem", screens: { "2xl": "1280px" } },
    // DESIGN.md section 6: these replace Tailwind's scales (not extend), so only the token
    // radii (4 / 6 / 8 / 12, plus full for avatars and switches) and the three elevations exist.
    borderRadius: {
      none: "0",
      sm: "var(--radius-sm)",
      DEFAULT: "var(--radius)",
      md: "var(--radius)",
      lg: "var(--radius-lg)",
      xl: "var(--radius-xl)",
      full: "9999px",
    },
    boxShadow: {
      none: "none",
      raised: "var(--elev-raised)",
      sticky: "var(--elev-sticky)",
      overlay: "var(--elev-overlay)",
    },
    extend: {
      colors: {
        border: token("border"),
        input: token("input"),
        ring: token("ring"),
        background: token("background"),
        foreground: token("foreground"),
        primary: pair("primary"),
        "primary-fill": pair("primary-fill"),
        secondary: pair("secondary"),
        muted: pair("muted"),
        accent: pair("accent"),
        destructive: pair("destructive"),
        success: pair("success"),
        warning: pair("warning"),
        card: pair("card"),
        popover: pair("popover"),
        "paper-2": token("paper-2"),
        "surface-band": token("surface-band"),
        "rule-strong": token("rule-strong"),
        "ink-2": token("ink-2"),
        "primary-soft": token("primary-soft"),
        "success-soft": token("success-soft"),
        "warning-soft": token("warning-soft"),
        "destructive-soft": token("destructive-soft"),
      },
      fontFamily: {
        sans: ["var(--font-sans)"],
        mono: ["var(--font-mono)"],
        serif: ["var(--font-serif)"],
        display: ["var(--font-serif)"],
      },
      fontSize: {
        caption: ["12px", { lineHeight: "16px" }],
        label: ["13px", { lineHeight: "18px" }],
        small: ["14px", { lineHeight: "20px" }],
        body: ["16px", { lineHeight: "24px" }],
        h3: ["16px", { lineHeight: "22px", fontWeight: "600" }],
        h2: ["18px", { lineHeight: "24px", fontWeight: "600" }],
        presenter: ["22px", { lineHeight: "28px", letterSpacing: "-0.01em", fontWeight: "600" }],
        h1: ["24px", { lineHeight: "32px", letterSpacing: "-0.01em", fontWeight: "600" }],
        title: ["28px", { lineHeight: "36px", letterSpacing: "-0.015em", fontWeight: "600" }],
        "stat-desk": ["44px", { lineHeight: "48px", letterSpacing: "-0.02em", fontWeight: "600" }],
        stat: ["56px", { lineHeight: "56px", letterSpacing: "-0.03em", fontWeight: "600" }],
        timer: ["64px", { lineHeight: "64px", letterSpacing: "-0.03em", fontWeight: "600" }],
        // Landing and hero type (serif, weight 600 only).
        "display-xl": ["68px", { lineHeight: "70px", letterSpacing: "-0.03em", fontWeight: "600" }],
        "display-l": ["48px", { lineHeight: "52px", letterSpacing: "-0.025em", fontWeight: "600" }],
        "display-m": ["38px", { lineHeight: "42px", letterSpacing: "-0.02em", fontWeight: "600" }],
        "display-s": ["30px", { lineHeight: "36px", letterSpacing: "-0.015em", fontWeight: "600" }],
        lead: ["19px", { lineHeight: "30px" }],
      },
      // Content widths (DESIGN.md section 5): reading pages and app pages.
      maxWidth: { measure: "680px", content: "936px" },
      transitionDuration: { 1: "120ms", 2: "200ms", 3: "280ms" },
      transitionTimingFunction: {
        out: "cubic-bezier(0.2, 0.8, 0.2, 1)",
        in: "cubic-bezier(0.4, 0, 1, 1)",
        "in-out": "cubic-bezier(0.65, 0, 0.35, 1)",
      },
      height: { dvh: "100dvh" },
      minHeight: { dvh: "100dvh" },
      spacing: { "safe-b": "env(safe-area-inset-bottom)" },
    },
  },
  plugins: [animate],
} satisfies Config;
