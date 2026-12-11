import { MongoMemoryServer } from 'mongodb-memory-server';
import mongoose from 'mongoose';
import request from 'supertest';
import { io as ioClient } from 'socket.io-client';

//starts an in-memory mongodb + the app on a random port
export const startServer = async () => {
    const mongo = await MongoMemoryServer.create();
    process.env.NODE_ENV = 'test';
    process.env.MONGODB_URI = mongo.getUri().replace(/\/$/, '');
    process.env.JWT_SECRET_KEY = 'test-access-secret';
    process.env.JWT_REFRESH_SECRET_KEY = 'test-refresh-secret';
    process.env.AI_ENABLED = 'true';
    process.env.AI_ASSISTANT_ID = new mongoose.Types.ObjectId().toString();
    process.env.ADMIN_ID = new mongoose.Types.ObjectId().toString();
    delete process.env.GROQ_API_KEY;

    const { default: server } = await import('../server.js');
    await mongoose.connection.asPromise();
    await mongoose.model('User').init(); //wait for unique email index
    await new Promise((resolve) => server.listen(0, resolve));
    const url = `http://127.0.0.1:${server.address().port}`;

    const stop = async () => {
        await new Promise((resolve) => server.close(resolve));
        await mongoose.disconnect();
        await mongo.stop();
    };
    return { url, stop };
};

let count = 0;
//creates a user, returns { token, user, cookie }
export const signup = async (url, name = 'Test User') => {
    count++;
    const res = await request(url)
        .post('/api/auth/signup')
        .send({ fullName: name, email: `user${count}-${Date.now()}@test.com`, password: 'secret123' });
    return { token: res.body.token, user: res.body.userData, cookie: res.headers['set-cookie']?.[0]?.split(';')[0] };
};

//connected socket for a user
export const connectSocket = (url, token) => new Promise((resolve, reject) => {
    const socket = ioClient(url, { auth: { token }, transports: ['websocket'], forceNew: true });
    socket.on('connect', () => resolve(socket));
    socket.on('connect_error', reject);
});

//resolves with the next event payload, or null after timeout
export const nextEvent = (socket, event, timeout = 1000) => new Promise((resolve) => {
    const timer = setTimeout(() => { socket.off(event, handler); resolve(null); }, timeout);
    const handler = (data) => { clearTimeout(timer); resolve(data); };
    socket.once(event, handler);
});

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
