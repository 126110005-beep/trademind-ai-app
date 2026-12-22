"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import {
  Bell, BookOpen, Calculator, ChartCandlestick, CircleUser, FlaskConical, Globe,
  LayoutDashboard, LineChart, LogOut, Menu, Moon, Search, Settings,
  ShieldAlert, Sun, Wallet, X,
} from "lucide-react";
import { useTheme } from "@/components/theme";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { KeyboardShortcuts } from "@/components/shell/keyboard-shortcuts";
import { Brand } from "@/components/brand";

interface MeResponse {
  user: { id: string; email: string; name: string; emailVerified: boolean; riskAcknowledged: boolean; killSwitch: boolean };
}

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/markets", label: "Markets", icon: ChartCandlestick },
  { href: "/lab", label: "Strategy Lab", icon: FlaskConical },
  { href: "/backtests", label: "Backtests", icon: LineChart },
  { href: "/portfolio", label: "Portfolio", icon: Wallet },
  { href: "/risk-calculator", label: "Risk Calculator", icon: Calculator },
  { href: "/screener", label: "Screener", icon: Search },
  { href: "/journal", label: "Paper Journal", icon: BookOpen },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/audit", label: "Audit Log", icon: ShieldAlert },
  { href: "/broker", label: "Broker", icon: BookOpen },
  { href: "/strategies", label: "Shared", icon: Globe },
  { href: "/settings", label: "Settings", icon: Settings },
];

const MOBILE_NAV = [NAV[0], NAV[1], NAV[2], NAV[4], NAV[NAV.length - 1]];

const NAV_GROUPS = [
  { label: "Workspace", items: [NAV[0], NAV[1], NAV[4]] },
  { label: "Research", items: [NAV[2], NAV[3], NAV[6], NAV[11]] },
  { label: "Tools", items: [NAV[5], NAV[7], NAV[8], NAV[9], NAV[10]] },
  { label: "Account", items: [NAV[12]] },
];

const TITLES: Record<string, string> = {
  "/dashboard": "Dashboard",
  "/markets": "Markets",
  "/lab": "Strategy Lab",
  "/backtests": "Backtests",
  "/portfolio": "Portfolio",
  "/alerts": "Alerts",
  "/audit": "Audit Log",
  "/broker": "Broker",
  "/strategies": "Shared strategies",
  "/settings": "Settings",
  "/trade": "Trade",
  "/onboarding": "Welcome",
};

function useSession() {
  return useQuery<MeResponse>({
    queryKey: ["me"],
    queryFn: () => api("/api/auth/me"),
    retry: false,
  });
}

function openCommandPalette() {
  if (typeof window !== "undefined") window.dispatchEvent(new Event("tm:open-command"));
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { data } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const reduce = useReducedMotion();

  useEffect(() => {
    if (data === undefined) return;
    const err = (data as unknown as { error?: unknown });
    void err;
  }, [data]);

  useEffect(() => {
    setMenuOpen(false);
  }, [pathname]);

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const section = NAV.find((item) => pathname === item.href || pathname.startsWith(item.href + "/"));
  const pageTitle = section?.label ?? TITLES[Object.keys(TITLES).find((k) => pathname.startsWith(k)) ?? ""] ?? "Workspace";

  const isActive = (href: string) => pathname === href || pathname.startsWith(href + "/");

  return (
    <div className="min-h-dvh">
      <KeyboardShortcuts />
      <a href="#main-content" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[100] focus:rounded-md focus:bg-card focus:px-4 focus:py-2 focus:text-foreground">
        Skip to content
      </a>

      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b border-border bg-background">
        <div className="container flex h-14 items-center gap-3">
          <button
            className="mr-0.5 grid h-11 w-11 place-items-center rounded-lg border border-border bg-card text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label={menuOpen ? "Close menu" : "Open menu"}
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
          <Link href="/dashboard" className="shrink-0" aria-label="TradeMind AI dashboard">
            <Brand markClassName="h-8 w-8" />
          </Link>
          <span className="mx-2 hidden h-5 w-px bg-border lg:block" />
          <span className="hidden text-sm font-medium text-muted-foreground lg:block">{pageTitle}</span>
          <span className="ml-1 hidden items-center gap-2 rounded-md border border-success/25 bg-success/10 px-2.5 py-1.5 text-xs font-medium text-success xl:inline-flex">
            <span className="h-1.5 w-1.5 rounded-full bg-success" />
            Real NSE data · paper trading
          </span>

          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={openCommandPalette}
              className="group hidden h-10 items-center gap-2 rounded-lg border border-border bg-card px-3 text-sm text-muted-foreground transition-[background-color,border-color,color] duration-150 hover:border-primary/45 hover:text-foreground sm:flex"
              aria-label="Open command palette"
            >
              <Search className="h-3.5 w-3.5 transition-colors group-hover:text-primary" />
              <span className="pr-6">Search instruments…</span>
              <kbd className="rounded border border-border bg-muted px-1.5 py-0.5 font-sans text-[11px] font-medium">Ctrl K</kbd>
            </button>
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              <AnimatePresence mode="wait" initial={false}>
                <motion.span key={theme === "dark" ? "sun" : "moon"} initial={{ rotate: -30, opacity: 0 }} animate={{ rotate: 0, opacity: 1 }} exit={{ rotate: 30, opacity: 0 }} transition={{ duration: reduce ? 0 : 0.14 }} className="grid place-items-center">
                  {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
                </motion.span>
              </AnimatePresence>
            </button>
            <Link href="/alerts" className="relative grid h-11 w-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground" aria-label="Notifications">
              <Bell className="h-4 w-4" />
              <span className="absolute right-2 top-2 h-1.5 w-1.5 rounded-full bg-primary ring-2 ring-background" />
            </Link>
            <button
              onClick={logout}
              className="grid h-11 w-11 place-items-center rounded-lg text-muted-foreground transition-colors hover:bg-danger/10 hover:text-danger"
              aria-label="Sign out"
              title={`Sign out ${data?.user.email ?? ""}`}
            >
              <LogOut className="h-4 w-4" />
            </button>
            <span className="mx-1 hidden h-5 w-px bg-border sm:block" />
            <UserChip compact />
          </div>
        </div>

        <AnimatePresence>
          {menuOpen && (
            <motion.nav initial={reduce ? false : { height: 0, opacity: 0 }} animate={{ height: "auto", opacity: 1 }} exit={reduce ? { opacity: 1 } : { height: 0, opacity: 0 }} transition={{ duration: reduce ? 0 : 0.16 }} className="overflow-hidden border-t border-border bg-card lg:hidden" aria-label="Main menu">
              <ul className="grid gap-1 p-3">
                {NAV.map((item) => (
                  <li key={item.href}>
                    <Link
                      href={item.href}
                      className={cn(
                        "flex min-h-11 items-center gap-3 rounded-md px-3 py-2.5 text-sm text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
                        isActive(item.href) && "bg-accent font-semibold text-accent-foreground"
                      )}
                      onClick={() => setMenuOpen(false)}
                    >
                      <item.icon className="h-4 w-4" aria-hidden /> {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </motion.nav>
          )}
        </AnimatePresence>
      </header>

      <div className="mx-auto flex w-full max-w-[1480px]">
        {/* Desktop sidebar */}
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-56 shrink-0 flex-col border-r border-border py-5 lg:flex">
          <nav aria-label="Main navigation" className="flex min-h-0 flex-1 flex-col overflow-y-auto px-3">
            <ul className="grid gap-5">
              {NAV_GROUPS.map((group) => (
                <li key={group.label}>
                  <p className="px-3 text-xs font-medium text-muted-foreground">{group.label}</p>
                  <ul className="mt-1.5 grid gap-0.5">
                    {group.items.map((item) => {
                      const active = isActive(item.href);
                      return (
                        <li key={item.href}>
                          <Link
                            href={item.href}
                            aria-current={active ? "page" : undefined}
                            className={cn(
                              "group flex min-h-10 items-center gap-3 rounded-md px-3 py-2 text-sm transition-colors duration-150",
                              active
                                ? "bg-accent font-semibold text-accent-foreground"
                                : "text-muted-foreground hover:bg-secondary hover:text-foreground"
                            )}
                          >
                            <item.icon className={cn("h-4 w-4", active && "text-primary")} aria-hidden />
                            {item.label}
                          </Link>
                        </li>
                      );
                    })}
                  </ul>
                </li>
              ))}
            </ul>
            <div className="mt-auto space-y-3 pt-6">
              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3 text-xs leading-relaxed text-warning">
                <strong className="font-semibold">Research tool — not advice.</strong> Prices are real NSE/BSE data from Yahoo Finance and may be delayed. Paper trading only; live trading is off by default.
              </div>
              <UserChip />
            </div>
          </nav>
        </aside>

        <main id="main-content" className="app-content min-w-0 flex-1 px-4 pb-28 pt-6 sm:px-6 lg:px-8 lg:pb-12">
          <motion.div
            key={pathname}
            initial={reduce ? false : { opacity: 0, y: 10 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          >
            {children}
          </motion.div>
        </main>
      </div>

      {/* Mobile bottom nav */}
      <nav className="fixed inset-x-0 bottom-0 z-40 border-t border-border bg-card pb-[env(safe-area-inset-bottom)] lg:hidden" aria-label="Primary navigation">
        <ul className="mx-auto grid max-w-lg grid-cols-5">
          {MOBILE_NAV.map((item) => {
            const active = isActive(item.href);
            return (
              <li key={item.href}>
                <Link
                  href={item.href}
                  className={cn(
                    "relative flex min-h-16 flex-col items-center justify-center gap-1 px-1 py-2 text-[11px] font-medium transition-colors",
                    active ? "text-primary" : "text-muted-foreground"
                  )}
                >
                  {active && (reduce
                    ? <span className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary" />
                    : <motion.span layoutId="mobile-active" className="absolute inset-x-4 top-0 h-0.5 rounded-full bg-primary" />)}
                  <span className={cn("grid h-8 w-12 place-items-center rounded-lg transition-colors", active && "bg-primary/10")}>
                    <item.icon className="h-4 w-4" aria-hidden />
                  </span>
                  {item.label.split(" ")[0]}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}

/** Small helper used across pages to show the signed-in identity. */
export function UserChip({ compact = false }: { compact?: boolean }) {
  const { data } = useSession();
  if (!data?.user) {
    return compact ? <span className="hidden h-9 w-9 rounded-xl bg-muted sm:block" /> : null;
  }
  const initials = data.user.name
    .split(" ")
    .map((p) => p[0])
    .filter(Boolean)
    .slice(0, 2)
    .join("")
    .toUpperCase();
  if (compact) {
    return (
      <span className="hidden items-center gap-2 sm:flex" title={data.user.email}>
        <span className="grid h-9 w-9 place-items-center rounded-xl bg-primary text-[11px] font-bold text-primary-foreground">
          {initials || <CircleUser className="h-4 w-4" />}
        </span>
        <span className="hidden max-w-[110px] flex-col leading-tight xl:flex">
          <span className="truncate text-xs font-semibold">{data.user.name}</span>
          <span className="truncate text-[10px] text-muted-foreground">{data.user.email}</span>
        </span>
      </span>
    );
  }
  return (
    <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-card/70 p-2.5">
      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-primary text-[11px] font-bold text-primary-foreground">
        {initials || <CircleUser className="h-4 w-4" />}
      </span>
      <div className="min-w-0">
        <p className="truncate text-xs font-semibold">{data.user.name}</p>
        <p className="truncate text-[10px] text-muted-foreground">{data.user.email}</p>
      </div>
    </div>
  );
}

export { useSession };
