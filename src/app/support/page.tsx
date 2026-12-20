import Link from "next/link";
import { Mail, MessageCircle } from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export const metadata = { title: "Support" };

export default function SupportPage() {
  return (
    <div className="mx-auto max-w-2xl px-4 py-12">
      <h1 className="text-2xl font-bold">Support & contact</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        TradeMind AI is a research tool. For anything involving money, talk to a SEBI-registered
        professional — we cannot help with investment decisions.
      </p>
      <div className="mt-6 grid gap-4">
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><MessageCircle className="h-4 w-4 text-primary" aria-hidden /> Product support</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>Bugs, feedback and feature requests: <span className="font-medium text-foreground">support@trademind.example</span></p>
            <p>Include the page, what you expected, what happened, and the approximate time — the audit log timestamps help us debug.</p>
          </CardContent>
        </Card>
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-base"><Mail className="h-4 w-4 text-primary" aria-hidden /> Security & privacy</CardTitle>
          </CardHeader>
          <CardContent className="space-y-2 text-sm text-muted-foreground">
            <p>Report security issues privately to <span className="font-medium text-foreground">security@trademind.example</span>. Please do not open public issues for vulnerabilities.</p>
            <p>Data export and deletion are self-service in <Link href="/settings" className="text-primary underline">Settings → Privacy & data</Link>.</p>
          </CardContent>
        </Card>
        <Card className="border-warning/40">
          <CardContent className="pt-4 text-sm text-warning">
            Never share broker credentials, API keys or tokens with anyone — including anyone
            claiming to be from TradeMind AI. The app never asks for your broker password.
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
