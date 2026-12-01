import { CookieOptions, Request, Response } from "express";
import { env, isProduction } from "../../config/env";
import { optionalAuthenticate } from "../../middleware/auth.middleware";
import {
  createVisitorId,
  normalizeVisitorId,
  visitService,
  VISITOR_COOKIE_NAME,
} from "../../services/analytics/visit.service";
import { sendSuccess } from "../../utils/apiResponse";
import { asyncHandler } from "../../utils/asyncHandler";

function visitorCookieOptions(): CookieOptions {
  return {
    httpOnly: false, // readable by the storefront beacon; not a secret
    secure: isProduction || env.COOKIE_SECURE,
    sameSite: isProduction ? "none" : "lax",
    domain: env.COOKIE_DOMAIN || undefined,
    maxAge: 400 * 24 * 60 * 60 * 1000, // ~13 months
    path: "/",
  };
}

export const visitController = {
  /**
   * Public storefront beacon. Sets/refreshes a first-party anonymous visitor cookie.
   * Mounted after optionalAuthenticate so logged-in customers can be linked without requiring auth.
   */
  track: [
    optionalAuthenticate,
    asyncHandler(async (req: Request, res: Response) => {
      const fromCookie = normalizeVisitorId(req.cookies?.[VISITOR_COOKIE_NAME]);
      const fromBody = normalizeVisitorId(req.body?.visitorId);
      const path = typeof req.body?.path === "string" ? req.body.path.slice(0, 200) : undefined;

      const result = await visitService.recordVisit({
        visitorId: fromCookie || fromBody || createVisitorId(),
        userId: req.user?.id,
        path,
      });

      res.cookie(VISITOR_COOKIE_NAME, result.visitorId, visitorCookieOptions());
      sendSuccess(
        res,
        { visitorId: result.visitorId, isNewVisitor: result.isNewVisitor },
        "Visit recorded",
      );
    }),
  ],
};
