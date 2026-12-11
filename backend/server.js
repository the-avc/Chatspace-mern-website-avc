import 'dotenv/config'; // must be first so every module sees the env vars
import express from 'express';
import cors from 'cors';
import http from 'http';
import helmet from 'helmet';
import mongoose from 'mongoose';
import { connectDB } from './lib/db.js';
import { verifySocket } from './middlewares/auth.js';
import userRouter from './routes/user-routes.js';
import messageRouter from './routes/messages-routes.js';
import aiRouter from "./routes/ai-routes.js";
import { Server } from 'socket.io';
import { loadAiEnabled } from './controllers/ai-controllers.js';
import cookieParser from 'cookie-parser';

// Fail fast with a clear message instead of crashing later on the first login
const requiredEnv = ['MONGODB_URI', 'JWT_SECRET_KEY', 'JWT_REFRESH_SECRET_KEY'];
const missingEnv = requiredEnv.filter((key) => !process.env[key]);
if (missingEnv.length) {
    console.error(`Missing required env variables: ${missingEnv.join(', ')}`);
    process.exit(1);
}
if (process.env.JWT_SECRET_KEY === process.env.JWT_REFRESH_SECRET_KEY) {
    console.error('JWT_SECRET_KEY and JWT_REFRESH_SECRET_KEY must be different');
    process.exit(1);
}

const app = express();
const server = http.createServer(app);
const PORT = process.env.PORT || 5000;
const FRONTEND_URL = process.env.FRONTEND_URL || "http://localhost:5173";

//init socket
export const io = new Server(server, {
    cors: {
        origin: FRONTEND_URL,
        credentials: true,
        methods: ["GET", "POST", "PATCH"]
    }
});

// userId -> number of open connections (a user can have several tabs/devices)
const onlineUsers = new Map();
const broadcastOnlineUsers = () => io.emit("getOnlineUsers", Array.from(onlineUsers.keys()));

// Use socket authentication middleware
io.use(verifySocket);

io.on("connection", (socket) => {
    // Use verified userId from authentication middleware
    const userId = socket.userId;

    // Each user gets a room named after their id; emitting to it reaches all their tabs
    socket.join(userId);
    onlineUsers.set(userId, (onlineUsers.get(userId) || 0) + 1);
    broadcastOnlineUsers();

    // Typing indicator: relay only to the person being typed to. The sender id comes from the
    // authenticated socket (never from the client), so it can't be spoofed.
    socket.on("typing", (payload) => {
        const to = payload?.to;
        if (typeof to !== "string" || !mongoose.isValidObjectId(to) || to === userId) return;
        socket.to(to).emit("typing", { from: userId, isTyping: payload.isTyping === true });
    });

    socket.on("disconnect", () => {
        const remaining = (onlineUsers.get(userId) || 1) - 1;
        if (remaining <= 0) {
            onlineUsers.delete(userId);
        } else {
            onlineUsers.set(userId, remaining);
        }
        broadcastOnlineUsers();
    });
});


//middlewares
app.use(helmet());
app.use(express.json({ limit: '2mb' }));
app.use(express.urlencoded({ extended: true, limit: '2mb' }));
app.use(cookieParser());
app.use(cors({
    origin: FRONTEND_URL,
    credentials: true
}));

app.use("/api/status", (req, res) => res.send("Server is running"));
app.use("/api/auth", userRouter);
app.use("/api/messages", messageRouter);
app.use("/api/ai", aiRouter);

// Unknown API routes -> JSON 404
app.use((req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
});

// Last-resort error handler: always JSON, never leaks stack traces
app.use((err, req, res, next) => {
    const status = err.status || err.statusCode || 500;
    if (status >= 500) console.error("Unhandled error:", err);
    res.status(status).json({
        success: false,
        message: status < 500 && err.expose ? err.message : "Internal server error",
    });
});

connectDB();
loadAiEnabled(); // Load AI enabled status on server start

if (process.env.NODE_ENV !== 'production') {
    server.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

export default server; //for vercel
