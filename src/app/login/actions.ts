"use server";
import { redirect } from "next/navigation";
import { signIn, signOut } from "@/lib/auth";

export async function loginAction(_prev: string | null, form: FormData): Promise<string | null> {
  const ok = await signIn(String(form.get("email") ?? ""), String(form.get("password") ?? ""));
  if (!ok) return "That email and password don't match.";
  redirect("/app");
}

export async function logoutAction() {
  await signOut();
  redirect("/login");
}
