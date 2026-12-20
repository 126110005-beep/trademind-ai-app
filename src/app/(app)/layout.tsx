"use client";

import { useEffect } from "react";
import { useQuery } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { AppShell } from "@/components/shell/app-shell";
import { api } from "@/lib/client/api";
import { CommandPalette } from "@/components/shell/command-palette";

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const { data, error, isLoading } = useQuery({
    queryKey: ["me"],
    queryFn: () => api<{ user: { id: string; emailVerified: boolean; riskAcknowledged: boolean } }>("/api/auth/me"),
    retry: false,
    staleTime: 60_000,
  });

  useEffect(() => {
    if (isLoading) return;
    if (error || !data?.user) {
      router.replace("/login");
      return;
    }
    if (!data.user.riskAcknowledged && typeof window !== "undefined") {
      const path = window.location.pathname;
      if (path !== "/onboarding") router.replace("/onboarding");
    }
  }, [data, error, isLoading, router]);

  return (
    <AppShell>
      <CommandPalette />
      {children}
    </AppShell>
  );
}
