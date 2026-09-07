"use server";

import { z } from "zod";
import { db } from "@/server/db";
import { createSession, hashPassword, verifyPassword } from "@/server/auth/session";
import { requireUser } from "@/server/auth/guards";

const ChangePasswordSchema = z.object({
  currentPassword: z.string().min(1, "Zadejte současné heslo."),
  password: z.string().min(8, "Nové heslo musí mít alespoň 8 znaků.").max(200),
  passwordConfirmation: z.string(),
});

export type ChangePasswordState = { error?: string; success?: string };

/** Změní heslo přihlášeného účtu a odhlásí jeho ostatní zařízení. */
export async function changePasswordAction(
  _previous: ChangePasswordState,
  formData: FormData,
): Promise<ChangePasswordState> {
  const user = await requireUser();
  const parsed = ChangePasswordSchema.safeParse({
    currentPassword: formData.get("currentPassword"),
    password: formData.get("password"),
    passwordConfirmation: formData.get("passwordConfirmation"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Zkontrolujte zadaná hesla." };
  if (parsed.data.password !== parsed.data.passwordConfirmation) return { error: "Nová hesla se neshodují." };

  const account = await db.user.findUnique({ where: { id: user.id }, select: { passwordHash: true } });
  if (!account || !(await verifyPassword(parsed.data.currentPassword, account.passwordHash))) {
    return { error: "Současné heslo není správné." };
  }
  if (await verifyPassword(parsed.data.password, account.passwordHash)) {
    return { error: "Nové heslo musí být jiné než současné." };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  await db.$transaction([
    db.user.update({ where: { id: user.id }, data: { passwordHash } }),
    db.session.deleteMany({ where: { userId: user.id } }),
    db.passwordResetToken.deleteMany({ where: { userId: user.id } }),
  ]);
  await createSession(user.id);
  return { success: "Heslo bylo změněno. Ostatní přihlášená zařízení byla odhlášena." };
}
