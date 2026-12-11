import { rateLimit, ipKeyGenerator } from "express-rate-limit";

//login and signup limit per ip + email, so a shared proxy ip can't lock out everyone
export const authLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 20,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => {
        const email = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        return `${ipKeyGenerator(req.ip)}:${email}`;
    },
    message: { success: false, message: "Too many attempts, please try again in 15 minutes" },
});

//ai chat limit per user (use after verifyToken)
export const aiLimiter = rateLimit({
    windowMs: 60 * 1000,
    limit: 10,
    standardHeaders: "draft-8",
    legacyHeaders: false,
    keyGenerator: (req) => String(req.user._id),
    message: { success: false, message: "You're sending messages to the AI too fast, wait a minute" },
});
