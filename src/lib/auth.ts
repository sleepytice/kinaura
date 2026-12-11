import "server-only";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { SignJWT, jwtVerify } from "jose";
import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";
import { db, schema } from "@/db";
import { config } from "@/lib/config";

const COOKIE = "kinaura_session";
const MAX_AGE = 60 * 60 * 12; // 12h: a clinic day

function key() {
  return new TextEncoder().encode(config.sessionSecret);
}

export async function signIn(email: string, password: string) {
  const [user] = await db.select().from(schema.staffUsers).where(eq(schema.staffUsers.email, email.trim().toLowerCase()));
  if (!user || !(await bcrypt.compare(password, user.passwordHash))) return false;
  const token = await new SignJWT({ sub: user.id, cid: user.clinicId })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${MAX_AGE}s`)
    .sign(key());
  (await cookies()).set(COOKIE, token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: MAX_AGE,
  });
  return true;
}

export async function signOut() {
  (await cookies()).delete(COOKIE);
}

export async function currentStaff() {
  const token = (await cookies()).get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, key());
    const [row] = await db
      .select({ user: schema.staffUsers, clinic: schema.clinics })
      .from(schema.staffUsers)
      .innerJoin(schema.clinics, eq(schema.staffUsers.clinicId, schema.clinics.id))
      .where(eq(schema.staffUsers.id, String(payload.sub)));
    return row ?? null;
  } catch {
    return null;
  }
}

/** Use at the top of every staff page and server action. */
export async function requireStaff() {
  const s = await currentStaff();
  if (!s) redirect("/login");
  return s;
}
