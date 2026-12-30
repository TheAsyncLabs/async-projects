import { type NextRequest, NextResponse } from "next/server";

/**
 * Convenience only: sends people without a session cookie to sign in, and
 * remembers where they were going. The real check is in every page, action and
 * route, against the database.
 */
export function proxy(request: NextRequest) {
  if (request.cookies.has("authjs.session-token") || request.cookies.has("__Secure-authjs.session-token")) return;
  const url = new URL("/sign-in", request.url);
  const target = request.nextUrl.pathname + request.nextUrl.search;
  if (target !== "/") url.searchParams.set("next", target);
  return NextResponse.redirect(url);
}

export const config = { matcher: ["/((?!api|_next|sign-in|icon.svg|favicon.ico).*)"] };
