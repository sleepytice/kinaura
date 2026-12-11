import Link from "next/link";
import { requireStaff } from "@/lib/auth";
import { Wordmark } from "@/components/bloom";
import { logoutAction } from "../login/actions";
import { NavLink } from "./nav-link";

export default async function StaffLayout({ children }: { children: React.ReactNode }) {
  const { user, clinic } = await requireStaff();
  return (
    <div className="flex min-h-screen">
      <aside className="sticky top-0 flex h-screen w-60 shrink-0 flex-col bg-ink p-5 text-white">
        <Link href="/app">
          <Wordmark dark />
        </Link>
        <div className="mt-6 rounded-xl bg-white/5 px-3 py-2 text-xs">
          <div className="text-white/50">Workspace</div>
          <div className="font-medium">{clinic.name}</div>
        </div>
        <nav className="mt-6 flex flex-col gap-1 text-sm">
          <NavLink href="/app">Briefings</NavLink>
          <NavLink href="/app/patients">Patients</NavLink>
          <NavLink href="/app/log-call">Log a call</NavLink>
          <NavLink href="/app/simulator">Simulator</NavLink>
          <NavLink href="/app/settings">Settings</NavLink>
        </nav>
        <div className="mt-auto text-xs text-white/60">
          <div className="text-white">{user.name}</div>
          <div className="capitalize">{user.role}</div>
          <form action={logoutAction}>
            <button className="mt-2 underline hover:text-white">Sign out</button>
          </form>
        </div>
      </aside>
      <main className="min-w-0 flex-1 p-8">{children}</main>
    </div>
  );
}
