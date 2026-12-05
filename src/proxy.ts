import { NextResponse, type NextRequest } from "next/server";
import { checkBasicAuth } from "@/lib/basic-auth";

export function proxy(request: NextRequest) {
  const decision = checkBasicAuth(request.headers.get("authorization"), {
    LINKSMARTY_REQUIRE_AUTH: process.env.LINKSMARTY_REQUIRE_AUTH,
    LINKSMARTY_BASIC_AUTH_USER: process.env.LINKSMARTY_BASIC_AUTH_USER,
    LINKSMARTY_BASIC_AUTH_PASSWORD: process.env.LINKSMARTY_BASIC_AUTH_PASSWORD,
  });
  if (decision === "allow") return NextResponse.next();
  if (decision === "misconfigured") {
    return new NextResponse(
      "Linksmarty requires LINKSMARTY_BASIC_AUTH_USER and LINKSMARTY_BASIC_AUTH_PASSWORD (12+ characters) on this host.",
      { status: 503 },
    );
  }
  return new NextResponse("Authentication required", {
    status: 401,
    headers: { "WWW-Authenticate": 'Basic realm="Linksmarty", charset="UTF-8"' },
  });
}

export const config = {
  matcher: ["/((?!api/health|_next/static|_next/image|favicon.ico).*)"],
};
