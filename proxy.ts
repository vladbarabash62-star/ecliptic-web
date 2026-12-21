import { NextRequest, NextResponse } from "next/server";

const ADMIN_COOKIE = "ecliptic_admin_gate";
const ADMIN_SESSION_COOKIE = "ecliptic_admin_session";
const FALLBACK_ADMIN_PASSWORD_HASH = "753859bdae2d6fc3965bf2647fed1fb2115bd4fb8c5850a32aedc990f69e26f5";

async function sha256(value: string) {
  const bytes = new TextEncoder().encode(value);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}

function adminFingerprint(request: NextRequest) {
  return request.headers.get("user-agent") || "unknown-agent";
}

function notFound(request: NextRequest) {
  if (request.nextUrl.pathname.startsWith("/api/")) {
    return NextResponse.json({ ok: false, error: "Not found" }, { status: 404 });
  }

  return new NextResponse("Not Found", { status: 404 });
}

async function createAdminGateValue(request: NextRequest, secret: string) {
  return sha256(`${secret}|${adminFingerprint(request)}`);
}

async function createAdminSessionValue(request: NextRequest) {
  const sessionSecret = process.env.ADMIN_PASSWORD_HASH || FALLBACK_ADMIN_PASSWORD_HASH;
  return sha256(`admin-session|${sessionSecret}|${adminFingerprint(request)}`);
}

function setAdminCookie(response: NextResponse, value: string) {
  response.cookies.set(ADMIN_COOKIE, value, {
    httpOnly: true,
    secure: true,
    sameSite: "strict",
    path: "/",
    maxAge: 60 * 60 * 24 * 30,
  });
}

function isPageRequest(request: NextRequest) {
  if (request.method !== "GET" && request.method !== "HEAD") return false;
  if (request.nextUrl.pathname.startsWith("/api/")) return false;

  const accept = request.headers.get("accept") || "";
  return accept.includes("text/html") || accept === "*/*" || !accept;
}

function hasPrivateOrDuplicateSearchParams(request: NextRequest) {
  return ["use", "ref", "app", "tgWebAppStartParam", "startapp", "start_param", "_fresh"].some((key) =>
    request.nextUrl.searchParams.has(key)
  );
}

function preparePageResponse(request: NextRequest, response: NextResponse) {
  if (!isPageRequest(request)) return response;

  const pathname = request.nextUrl.pathname;
  const shouldNoIndex =
    pathname === "/admin" ||
    pathname.startsWith("/admin/") ||
    pathname === "/account" ||
    pathname.startsWith("/account/") ||
    pathname === "/shop" ||
    pathname === "/tags" ||
    pathname.startsWith("/go/") ||
    hasPrivateOrDuplicateSearchParams(request);

  if (shouldNoIndex) {
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/") || pathname === "/account" || pathname.startsWith("/account/")) {
    response.headers.set("Cache-Control", "private, no-cache, max-age=0, must-revalidate");
    response.headers.set("Pragma", "no-cache");
    response.headers.set("Expires", "0");
  }

  return response;
}

export async function proxy(request: NextRequest) {
  const secretPath = process.env.ADMIN_SECRET_PATH;
  const pathname = request.nextUrl.pathname.replace(/\/+$/, "") || "/";

  if (!secretPath) return preparePageResponse(request, NextResponse.next());

  const secretRoot = `/${secretPath}`;
  // Public routes do not need the admin cookie hashes.
  if (
    pathname !== "/admin-access" && pathname !== "/admin-access/products" &&
    pathname !== secretRoot && pathname !== `${secretRoot}/products` &&
    pathname !== "/admin" && !pathname.startsWith("/admin/") &&
    pathname !== "/api/admin" && !pathname.startsWith("/api/admin/")
  ) return preparePageResponse(request, NextResponse.next());

  const expectedGate = await createAdminGateValue(request, secretPath);
  const hasAdminGate = request.cookies.get(ADMIN_COOKIE)?.value === expectedGate;
  const expectedSession = await createAdminSessionValue(request);
  const hasAdminSession = request.cookies.get(ADMIN_SESSION_COOKIE)?.value === expectedSession;

  if (pathname === "/admin-access") {
    const response = NextResponse.redirect(new URL("/admin", request.url));
    setAdminCookie(response, expectedGate);
    return preparePageResponse(request, response);
  }

  if (pathname === "/admin-access/products") {
    const response = NextResponse.redirect(new URL("/admin/products", request.url));
    setAdminCookie(response, expectedGate);
    return preparePageResponse(request, response);
  }

  if (pathname === secretRoot) {
    const response = NextResponse.rewrite(new URL("/admin", request.url));
    setAdminCookie(response, expectedGate);
    return preparePageResponse(request, response);
  }

  if (pathname === `${secretRoot}/products`) {
    const response = NextResponse.rewrite(new URL("/admin/products", request.url));
    setAdminCookie(response, expectedGate);
    return preparePageResponse(request, response);
  }

  if (pathname === "/admin" || pathname.startsWith("/admin/")) {
    if (hasAdminGate) return preparePageResponse(request, NextResponse.next());

    const response = NextResponse.next();
    setAdminCookie(response, expectedGate);
    return preparePageResponse(request, response);
  }

  if (pathname === "/api/admin" || pathname.startsWith("/api/admin/")) {
    if (!hasAdminGate && !hasAdminSession) return notFound(request);

    const response = NextResponse.next();
    response.headers.set("X-Robots-Tag", "noindex, nofollow, noarchive, nosnippet");
    return response;
  }

  return preparePageResponse(request, NextResponse.next());
}

export const config = {
  matcher: [
    "/:slug",
    "/:slug/products",
    "/admin/:path*",
    "/api/admin/:path*",
    "/account/:path*",
    "/go/:path*",
    { source: "/:path*", has: [{ type: "query", key: "use" }] },
    { source: "/:path*", has: [{ type: "query", key: "ref" }] },
    { source: "/:path*", has: [{ type: "query", key: "app" }] },
    { source: "/:path*", has: [{ type: "query", key: "tgWebAppStartParam" }] },
    { source: "/:path*", has: [{ type: "query", key: "startapp" }] },
    { source: "/:path*", has: [{ type: "query", key: "start_param" }] },
    { source: "/:path*", has: [{ type: "query", key: "_fresh" }] },
  ],
};
