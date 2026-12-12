import { requireStaff } from "@/lib/auth";
import { LogCallForm } from "./form";

export default async function LogCallPage() {
  await requireStaff();
  return (
    <div className="mx-auto max-w-xl">
      <h1 className="text-2xl font-medium">Log a call</h1>
      <p className="mt-1 text-sm text-muted">
        Patient rang reception about a flare-up? Pop in their number and a line about what they said. Kina picks it up by text from there, so they
        don&apos;t have to repeat themselves.
      </p>
      <LogCallForm />
    </div>
  );
}
