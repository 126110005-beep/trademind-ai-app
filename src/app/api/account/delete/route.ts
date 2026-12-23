import { NextRequest } from "next/server";
import { prisma } from "@/lib/prisma";
import { z } from "zod";
import { getSessionUser } from "@/lib/auth/session";
import { createSupabaseAdminClient } from "@/lib/supabase/admin";
import { createSupabaseServerClient } from "@/lib/supabase/server";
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
 * revokes sessions, and anonymises personal identifiers.
 */
const POST = handler(async (req: NextRequest) => {
  await assertCsrf(req);
  const body = await parseBody(req, schema);
  const sessionUser = await getSessionUser();
  if (!sessionUser) throw new ApiError(401, "UNAUTHENTICATED", "Please sign in");
  const user = await prisma.user.findUnique({ where: { id: sessionUser.id } });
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

  await prisma.user.update({
    where: { id: user.id },
    data: {
      deletedAt: new Date(),
      email: `deleted-${user.id}@invalid.local`,
      name: "Deleted user",
      passwordHash: "",
    },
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
    detail: { supabaseAuthDeleted },
  });
  // Truthful response: local data is anonymised, but the caller learns whether
  // the Supabase Auth user was actually removed.
  return jsonOk({ ok: true, supabaseAuthDeleted });
});

export { POST };
