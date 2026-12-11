import { NextResponse, type NextRequest } from "next/server";

/** Optimistic check only; every page and action verifies the session properly. */
export function proxy(req: NextRequest) {
  if (!req.cookies.has("kinaura_session")) {
    return NextResponse.redirect(new URL("/login", req.url));
  }
  return NextResponse.next();
}

export const config = { matcher: ["/app/:path*"] };
