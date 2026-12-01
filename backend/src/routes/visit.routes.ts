import { Router } from "express";
import { visitController } from "../controllers/analytics/visit.controller";
import { visitRateLimiter } from "../middleware/rateLimit.middleware";

const router = Router();

router.post("/", visitRateLimiter, ...visitController.track);

export const visitRoutes = router;
