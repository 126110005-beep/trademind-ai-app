"use client";

import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Download, Moon, ShieldAlert, Sun, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { fmtDateTime } from "@/lib/utils";
import { useTheme } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";

interface Me { user: { id: string; email: string; name: string; emailVerified: boolean; killSwitch: boolean; createdAt?: string } }
interface Risk { settings: { maxOrderValue: number; maxGrossExposure: number; dailyLossLimit: number; maxOrdersPerDay: number }; killSwitch: boolean }

export default function SettingsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/auth/me") });
  const risk = useQuery({ queryKey: ["risk"], queryFn: () => api<Risk>("/api/risk") });

  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [limits, setLimits] = useState<Risk["settings"] | null>(null);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const [riskVersion, setRiskVersion] = useState("2026-12-01");

  useEffect(() => {
    if (me.data && !name) setName(me.data.user.name);
  }, [me.data]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (risk.data && !limits) setLimits(risk.data.settings);
  }, [risk.data]); // eslint-disable-line react-hooks/exhaustive-deps

  const saveProfile = useMutation({
    mutationFn: () => api("/api/settings/profile", { method: "PUT", body: { name } }),
    onSuccess: () => { toast.success("Profile saved"); qc.invalidateQueries({ queryKey: ["me"] }); },
    onError: (e: Error) => toast.error(e.message),
  });

  const changePassword = useMutation({
    mutationFn: () => api("/api/settings/password", { method: "POST", body: { currentPassword, newPassword } }),
    onSuccess: () => {
      toast.success("Password changed — other sessions signed out");
      setCurrentPassword("");
      setNewPassword("");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const saveLimits = useMutation({
    mutationFn: () => api("/api/risk", { method: "PUT", body: limits }),
    onSuccess: () => toast.success("Safety limits updated"),
    onError: (e: Error) => toast.error(e.message),
  });

  const toggleKill = useMutation({
    mutationFn: (enabled: boolean) => api("/api/risk/kill-switch", { method: "POST", body: { enabled } }),
    onSuccess: () => {
      toast.success("Kill switch updated");
      qc.invalidateQueries({ queryKey: ["risk"] });
      qc.invalidateQueries({ queryKey: ["me"] });
    },
  });

  const reackRisk = useMutation({
    mutationFn: () => api("/api/onboarding/risk-ack", { method: "POST", body: { version: riskVersion, acknowledged: true } }),
    onSuccess: () => toast.success("Risk acknowledgement refreshed"),
  });

  const deleteAccount = useMutation({
    mutationFn: () => api("/api/account/delete", { method: "POST", body: { email: deleteEmail, password: deletePassword, confirm: deleteConfirm } }),
    onSuccess: () => {
      toast.success("Account deleted and anonymised. Goodbye.");
      router.push("/");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const exportData = async () => {
    const res = await fetch("/api/settings/export", { credentials: "same-origin" });
    const blob = await res.blob();
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `trademind-export-${me.data?.user.id.slice(0, 8)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    toast.success("Data export downloaded");
  };

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="text-2xl font-bold">Settings</h1>

      {/* Profile */}
      <Card>
        <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="s-email">Email (verified: {me.data?.user.emailVerified ? "yes" : "pending"})</Label>
            <Input id="s-email" value={me.data?.user.email ?? ""} disabled />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-name">Display name</Label>
            <Input id="s-name" value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <Button size="sm" className="w-fit" onClick={() => saveProfile.mutate()}>Save profile</Button>
        </CardContent>
      </Card>

      {/* Password */}
      <Card>
        <CardHeader><CardTitle className="text-base">Password</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          <div className="grid gap-1.5">
            <Label htmlFor="s-cur">Current password</Label>
            <Input id="s-cur" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-new">New password (10+ chars, mixed case, digit)</Label>
            <Input id="s-new" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
          </div>
          <Button size="sm" className="w-fit" disabled={!currentPassword || !newPassword} onClick={() => changePassword.mutate()}>
            Change password
          </Button>
        </CardContent>
      </Card>

      {/* Appearance */}
      <Card>
        <CardHeader><CardTitle className="text-base">Appearance</CardTitle></CardHeader>
        <CardContent className="flex items-center gap-3">
          <Button size="sm" variant={theme === "light" ? "default" : "outline"} onClick={() => setTheme("light")}>
            <Sun className="h-4 w-4" aria-hidden /> Light
          </Button>
          <Button size="sm" variant={theme === "dark" ? "default" : "outline"} onClick={() => setTheme("dark")}>
            <Moon className="h-4 w-4" aria-hidden /> Dark
          </Button>
          <Button size="sm" variant={theme === "system" ? "default" : "outline"} onClick={() => setTheme("system")}>
            System
          </Button>
        </CardContent>
      </Card>

      {/* Safety controls */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Safety controls</CardTitle>
          <Badge variant={risk.data?.killSwitch ? "danger" : "secondary"}>
            Kill switch: {risk.data?.killSwitch ? "ON (all orders blocked)" : "off"}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="font-medium">Global kill switch</p>
              <p className="text-xs text-muted-foreground">Blocks ALL order placement instantly (paper and live).</p>
            </div>
            <Switch checked={risk.data?.killSwitch ?? false} onCheckedChange={(v) => toggleKill.mutate(v)} aria-label="Kill switch" />
          </div>
          {limits && (
            <div className="grid gap-3 sm:grid-cols-2">
              {(
                [
                  ["maxOrderValue", "Max order value (₹)"],
                  ["maxGrossExposure", "Max gross exposure (₹)"],
                  ["dailyLossLimit", "Daily loss limit (₹)"],
                  ["maxOrdersPerDay", "Max orders per day"],
                ] as [keyof typeof limits, string][]
              ).map(([key, label]) => (
                <div key={key} className="grid gap-1.5">
                  <Label htmlFor={`l-${key}`}>{label}</Label>
                  <Input
                    id={`l-${key}`}
                    type="number"
                    value={limits[key]}
                    onChange={(e) => setLimits({ ...limits, [key]: Number(e.target.value) })}
                  />
                </div>
              ))}
              <Button size="sm" className="w-fit sm:col-span-2" onClick={() => saveLimits.mutate()}>Save limits</Button>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Privacy: risk ack, export, delete */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Privacy & data</CardTitle>
          <Badge variant="secondary"><ShieldAlert className="h-3 w-3" aria-hidden /> You own your data</Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="font-medium">Refresh risk acknowledgement</p>
              <p className="text-xs text-muted-foreground">Re-confirm you have read the current disclosure ({riskVersion}).</p>
            </div>
            <Button size="sm" variant="outline" onClick={() => reackRisk.mutate()}>Re-acknowledge</Button>
          </div>
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="font-medium">Export all my data</p>
              <p className="text-xs text-muted-foreground">JSON export of watchlists, backtests, orders, fills, alerts and audit trail. Passwords and tokens excluded.</p>
            </div>
            <Button size="sm" variant="outline" onClick={exportData}><Download className="h-4 w-4" aria-hidden /> Export</Button>
          </div>
          <div className="rounded-md border border-danger/40 p-3">
            <p className="font-medium text-danger flex items-center gap-1.5"><Trash2 className="h-4 w-4" aria-hidden /> Delete account</p>
            <p className="mt-1 text-xs text-muted-foreground">
              Requires email + password + the word DELETE. Your account is anonymised, sessions are
              revoked immediately; order history is retained in anonymised form.
            </p>
            <div className="mt-2 grid gap-2 sm:grid-cols-3">
              <Input placeholder="Email" value={deleteEmail} onChange={(e) => setDeleteEmail(e.target.value)} />
              <Input placeholder="Password" type="password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
              <Input placeholder='Type "DELETE"' value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} />
            </div>
            <Button
              size="sm"
              variant="destructive"
              className="mt-2"
              disabled={deleteConfirm !== "DELETE" || !deleteEmail || !deletePassword}
              onClick={() => deleteAccount.mutate()}
            >
              Permanently delete my account
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
