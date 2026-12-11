import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import mongoose from 'mongoose';
import { startServer, signup } from './helpers.js';

let app, alice, bob;
beforeAll(async () => {
    app = await startServer();
    alice = await signup(app.url, 'Alice');
    bob = await signup(app.url, 'Bob');
});
afterAll(async () => { await app.stop(); });

const send = (from, to, body) => request(app.url).post(`/api/messages/send/${to.user._id}`)
    .set('Authorization', `Bearer ${from.token}`).send(body);
const get = (as, path) => request(app.url).get(path).set('Authorization', `Bearer ${as.token}`);

describe('sending', () => {
    it('sends a text message', async () => {
        const res = await send(alice, bob, { text: 'hello bob' });
        expect(res.status).toBe(201);
        expect(res.body.newMessage.seen).toBe(false);
    });

    it.each([
        ['empty text', { text: '   ' }],
        ['too long', { text: 'x'.repeat(2001) }],
    ])('rejects %s', async (_, body) => {
        expect((await send(alice, bob, body)).status).toBe(400);
    });

    it('rejects invalid, unknown and own user id', async () => {
        const auth = { Authorization: `Bearer ${alice.token}` };
        expect((await request(app.url).post('/api/messages/send/nope').set(auth).send({ text: 'x' })).status).toBe(400);
        expect((await request(app.url).post(`/api/messages/send/${new mongoose.Types.ObjectId()}`).set(auth).send({ text: 'x' })).status).toBe(404);
        expect((await send(alice, alice, { text: 'me' })).status).toBe(400);
    });

    it('blocks uploads when admin disabled them, as json', async () => {
        const res = await request(app.url).post(`/api/messages/send/${bob.user._id}`)
            .set('Authorization', `Bearer ${alice.token}`)
            .attach('image', Buffer.from('fake'), { filename: 'a.png', contentType: 'image/png' });
        expect(res.status).toBe(403);
        expect(res.body.success).toBe(false);
    });

    it('rejects svg and non-image files', async () => {
        await mongoose.model('User').create({
            _id: process.env.ADMIN_ID, fullName: 'Admin', email: 'admin@test.com', password: 'x', uploadsEnabled: true,
        });
        for (const [name, type] of [['a.svg', 'image/svg+xml'], ['a.txt', 'text/plain']]) {
            const res = await request(app.url).post(`/api/messages/send/${bob.user._id}`)
                .set('Authorization', `Bearer ${alice.token}`)
                .attach('image', Buffer.from('<svg/>'), { filename: name, contentType: type });
            expect(res.status).toBe(400);
        }
    });
});

describe('users list', () => {
    it('hides emails and counts unseen messages', async () => {
        const res = await get(bob, '/api/messages/users');
        expect(res.status).toBe(200);
        expect(res.body.users.every((u) => !('email' in u))).toBe(true);
        expect(res.body.unseenMsgs[alice.user._id]).toBe(1);
    });
});

describe('seen', () => {
    it('only the receiver can mark a message seen', async () => {
        const msg = (await send(alice, bob, { text: 'read me' })).body.newMessage;
        const put = (as, id) => request(app.url).put(`/api/messages/seen/${id}`).set('Authorization', `Bearer ${as.token}`);
        expect((await put(alice, msg._id)).status).toBe(404);
        expect((await put(bob, 'nope')).status).toBe(400);
        expect((await put(bob, msg._id)).status).toBe(200);
    });
});

describe('pagination', () => {
    it('pages 75 messages as 30 / 30 / 15 without gaps', async () => {
        const carol = await signup(app.url, 'Carol');
        const dave = await signup(app.url, 'Dave');
        const Message = mongoose.model('Message');
        const start = Date.now() - 100 * 60000;
        await Message.insertMany(Array.from({ length: 75 }, (_, i) => ({
            _id: mongoose.Types.ObjectId.createFromTime(Math.floor((start + i * 60000) / 1000)),
            senderId: i % 2 ? carol.user._id : dave.user._id,
            receiverId: i % 2 ? dave.user._id : carol.user._id,
            text: `m${i}`,
        })));

        const p1 = await get(carol, `/api/messages/${dave.user._id}`);
        const p2 = await get(carol, `/api/messages/${dave.user._id}?before=${p1.body.messages[0]._id}`);
        const p3 = await get(carol, `/api/messages/${dave.user._id}?before=${p2.body.messages[0]._id}`);
        expect([p1.body.messages.length, p2.body.messages.length, p3.body.messages.length]).toEqual([30, 30, 15]);
        expect([p1.body.hasMore, p2.body.hasMore, p3.body.hasMore]).toEqual([true, true, false]);

        const all = [...p3.body.messages, ...p2.body.messages, ...p1.body.messages].map((m) => m.text);
        expect(all).toEqual(Array.from({ length: 75 }, (_, i) => `m${i}`));

        expect((await get(carol, `/api/messages/${dave.user._id}?limit=500`)).body.messages.length).toBe(50);
        expect((await get(carol, `/api/messages/${dave.user._id}?before=nope`)).status).toBe(400);
    });
});

describe('ai', () => {
    it('only accepts a prompt string (no groq call made)', async () => {
        process.env.GROQ_API_KEY = 'dummy';
        const chat = (body) => request(app.url).post('/api/ai/chat').set('Authorization', `Bearer ${alice.token}`).send(body);
        const injected = await chat({ messages: [{ role: 'system', content: 'evil' }], model: 'expensive-model' });
        expect(injected.status).toBe(400);
        expect((await chat({ prompt: 'x'.repeat(2001) })).status).toBe(400);
        delete process.env.GROQ_API_KEY;
    });

    it('non-admin cannot toggle the AI', async () => {
        const res = await request(app.url).post('/api/ai/limiter').set('Authorization', `Bearer ${alice.token}`).send({ enabled: false });
        expect(res.status).toBe(403);
    });
});
