import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer } from './helpers.js';

let app;
beforeAll(async () => { app = await startServer(); });
afterAll(async () => { await app.stop(); });

describe('auth rate limit', () => {
    it('blocks the 21st login attempt in 15 minutes', async () => {
        const statuses = [];
        for (let i = 0; i < 21; i++) {
            const res = await request(app.url).post('/api/auth/login').send({ email: 'x@test.com', password: 'wrongpass' });
            statuses.push(res.status);
        }
        expect(statuses.slice(0, 20).every((s) => s === 400)).toBe(true);
        expect(statuses[20]).toBe(429);
    });

    it('does not lock out other accounts from the same ip', async () => {
        const res = await request(app.url).post('/api/auth/login').send({ email: 'someone-else@test.com', password: 'wrongpass' });
        expect(res.status).toBe(400);
    });
});

describe('errors', () => {
    it('returns json for unknown routes and bad json', async () => {
        const notFound = await request(app.url).get('/api/nope');
        expect(notFound.status).toBe(404);
        expect(notFound.body.success).toBe(false);

        const badJson = await request(app.url).post('/api/messages/users')
            .set('Content-Type', 'application/json').send('{bad json');
        expect(badJson.status).toBe(400);
        expect(badJson.body.success).toBe(false);
    });

    it('sends security headers', async () => {
        const res = await request(app.url).get('/api/status');
        expect(res.headers['x-content-type-options']).toBe('nosniff');
    });
});
