import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, signup, connectSocket, nextEvent, wait } from './helpers.js';

let app, alice, bob, carol;
const sockets = [];
const connect = async (user) => {
    const socket = await connectSocket(app.url, user.token);
    sockets.push(socket);
    return socket;
};

beforeAll(async () => {
    app = await startServer();
    alice = await signup(app.url, 'Alice');
    bob = await signup(app.url, 'Bob');
    carol = await signup(app.url, 'Carol');
});
afterAll(async () => {
    sockets.forEach((s) => s.disconnect());
    await app.stop();
});

describe('connection', () => {
    it('rejects a bad token', async () => {
        await expect(connectSocket(app.url, 'garbage')).rejects.toThrow(/Authentication error/);
    });
});

describe('messages', () => {
    it('delivers to every tab of the receiver only', async () => {
        const bob1 = await connect(bob);
        const bob2 = await connect(bob);
        const carol1 = await connect(carol);
        const events = [nextEvent(bob1, 'newMessage'), nextEvent(bob2, 'newMessage'), nextEvent(carol1, 'newMessage', 500)];
        await request(app.url).post(`/api/messages/send/${bob.user._id}`)
            .set('Authorization', `Bearer ${alice.token}`).send({ text: 'hi bob' });
        const [first, second, other] = await Promise.all(events);
        expect(first.text).toBe('hi bob');
        expect(second.text).toBe('hi bob');
        expect(other).toBeNull();
    });
});

describe('online users', () => {
    it('stays online until the last tab closes', async () => {
        const watcher = await connect(carol);
        let online = [];
        watcher.on('getOnlineUsers', (ids) => { online = ids; });
        const tab1 = await connectSocket(app.url, alice.token);
        const tab2 = await connectSocket(app.url, alice.token);
        await wait(200);
        expect(online).toContain(alice.user._id);
        tab1.disconnect();
        await wait(200);
        expect(online).toContain(alice.user._id);
        tab2.disconnect();
        await wait(200);
        expect(online).not.toContain(alice.user._id);
    });
});

describe('typing', () => {
    it('relays only to the receiver with the real sender id', async () => {
        const a = await connect(alice);
        const b = await connect(bob);
        const c = await connect(carol);

        const toBob = nextEvent(b, 'typing');
        const toCarol = nextEvent(c, 'typing', 300);
        a.emit('typing', { to: bob.user._id, isTyping: true });
        expect(await toBob).toEqual({ from: alice.user._id, isTyping: true });
        expect(await toCarol).toBeNull();

        //spoofed sender is replaced by the real one
        const spoof = nextEvent(b, 'typing');
        c.emit('typing', { to: bob.user._id, isTyping: true, from: alice.user._id });
        expect((await spoof).from).toBe(carol.user._id);

        //bad payloads are ignored
        const self = nextEvent(a, 'typing', 300);
        a.emit('typing', { to: alice.user._id, isTyping: true });
        a.emit('typing', null);
        a.emit('typing', { to: { $ne: 1 } });
        expect(await self).toBeNull();
    });
});

describe('read receipts', () => {
    it('notifies the sender once when messages are seen', async () => {
        const a = await connect(alice);
        await request(app.url).post(`/api/messages/send/${carol.user._id}`)
            .set('Authorization', `Bearer ${alice.token}`).send({ text: 'seen?' });

        const receipt = nextEvent(a, 'messagesSeen');
        await request(app.url).get(`/api/messages/${alice.user._id}`).set('Authorization', `Bearer ${carol.token}`);
        expect(await receipt).toEqual({ by: carol.user._id });

        //nothing new -> no duplicate
        const again = nextEvent(a, 'messagesSeen', 300);
        await request(app.url).get(`/api/messages/${alice.user._id}`).set('Authorization', `Bearer ${carol.token}`);
        expect(await again).toBeNull();
    });
});
