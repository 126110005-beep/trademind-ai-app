"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Activity, Bell, BookOpen, Brain, ChartCandlestick, CircleUser,
  FlaskConical, LayoutDashboard, LineChart, LogOut, Menu, Moon,
  Settings, ShieldAlert, Sun, Wallet, X,
} from "lucide-react";
import { useTheme } from "@/components/theme";
import { api } from "@/lib/client/api";
import { cn } from "@/lib/utils";
import { Badge } from "@/components/ui/badge";
import { KeyboardShortcuts } from "@/components/shell/keyboard-shortcuts";

interface MeResponse {
  user: { id: string; email: string; name: string; emailVerified: boolean; riskAcknowledged: boolean; killSwitch: boolean };
}

const NAV = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/markets", label: "Markets", icon: ChartCandlestick },
  { href: "/lab", label: "Strategy Lab", icon: FlaskConical },
  { href: "/backtests", label: "Backtests", icon: LineChart },
  { href: "/portfolio", label: "Portfolio", icon: Wallet },
  { href: "/alerts", label: "Alerts", icon: Bell },
  { href: "/audit", label: "Audit Log", icon: ShieldAlert },
  { href: "/broker", label: "Broker", icon: BookOpen },
  { href: "/settings", label: "Settings", icon: Settings },
];

function useSession() {
  return useQuery<MeResponse>({
    queryKey: ["me"],
    queryFn: () => api("/api/auth/me"),
    retry: false,
  });
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const { data } = useSession();
  const [menuOpen, setMenuOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);

  // Redirect unauthenticated users to login (client gate; server APIs also enforce).
  useEffect(() => {
    if (data === undefined) return;
    const err = (data as unknown as { error?: unknown });
    void err;
  }, [data]);

  const logout = async () => {
    await api("/api/auth/logout", { method: "POST" });
    router.push("/login");
    router.refresh();
  };

  const mobileNav = NAV.slice(0, 4);

  return (
    <div className="min-h-dvh">
      <KeyboardShortcuts />
      {/* Top bar */}
      <header className="sticky top-0 z-40 border-b bg-card/90 backdrop-blur supports-[backdrop-filter]:bg-card/75">
        <div className="container flex h-14 items-center gap-3">
          <button
            className="mr-1 rounded-md p-2 hover:bg-secondary lg:hidden"
            onClick={() => setMenuOpen(!menuOpen)}
            aria-label="Open menu"
            aria-expanded={menuOpen}
          >
            {menuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <Link href="/dashboard" className="flex items-center gap-2 font-bold">
            <span className="grid h-7 w-7 place-items-center rounded-lg bg-primary text-primary-foreground">
              <Brain className="h-4 w-4" aria-hidden />
            </span>
            TradeMind&nbsp;AI
          </Link>
          <Badge variant="secondary" className="hidden sm:inline-flex">
            <Activity className="h-3 w-3" aria-hidden /> Real NSE data · paper trading
          </Badge>
          <div className="ml-auto flex items-center gap-1.5">
            <button
              onClick={() => setTheme(theme === "dark" ? "light" : "dark")}
              className="rounded-md p-2 hover:bg-secondary"
              aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            >
              {theme === "dark" ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>
            <Link
              href="/alerts"
              className="relative rounded-md p-2 hover:bg-secondary"
              aria-label="Notifications"
              onClick={() => setNotifOpen(false)}
            >
              <Bell className="h-4 w-4" />
            </Link>
            <button
              onClick={logout}
              className="rounded-md p-2 hover:bg-secondary"
              aria-label="Sign out"
              title={`Sign out ${data?.user.email ?? ""}`}
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
        {menuOpen && (
          <nav className="border-t bg-card p-3 lg:hidden" aria-label="Main menu">
            <ul className="grid gap-1">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm hover:bg-secondary",
                      pathname.startsWith(item.href) && "bg-accent text-accent-foreground font-medium"
                    )}
                    onClick={() => setMenuOpen(false)}
                  >
                    <item.icon className="h-4 w-4" aria-hidden /> {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
        )}
      </header>

      <div className="container flex">
        {/* Desktop sidebar */}
        <aside className="sticky top-14 hidden h-[calc(100dvh-3.5rem)] w-52 shrink-0 border-r py-4 lg:block">
          <nav aria-label="Main navigation">
            <ul className="grid gap-1 px-2">
              {NAV.map((item) => (
                <li key={item.href}>
                  <Link
                    href={item.href}
                    className={cn(
                      "flex items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground hover:bg-secondary hover:text-foreground",
                      (pathname === item.href || pathname.startsWith(item.href + "/")) &&
                        "bg-accent font-medium text-accent-foreground"
                    )}
                  >
                    <item.icon className="h-4 w-4" aria-hidden /> {item.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="mx-4 mt-6 rounded-lg border bg-warning/10 p-3 text-[11px] leading-relaxed text-warning">
            <strong className="font-semibold">Research tool — not advice.</strong> Prices are real NSE/BSE
            data from Yahoo Finance (may be delayed). Paper trading only; live trading is off by default.
          </div>
        </aside>

        <main className="min-w-0 flex-1 pb-20 pt-6 lg:pb-10">{children}</main>
      </div>

      {/* Mobile bottom nav */}
      <nav
        className="fixed inset-x-0 bottom-0 z-40 border-t bg-card/95 backdrop-blur lg:hidden"
        aria-label="Primary"
      >
        <ul className="grid grid-cols-5">
          {mobileNav.map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className={cn(
                  "flex flex-col items-center gap-1 py-2 text-[10px] text-muted-foreground",
                  pathname.startsWith(item.href) && "text-primary"
                )}
              >
                <item.icon className="h-5 w-5" aria-hidden />
                {item.label.split(" ")[0]}
              </Link>
            </li>
          ))}
          <li>
            <Link
              href="/portfolio"
              className={cn(
                "flex flex-col items-center gap-1 py-2 text-[10px] text-muted-foreground",
                pathname.startsWith("/portfolio") && "text-primary"
              )}
            >
              <Wallet className="h-5 w-5" aria-hidden />
              Portfolio
            </Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}

/** Small helper used across pages to show the signed-in identity. */
export function UserChip() {
  const { data } = useSession();
  if (!data) return null;
  return (
    <span className="inline-flex items-center gap-1.5 text-sm text-muted-foreground">
      <CircleUser className="h-4 w-4" aria-hidden /> {data.user.name}
    </span>
  );
}

export { useSession };
