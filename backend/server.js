import 'dotenv/config'; //load env first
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

//check required env vars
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

//store online users
const onlineUsers = new Map(); //key:userId value:no. of open tabs
const broadcastOnlineUsers = () => io.emit("getOnlineUsers", Array.from(onlineUsers.keys()));

// Use socket authentication middleware
io.use(verifySocket);

io.on("connection", (socket) => {
    // Use verified userId from authentication middleware
    const userId = socket.userId;

    //join room with userId, reaches all tabs
    socket.join(userId);
    onlineUsers.set(userId, (onlineUsers.get(userId) || 0) + 1);
    broadcastOnlineUsers();

    //typing indicator, sent only to receiver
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


//behind vercel/render proxy the real client ip is in x-forwarded-for
if (process.env.VERCEL || process.env.RENDER) app.set('trust proxy', 1);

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

//unknown routes
app.use((req, res) => {
    res.status(404).json({ success: false, message: "Route not found" });
});

//error handler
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

//vercel imports the server instead of running it, tests start it themselves
if (!process.env.VERCEL && process.env.NODE_ENV !== 'test') {
    server.listen(PORT, () => {
        console.log(`Server is running on port ${PORT}`);
    });
}

export default server; //for vercel
