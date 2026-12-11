import { Router } from "express";
import { verifyToken } from "../middlewares/auth.js";
import { chatWithAI, getAiStatus, toggleAiStatus } from "../controllers/ai-controllers.js";
import { aiLimiter } from "../middlewares/rate-limit.js";

const router = Router();

router.post("/chat", verifyToken, aiLimiter, chatWithAI);
router.post("/limiter", verifyToken, toggleAiStatus);
router.get("/limiter", verifyToken, getAiStatus);
export default router;
