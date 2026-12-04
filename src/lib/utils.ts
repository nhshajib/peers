import { clsx, type ClassValue } from "clsx";
import { extendTailwindMerge } from "tailwind-merge";

/**
 * tailwind-merge must know the custom font-size names (tailwind.config.ts), or it
 * reads `text-body` as a colour and drops `text-primary-foreground` next to it
 * (which left primary buttons with ink text on crimson in the light theme).
 */
const twMerge = extendTailwindMerge({
  extend: {
    classGroups: {
      "font-size": [
        {
          text: [
            "caption", "label", "small", "body", "h3", "h2", "presenter", "h1", "title", "stat-desk", "stat", "timer",
            "display-xl", "display-l", "display-m", "display-s", "lead",
          ],
        },
      ],
    },
  },
});

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}
