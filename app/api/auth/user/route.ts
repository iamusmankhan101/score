/**
 * GET /api/auth/user
 * Returns the signed-in user's own profile, taken from the session cookie.
 * Never accepts a user id from the request — that let anyone read any
 * account's email, phone and role.
 */

import { NextRequest } from "next/server";
import { getUserById, salonFreezeFor } from "@/lib/auth-db";
import { getSessionUserId } from "@/lib/api-auth";
import { COOKIE_NAME, verifySessionToken } from "@/lib/session";

const FROZEN = () => Response.json({ ok: false, frozen: true, error: "This account has been frozen." }, { status: 403 });

export async function GET(req: NextRequest) {
  const userId = await getSessionUserId(req);
  if (!userId) {
    // Freezing revokes sessions, so a frozen login usually lands here. The cookie is
    // still the caller's own signed token — use it to say "frozen", not "expired".
    const token = req.cookies.get(COOKIE_NAME)?.value;
    const claimed = token ? verifySessionToken(token) : null;
    const claimedUser = claimed ? await getUserById(claimed).catch(() => null) : null;
    if (claimedUser && (await salonFreezeFor(claimedUser))) return FROZEN();
    return Response.json({ ok: false, error: "Not authenticated." }, { status: 401 });
  }

  try {
    const user = await getUserById(userId);

    if (!user) {
      return Response.json({ ok: false, error: "User not found." }, { status: 404 });
    }
    if (await salonFreezeFor(user)) return FROZEN();

    return Response.json({
      ok: true,
      user: {
        id: user.id,
        email: user.email,
        ownerName: user.ownerName,
        salonName: user.salonName,
        phone: user.phone,
        role: user.role,
        emailVerified: user.emailVerified,
        approvalStatus: user.approvalStatus,
        accountFrozen: user.accountFrozen,
        freezeReason: user.freezeReason,
        createdAt: user.createdAt,
        salonOwnerId: user.salonOwnerId,
        staffId: user.staffId,
        locationId: user.locationId,
        permissions: user.permissions,
      },
    });
  } catch (err) {
    console.error("[auth/user] Error:", err);
    return Response.json({ ok: false, error: "Failed to fetch user." }, { status: 500 });
  }
}
