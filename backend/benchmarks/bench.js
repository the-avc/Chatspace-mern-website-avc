//measures the numbers shown in README, run with: npm run bench
//uses a temporary in-memory mongodb, never the real database
import { spawn } from 'child_process';
import { fileURLToPath } from 'url';
import os from 'os';
import mongoose from 'mongoose';
import jwt from 'jsonwebtoken';
import { io } from 'socket.io-client';
import { MongoMemoryServer } from 'mongodb-memory-server';
import { User } from '../models/user-model.js';
import { Message } from '../models/message-model.js';

const USERS = 100;
const SECONDS = 15;
const RUNS = 3;
const CHAT_LENGTH = 1000;
const PORT = 5056;
const SECRET = 'bench-access-secret';
const url = `http://127.0.0.1:${PORT}`;

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const percentile = (sorted, p) => sorted[Math.ceil((p / 100) * sorted.length) - 1];

const makeUsers = async (count) => {
    const users = await User.insertMany(Array.from({ length: count }, (_, i) => ({
        fullName: `User ${i}`, email: `user${i}-${Date.now()}@bench.com`, password: 'x',
    })));
    return users.map((user) => ({ id: user.id, token: jwt.sign({ id: user.id }, SECRET) }));
};

//every user sends 1 message per second to a random user, measures send -> receive time
const loadTest = async () => {
    const users = await makeUsers(USERS);
    const waiting = new Map(); //sent but not received yet
    const times = [];
    let sent = 0;
    let lastSent = 0;

    await Promise.all(users.map((user) => new Promise((resolve, reject) => {
        user.socket = io(url, { auth: { token: user.token }, transports: ['websocket'], forceNew: true });
        user.socket.on('connect', resolve);
        user.socket.on('connect_error', reject);
        user.socket.on('newMessage', (msg) => {
            if (msg.receiverId !== user.id || !waiting.has(msg.text)) return;
            times.push(performance.now() - waiting.get(msg.text));
            waiting.delete(msg.text);
        });
    })));

    const start = performance.now();
    await Promise.all(users.map(async (user, index) => {
        await wait(Math.random() * 1000); //spread users over the second
        for (let i = 0; i < SECONDS; i++) {
            const to = users[(index + 1 + Math.floor(Math.random() * (USERS - 1))) % USERS];
            const text = `message ${++sent}`;
            lastSent = performance.now();
            waiting.set(text, lastSent);
            fetch(`${url}/api/messages/send/${to.id}`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${user.token}` },
                body: JSON.stringify({ text }),
            }).then((res) => res.arrayBuffer()).catch(() => { });
            await wait(1000);
        }
    }));
    const rate = sent / ((lastSent - start) / 1000);
    await wait(1000); //last messages arrive
    users.forEach((user) => user.socket.disconnect());

    times.sort((a, b) => a - b);
    const ms = (p) => `${percentile(times, p).toFixed(0)} ms`;
    console.log(`| ${USERS} | ${rate.toFixed(0)} | ${times.length}/${sent} (${((times.length / sent) * 100).toFixed(1)}%) | ${ms(50)} | ${ms(95)} | ${ms(99)} |`);
};

//data downloaded when a long chat is opened, whole chat vs latest page
const paginationTest = async () => {
    const [a, b] = await makeUsers(2);
    await Message.insertMany(Array.from({ length: CHAT_LENGTH }, (_, i) => ({
        senderId: i % 2 ? a.id : b.id,
        receiverId: i % 2 ? b.id : a.id,
        text: `message number ${i} with some typical chat length text here`,
        image: '',
        seen: true,
    })));

    const getPage = async (before = '') => {
        const res = await fetch(`${url}/api/messages/${b.id}?before=${before}`, { headers: { Authorization: `Bearer ${a.token}` } });
        return res.text();
    };
    const firstPage = await getPage();
    let page = JSON.parse(firstPage);
    let messages = page.messages;
    while (page.hasMore) {
        page = JSON.parse(await getPage(messages[0]._id));
        messages = [...page.messages, ...messages];
    }

    //before v4.5.0 the api sent every message in one response
    const before = Buffer.byteLength(JSON.stringify({ success: true, messages }));
    const after = Buffer.byteLength(firstPage);
    console.log(`\nOpening a chat with ${messages.length} messages: ${(before / 1000).toFixed(1)} kB (whole chat) -> ${(after / 1000).toFixed(1)} kB (latest page), ${((1 - after / before) * 100).toFixed(1)}% less`);
};

const mongo = await MongoMemoryServer.create();
const uri = mongo.getUri().replace(/\/$/, '');
const server = spawn(process.execPath, [fileURLToPath(new URL('../server.js', import.meta.url))], {
    cwd: os.tmpdir(), //so the real .env is not loaded
    env: {
        ...process.env,
        PORT,
        NODE_ENV: 'production',
        MONGODB_URI: uri,
        JWT_SECRET_KEY: SECRET,
        JWT_REFRESH_SECRET_KEY: 'bench-refresh-secret',
        ADMIN_ID: new mongoose.Types.ObjectId().toString(), //same db queries as production
    },
    stdio: ['ignore', 'ignore', 'inherit'],
});

try {
    await mongoose.connect(`${uri}/chat-app`);
    for (let i = 0; i < 60; i++) {
        if (server.exitCode !== null) throw new Error('Server did not start');
        const ready = await fetch(`${url}/api/status`).then((res) => res.ok).catch(() => false);
        if (ready) break;
        await wait(250);
    }

    console.log(`${USERS} users online, each sends 1 message per second for ${SECONDS} seconds, ${RUNS} runs\n`);
    console.log('| Users | Messages/sec | Delivered | p50 | p95 | p99 |');
    console.log('|---|---|---|---|---|---|');
    for (let i = 0; i < RUNS; i++) await loadTest();
    await paginationTest();
} finally {
    await mongoose.disconnect();
    server.kill();
    await mongo.stop();
}
