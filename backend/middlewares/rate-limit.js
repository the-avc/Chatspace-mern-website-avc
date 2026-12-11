import { rateLimit } from "express-rate-limit";

// Login/signup: slows down password guessing (per IP)
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    message: { success: false, message: "Too many attempts, please try again in 15 minutes" },
});

// AI chat: protects the Groq API quota (per logged-in user, so must run after verifyToken)
export const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user._id),
    message: { success: false, message: "You're sending messages to the AI too fast, wait a minute" },
});
