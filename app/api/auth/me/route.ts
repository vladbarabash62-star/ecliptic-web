import { NextResponse } from "next/server";
import { getCustomerUserFromCookies } from "../../../../lib/customerAuth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET() {
  const user = await getCustomerUserFromCookies();
  return NextResponse.json({ ok: true, user });
}
