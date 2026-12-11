import { cronAuthorized } from "@/lib/cron";
import { sendDueCheckIns } from "@/lib/pathway/checkins";

export async function GET(req: Request) {
  if (!cronAuthorized(req)) return new Response("unauthorized", { status: 401 });
  return Response.json(await sendDueCheckIns());
}
