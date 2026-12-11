import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import { startServer, signup } from './helpers.js';

let app;
beforeAll(async () => { app = await startServer(); });
afterAll(async () => { await app.stop(); });

describe('signup', () => {
    it('creates a user without leaking password or refresh token', async () => {
        const res = await request(app.url).post('/api/auth/signup')
            .send({ fullName: 'Alice', email: 'alice@test.com', password: 'secret123', profilePic: 'javascript:alert(1)' });
        expect(res.status).toBe(201);
        expect(res.body.token).toBeTruthy();
        expect(res.body.userData).not.toHaveProperty('password');
        expect(res.body.userData).not.toHaveProperty('refreshToken');
        expect(res.body.userData.profilePic).toBe('');
        expect(res.body.userData.createdAt).toBeTruthy();
        expect(res.headers['set-cookie'][0]).toMatch(/refreshToken=.*HttpOnly/i);
    });

    it('rejects a duplicate email in any case', async () => {
        const res = await request(app.url).post('/api/auth/signup')
            .send({ fullName: 'Alice 2', email: 'ALICE@test.com', password: 'secret123' });
        expect(res.status).toBe(400);
    });

    it.each([
        [{ fullName: 'Bob', email: { $ne: null }, password: 'secret123' }, 'non-string email'],
        [{ fullName: 'Bob', email: 'not-an-email', password: 'secret123' }, 'invalid email'],
        [{ fullName: 'Bob', email: 'bob@test.com', password: '123' }, 'short password'],
        [{ fullName: 'Bo', email: 'bob@test.com', password: 'secret123' }, 'short name'],
    ])('rejects %#: %s', async (body) => {
        const res = await request(app.url).post('/api/auth/signup').send(body);
        expect(res.status).toBe(400);
    });
});

describe('login', () => {
    it('logs in with case-insensitive email', async () => {
        const res = await request(app.url).post('/api/auth/login')
            .send({ email: '  Alice@Test.com ', password: 'secret123' });
        expect(res.status).toBe(200);
        expect(res.body.userData).not.toHaveProperty('password');
    });

    it('rejects wrong password', async () => {
        const res = await request(app.url).post('/api/auth/login').send({ email: 'alice@test.com', password: 'wrongpass' });
        expect(res.status).toBe(400);
    });

    it('blocks nosql operator injection', async () => {
        const res = await request(app.url).post('/api/auth/login').send({ email: { $ne: null }, password: { $ne: null } });
        expect(res.status).toBe(400);
    });
});

describe('tokens', () => {
    it('requires a token for protected routes', async () => {
        const res = await request(app.url).get('/api/messages/users');
        expect(res.status).toBe(401);
    });

    it('rotates refresh token and detects reuse', async () => {
        const { cookie } = await signup(app.url);
        const first = await request(app.url).post('/api/auth/refresh-token').set('Cookie', cookie);
        expect(first.status).toBe(200);
        expect(first.body.token).toBeTruthy();
        expect(first.body.userData).not.toHaveProperty('refreshToken');
        const newCookie = first.headers['set-cookie'][0].split(';')[0];

        //old token used again -> rejected and session ended
        const reused = await request(app.url).post('/api/auth/refresh-token').set('Cookie', cookie);
        expect(reused.status).toBe(401);
        const after = await request(app.url).post('/api/auth/refresh-token').set('Cookie', newCookie);
        expect(after.status).toBe(401);
    });

    it('logs out without an access token', async () => {
        const { cookie } = await signup(app.url);
        const res = await request(app.url).post('/api/auth/logout').set('Cookie', cookie);
        expect(res.status).toBe(200);
        const refresh = await request(app.url).post('/api/auth/refresh-token').set('Cookie', cookie);
        expect(refresh.status).toBe(401);
    });
});

describe('profile', () => {
    it('updates text fields without an image', async () => {
        const { token } = await signup(app.url, 'Carol');
        const res = await request(app.url).put('/api/auth/update-profile')
            .set('Authorization', `Bearer ${token}`).send({ bio: 'new bio' });
        expect(res.status).toBe(200);
        expect(res.body.updatedUser.bio).toBe('new bio');
        expect(res.body.updatedUser.fullName).toBe('Carol');
    });

    it('rejects a too short name', async () => {
        const { token } = await signup(app.url);
        const res = await request(app.url).put('/api/auth/update-profile')
            .set('Authorization', `Bearer ${token}`).send({ fullName: 'ab' });
        expect(res.status).toBe(400);
    });
});
