"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";

export function NavLink({ href, children }: { href: string; children: React.ReactNode }) {
  const path = usePathname();
  const active = href === "/app" ? path === "/app" || path.startsWith("/app/cases") : path.startsWith(href);
  return (
    <Link href={href} className={`rounded-lg px-3 py-2 ${active ? "bg-white/10 text-white" : "text-white/70 hover:bg-white/5 hover:text-white"}`}>
      {children}
    </Link>
  );
}
