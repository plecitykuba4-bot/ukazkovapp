"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { KeyRound, LoaderCircle } from "lucide-react";
import { changePasswordAction, type ChangePasswordState } from "@/server/actions/account";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function SubmitButton() {
  const { pending } = useFormStatus();
  return <Button type="submit" size="lg" block disabled={pending}>{pending ? <LoaderCircle aria-hidden="true" className="animate-spin" /> : <KeyRound aria-hidden="true" />}{pending ? "Měním heslo…" : "Změnit heslo"}</Button>;
}

export function ChangePasswordForm() {
  const [state, action] = useActionState(changePasswordAction, {} as ChangePasswordState);
  return <form action={action} className="flex flex-col gap-4">
    <div><Label htmlFor="currentPassword">Současné heslo</Label><Input id="currentPassword" name="currentPassword" type="password" autoComplete="current-password" required /></div>
    <div><Label htmlFor="newPassword">Nové heslo</Label><Input id="newPassword" name="password" type="password" autoComplete="new-password" minLength={8} required /><p className="mt-1 text-sm text-muted-foreground">Alespoň 8 znaků.</p></div>
    <div><Label htmlFor="passwordConfirmation">Zopakovat nové heslo</Label><Input id="passwordConfirmation" name="passwordConfirmation" type="password" autoComplete="new-password" minLength={8} required /></div>
    {state.error && <p role="alert" className="font-semibold text-danger">{state.error}</p>}
    {state.success && <p role="status" className="font-semibold text-success">{state.success}</p>}
    <SubmitButton />
  </form>;
}
