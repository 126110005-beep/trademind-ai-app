import { NextRequest } from "next/server";
import { and } from "@prisma/orm-postgres/orm-client";
import { db, notFound, orm } from "@/lib/prisma";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
import { TERMINAL_STATES } from "@/lib/orders/state-machine";
import { audit } from "@/lib/audit";
import { ApiError, assertCsrf, handler, jsonOk, parseBody } from "@/lib/http";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const schema = z.object({
  email: z.string().trim().toLowerCase().email(),
  password: z.string().min(1),
  confirm: z.literal("DELETE"),
});

/**
 * POST /api/account/delete — soft-delete (anonymise) the account.
 * Requires the account's own credentials and a literal "DELETE" confirmation.
 * Removes the Supabase Auth user (when the service role key is configured),
 * revokes sessions, and anonymises personal identifiers. Everything that could
 * still act for the user or identify them goes too: broker tokens, the webhook
 * token, the Telegram chat, alerts, automation, open paper orders and public
 * backtests. Trades and the audit trail stay, without a name attached.
 */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const body = await parseBody(req, schema);
  const sessionUser = await getSessionUser();
  if (!sessionUser) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  const user = await orm.User.where({ id: sessionUser.id }).first();
  if (!user) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  if (user.email !== body.email) {
    throw new ApiError(422, "EMAIL_MISMATCH", "Email does not match the signed-in account");
  }

  const supabase = await createSupabaseServerClient();
  const { error: authError } = await supabase.auth.signInWithPassword({
    email: user.email,
    password: body.password,
  });
  if (authError) throw new ApiError(422, "BAD_PASSWORD", "Incorrect password");

  const openLive = (
    await orm.Order.where((m) =>
      and(m.userId.eq(user.id), m.mode.eq("LIVE"), m.status.notIn(TERMINAL_STATES))
    ).aggregate((agg) => ({ n: agg.count() }))
  ).n;
  if (openLive > 0) {
    // Deleting would drop the broker token, leaving real orders nobody tracks.
    throw new ApiError(409, "OPEN_LIVE_ORDERS", "You have live orders that are still open. Cancel them or wait for them to finish, then delete the account.");
  }

  const now = new Date();
  // One transaction: all of the account's data changes, or none of it does.
  const { count: openPaper } = await db.transaction(async (tx) => {
    const o = tx.orm.public;
    const updated = await o.User.where({ id: user.id }).updateFirst({
      deletedAt: now,
      email: `deleted-${user.id}@invalid.local`,
      name: "Deleted user",
      passwordHash: "",
      webhookToken: null,
      telegramChatId: "",
      emailAlertsEnabled: false,
    });
    if (!updated) notFound("User");
    await o.BrokerConnection.where({ userId: user.id }).deleteAll();
    await o.Alert.where({ userId: user.id }).deleteAll();
    await o.SavedStrategy.where({ userId: user.id }).updateAll({ autoPaper: false });
    await o.BacktestRun.where({ userId: user.id }).updateAll({ isPublic: false, publicSlug: null, description: "" });
    const cancelled = await o.Order.where((m) =>
      and(m.userId.eq(user.id), m.mode.eq("PAPER"), m.status.notIn(TERMINAL_STATES))
    ).updateAll({ status: "CANCELLED", brokerMessage: "Account deleted", finalAt: now });
    await o.Notification.where({ userId: user.id }).deleteAll();
    await o.Session.where({ userId: user.id }).deleteAll();
    await o.VerificationToken.where({ userId: user.id }).deleteAll();
    return { count: cancelled.length };
  });

  const admin = createSupabaseAdminClient();
  let supabaseAuthDeleted = false;
  if (admin) {
    // deleteUser returns { error } (it does not throw) when Supabase rejects
    // the call, so the error field must be checked for a truthful response.
    const { error: deleteError } = await admin.auth.admin.deleteUser(user.id).catch(() => ({
      error: new Error("delete failed"),
    }));
    supabaseAuthDeleted = !deleteError;
  }
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await audit({
    userId: user.id,
    category: "ACCOUNT",
    action: "ACCOUNT.DELETED",
    detail: { supabaseAuthDeleted, openPaperOrdersCancelled: openPaper },
  });
  // Truthful response: local data is anonymised, but the caller learns whether
  // the Supabase Auth user was actually removed.
  return jsonOk({ ok: true, supabaseAuthDeleted });
});

export { POST };
