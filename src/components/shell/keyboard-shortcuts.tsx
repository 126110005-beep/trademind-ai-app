"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

/**
 * Keyboard shortcuts (on top of Ctrl/Cmd+K for the palette):
 *  g d → dashboard, g m → markets, g l → lab, g b → backtests, g p → portfolio,
 *  g a → alerts, g s → settings, ? → shortcut help toast (console-free, non-blocking).
 */
export function KeyboardShortcuts() {
  const router = useRouter();
  useEffect(() => {
    let pendingG = false;
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      const typing =
        target.tagName === "INPUT" ||
        target.tagName === "TEXTAREA" ||
        target.tagName === "SELECT" ||
        target.isContentEditable;
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return;

      if (pendingG) {
        pendingG = false;
        const map: Record<string, string> = {
          d: "/dashboard",
          m: "/markets",
          l: "/lab",
          b: "/backtests",
          p: "/portfolio",
          a: "/alerts",
          s: "/settings",
          k: "/audit",
        };
        const href = map[e.key.toLowerCase()];
        if (href) {
          e.preventDefault();
          router.push(href);
        }
        return;
      }
      if (e.key.toLowerCase() === "g") pendingG = true;
    };
    const onBlur = () => { pendingG = false; };
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onBlur);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onBlur);
    };
  }, [router]);
  return null;
}
