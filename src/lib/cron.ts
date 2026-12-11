import { safeEqual } from "@/lib/webhooks";

/** Vercel Cron sends `Authorization: Bearer $CRON_SECRET`. */
export function cronAuthorized(req: Request) {
  const h = req.headers.get("authorization");
  return safeEqual(h, `Bearer ${process.env.CRON_SECRET}`);
}
