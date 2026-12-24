"use client";

import { useState, useEffect } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { BellRing, Copy, Download, Moon, Send, ShieldAlert, Sun, Trash2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/client/api";
import { useTheme } from "@/components/theme";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input, Label } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { ErrorState, Skeleton } from "@/components/ui/states";

interface Me { user: { id: string; email: string; name: string; emailVerified: boolean; killSwitch: boolean; createdAt?: string } }
interface Risk { settings: { maxOrderValue: number; maxGrossExposure: number; dailyLossLimit: number; maxOrdersPerDay: number }; killSwitch: boolean }
interface NotifSettings {
  telegramChatId: string;
  emailAlertsEnabled: boolean;
  webhookConfigured: boolean;
  webhookUrl: string;
  telegramConfigured: boolean;
  emailConfigured: boolean;
  webhookToken?: string;
}

export default function SettingsPage() {
  const qc = useQueryClient();
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const me = useQuery({ queryKey: ["me"], queryFn: () => api<Me>("/api/auth/me") });
  const risk = useQuery({ queryKey: ["risk"], queryFn: () => api<Risk>("/api/risk") });
  const notif = useQuery({ queryKey: ["notification-settings"], queryFn: () => api<NotifSettings>("/api/settings/notifications") });

  const [name, setName] = useState("");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [limits, setLimits] = useState<Risk["settings"] | null>(null);
  const [deleteEmail, setDeleteEmail] = useState("");
  const [deletePassword, setDeletePassword] = useState("");
  const [deleteConfirm, setDeleteConfirm] = useState("");
  const riskVersion = "2026-12-01";
  const [telegramChatId, setTelegramChatId] = useState<string | null>(null);
  const [emailAlerts, setEmailAlerts] = useState<boolean | null>(null);
  const [generatedWebhookToken, setGeneratedWebhookToken] = useState("");
  const tgValue = telegramChatId ?? notif.data?.telegramChatId ?? "";
  const emailValue = emailAlerts ?? notif.data?.emailAlertsEnabled ?? false;
  const webhookMessage = JSON.stringify({
    token: generatedWebhookToken,
    symbol: "RELIANCE",
    side: "BUY",
    quantity: 5,
    id: "{{timenow}}",
  }, null, 2);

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
      toast.success("Password changed");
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

  const saveNotif = useMutation({
    mutationFn: () =>
      api<NotifSettings>("/api/settings/notifications", {
        method: "PUT",
        body: { telegramChatId: tgValue.trim(), emailAlertsEnabled: emailValue },
      }),
    onSuccess: () => {
      setTelegramChatId(null);
      setEmailAlerts(null);
      qc.invalidateQueries({ queryKey: ["notification-settings"] });
      toast.success("Alert channels saved");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const testNotif = useMutation({
    mutationFn: () => api<{ email: string; telegram: string }>("/api/settings/notify-test", { method: "POST" }),
    onSuccess: (res) => {
      if (res.email === "skipped" && res.telegram === "skipped") {
        toast.info("Test saved in Notifications. No email or Telegram channel is set up yet.");
      } else {
        toast.success(`Test sent — email: ${res.email}, Telegram: ${res.telegram}`);
      }
      qc.invalidateQueries({ queryKey: ["alerts"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const rotateWebhook = useMutation({
    mutationFn: () => api<NotifSettings>("/api/settings/webhook-token", { method: "POST" }),
    onSuccess: (res) => {
      setGeneratedWebhookToken(res.webhookToken ?? "");
      qc.invalidateQueries({ queryKey: ["notification-settings"] });
      toast.success("Webhook token generated. Copy it now; it will not be shown again.");
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const copyWebhook = async () => {
    if (!notif.data?.webhookUrl) return;
    try {
      await navigator.clipboard.writeText(notif.data.webhookUrl);
      toast.success("Webhook URL copied");
    } catch {
      toast.error("Could not copy. Select the URL and copy it.");
    }
  };

  const copyWebhookMessage = async () => {
    try {
      await navigator.clipboard.writeText(webhookMessage);
      toast.success("TradingView alert JSON copied");
    } catch {
      toast.error("Could not copy. Select the JSON and copy it.");
    }
  };

  const exportData = async () => {
    const res = await fetch("/api/settings/export", { credentials: "same-origin" });
    if (!res.ok) {
      toast.error("Data export failed. Check your connection and try again.");
      return;
    }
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
      {me.isError && <ErrorState title="Profile settings couldn’t load" description="Retry to refresh your account details." action={<Button variant="outline" size="sm" onClick={() => me.refetch()}>Retry</Button>} />}
      {risk.isError && <ErrorState title="Safety settings couldn’t load" description="Risk controls are unchanged. Retry to refresh them." action={<Button variant="outline" size="sm" onClick={() => risk.refetch()}>Retry</Button>} />}
      {notif.isError && <ErrorState title="Alert channels couldn’t load" description="Your notification settings are unchanged. Retry to refresh them." action={<Button variant="outline" size="sm" onClick={() => notif.refetch()}>Retry</Button>} />}

      {/* Profile */}
      <Card>
        <CardHeader><CardTitle className="text-base">Profile</CardTitle></CardHeader>
        <CardContent className="grid gap-3">
          {me.isLoading ? <Skeleton className="h-20 w-full" /> : <div className="grid gap-1.5">
            <Label htmlFor="s-email">Email (verified: {me.data?.user.emailVerified ? "yes" : "pending"})</Label>
            <Input id="s-email" name="email" autoComplete="email" value={me.data?.user.email ?? ""} disabled />
          </div>}
          <div className="grid gap-1.5">
            <Label htmlFor="s-name">Display name</Label>
            <Input id="s-name" name="display-name" autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} />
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
            <Input id="s-cur" name="current-password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} autoComplete="current-password" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-new">New password (10+ chars, mixed case, digit)</Label>
            <Input id="s-new" name="new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} autoComplete="new-password" />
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
            {risk.isLoading ? "Loading safety status" : risk.isError ? "Safety status unavailable" : risk.data?.killSwitch ? "Kill switch on" : "Kill switch off"}
          </Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between rounded-md border p-3">
            <div>
              <p className="font-medium">Global kill switch</p>
              <p className="text-xs text-muted-foreground">Blocks all buying, automatic strategies and webhook orders, paper and live. You can still sell what you hold and cancel open orders.</p>
            </div>
            <Switch checked={risk.data?.killSwitch ?? false} disabled={!risk.data || toggleKill.isPending} onCheckedChange={(v) => toggleKill.mutate(v)} aria-label="Kill switch" />
          </div>
          {risk.isLoading ? (
            <Skeleton className="h-36 w-full" />
          ) : limits && (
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
                    name={key}
                    autoComplete="off"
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

      {/* Alert channels */}
      <Card>
        <CardHeader className="flex-row items-center justify-between space-y-0">
          <CardTitle className="text-base">Alert channels</CardTitle>
          <Badge variant="secondary"><BellRing className="h-3 w-3" aria-hidden /> Email + Telegram</Badge>
        </CardHeader>
        <CardContent className="grid gap-4">
          <div className="flex items-center justify-between gap-3 rounded-md border p-3">
            <div>
              <p className="font-medium">Email alerts</p>
              <p className="text-xs text-muted-foreground">
                {notif.data?.emailConfigured
                  ? "Sends price, indicator and auto-paper messages to your account email."
                  : "This server has no SMTP set (SMTP_URL), so external email stays off. In-app notifications still work."}
              </p>
            </div>
            <Switch checked={emailValue} onCheckedChange={setEmailAlerts} aria-label="Email alerts" />
          </div>
          <div className="grid gap-1.5">
            <Label htmlFor="s-tg">Telegram chat ID (optional)</Label>
            <Input id="s-tg" name="telegram-chat-id" autoComplete="off" placeholder="e.g. 123456789" value={tgValue} onChange={(e) => setTelegramChatId(e.target.value)} />
            <p className="text-xs text-muted-foreground">
              Create a bot with @BotFather, send it /start, then open api.telegram.org/bot&lt;your token&gt;/getUpdates in a browser and copy the chat id. {" "}
              {notif.data && !notif.data.telegramConfigured && "The server also needs TELEGRAM_BOT_TOKEN before Telegram messages can be sent."}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button size="sm" onClick={() => saveNotif.mutate()} disabled={saveNotif.isPending || !notif.data}>Save channels</Button>
            <Button size="sm" variant="outline" onClick={() => testNotif.mutate()} disabled={testNotif.isPending}>
              <Send className="h-4 w-4" aria-hidden /> {testNotif.isPending ? "Sending…" : "Send test alert"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Price, RSI, 200-day average and 52-week-high alerts are checked by the daily cron job; auto paper trading sends its own messages too.
          </p>
        </CardContent>
      </Card>

      {/* TradingView webhook */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">TradingView webhook</CardTitle>
          <p className="text-xs text-muted-foreground">
            Use the endpoint below as the webhook URL and put your token in the alert&apos;s JSON message body, not in the URL. It places a PAPER market order through your normal risk checks. Quantity is optional — without it the app sizes the order from your max order value.
          </p>
        </CardHeader>
        <CardContent className="grid gap-2">
          <div className="flex flex-wrap items-center gap-2 rounded-md border bg-secondary/40 p-2.5">
            <code className="min-w-0 flex-1 break-all text-xs">{notif.data?.webhookUrl ?? ""}</code>
            <Button size="sm" variant="outline" onClick={copyWebhook} disabled={!notif.data?.webhookUrl}>
              <Copy className="h-4 w-4" aria-hidden /> Copy endpoint
            </Button>
            <Button size="sm" variant="outline" onClick={() => rotateWebhook.mutate()} disabled={rotateWebhook.isPending}>
              {rotateWebhook.isPending ? "Generating…" : notif.data?.webhookConfigured ? "Regenerate token" : "Generate token"}
            </Button>
          </div>
          {notif.data?.webhookConfigured && !generatedWebhookToken && (
            <p className="text-xs text-muted-foreground">A token is configured but cannot be shown again. Generate a new token to replace it.</p>
          )}
          {generatedWebhookToken && (
            <div className="grid gap-2 rounded-md border p-3">
              <p className="text-xs text-muted-foreground">Copy this token now. It is shown only after generation; regenerating revokes the previous token.</p>
              <code className="break-all text-xs">{generatedWebhookToken}</code>
              <pre className="overflow-x-auto rounded bg-secondary p-2 text-xs">{webhookMessage}</pre>
              <Button size="sm" variant="outline" className="w-fit" onClick={copyWebhookMessage}>
                <Copy className="h-4 w-4" aria-hidden /> Copy alert JSON
              </Button>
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
              <div className="grid gap-1.5">
                <Label htmlFor="delete-email">Email</Label>
                <Input id="delete-email" name="delete-email" type="email" autoComplete="email" value={deleteEmail} onChange={(e) => setDeleteEmail(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="delete-password">Password</Label>
                <Input id="delete-password" name="delete-password" type="password" autoComplete="current-password" value={deletePassword} onChange={(e) => setDeletePassword(e.target.value)} />
              </div>
              <div className="grid gap-1.5">
                <Label htmlFor="delete-confirm">Type DELETE</Label>
                <Input id="delete-confirm" name="delete-confirm" autoComplete="off" value={deleteConfirm} onChange={(e) => setDeleteConfirm(e.target.value)} />
              </div>
            </div>
            <Button
              size="sm"
              variant="destructive"
              className="mt-2"
              disabled={deleteConfirm !== "DELETE" || !deleteEmail || !deletePassword || deleteAccount.isPending}
              onClick={() => deleteAccount.mutate()}
            >
              {deleteAccount.isPending ? "Deleting…" : "Permanently delete my account"}
            </Button>
          </div>
        </CardContent>
      </Card>
    </div>
  );
}
