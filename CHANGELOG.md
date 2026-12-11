# Changelog

All notable changes to ChatSpace are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project uses [Semantic Versioning](https://semver.org/):
`MAJOR` for breaking changes, `MINOR` for new features, `PATCH` for fixes.

## [4.7.0] - 2026-12-11

### Changed
- Backend moved from Vercel functions to a Render web service: one long-running server, so
  Socket.IO rooms, online presence, typing, read receipts and AI streaming work reliably.
- Frontend `/api` rewrite now points to the Render backend; `backend/vercel.json` removed.
- README deployment section updated (hosting, env, free-tier sleep note).

## [4.6.1] - 2026-12-11

### Fixed
- Live site: users were logged out on page refresh / after 15 minutes because the refresh cookie was
  cross-site (`*.vercel.app` frontend and backend are different sites). API calls now go through a
  same-site `/api` rewrite on Vercel (Vite proxy in development); Socket.IO still connects directly.
- Live site: every request reached the backend as `127.0.0.1`, so the login rate limit was shared by
  all users (20 attempts could lock everyone out). The server now trusts Vercel's proxy and the limit is
  keyed per IP + account.

### Changed
- Backend runs as a normal long-lived server in production unless it is on Vercel (prepares the move
  to Render); trusts Render's proxy as well. Requires Node 20+.

## [4.6.0] - 2026-12-11

### Added
- Backend test suite: 33 Vitest + Supertest tests (auth, token rotation, validation, uploads,
  pagination, rate limits, socket delivery, presence, typing, read receipts) on an in-memory MongoDB.
- GitHub Actions CI: backend tests plus frontend lint and build on every push and pull request.
- `npm run icons` (frontend) generates an icon subset with only the icons the app uses.
- README rewritten: architecture diagram, socket events, testing, measured performance.

### Changed
- CSS bundle 1,158 KB -> 37.8 KB and production build 16 MB -> 1.6 MB (icon font subsetting).
- The animated background loads in its own Suspense, so pages render without waiting for three.js,
  and it is replaced by a static gradient when the user prefers reduced motion.
- ESLint passes with no errors (unused `react-bits` copies excluded, context files allowed to export providers).

### Fixed
- Refresh tokens issued within the same second were identical, which defeated reuse detection
  (each refresh token now has a unique `jwtid`). Found by the new tests.

## [4.5.0] - 2026-12-11

### Added
- Message pagination: opening a chat loads the latest 30 messages; scrolling to the top loads
  older ones (`GET /api/messages/:userId?before=<msgId>&limit=30`, returns `hasMore`), keeping
  the scroll position.

### Changed
- Messages are paged by `_id` with a `{ senderId, receiverId, _id }` index.
- Auto-scroll to bottom only happens when a new message is added, not when older ones load.
- Code comments aligned with the project's existing style.

## [4.4.0] - 2026-12-11

### Added
- Typing indicator: "typing…" shows in the chat header and in the sidebar while the other
  person types. Events are relayed only to the recipient, with the sender id taken from the
  authenticated socket; it clears itself after 3s idle (sender) / 5s safety timeout (receiver).
- Live read receipts: your messages show ✓ when sent and turn ✓✓ the moment the other person
  opens the chat or reads a new message (`messagesSeen` socket event, no extra database fields).

### Changed
- Personal interview-prep notes (`multerchat.md`, `socketchat.md`, `tokenchat.md`) are no longer
  tracked in the repository.

## [4.3.0] - 2026-12-11

### Added
- AI replies stream in live, word by word, over the existing Socket.IO connection
  (typing dots until the first words arrive, blinking caret while streaming).
- AI messages render Markdown (bold, lists, code blocks, tables, links) via `react-markdown`;
  raw HTML is never rendered and links open in a new tab.
- The user's message appears instantly while Alison replies; on failure the text is restored to the input.

### Changed
- AI uses low reasoning effort and a 1,024-token reply cap for faster, bounded responses.
- Input is disabled while an AI reply is in progress (one reply at a time).

## [4.2.0] - 2026-12-11

### Added
- AI assistant (Alison) now remembers the recent conversation: the last 20 messages
  (up to 8,000 characters) are sent as context with every prompt.
- App version shown in the footer is read automatically from `package.json`.

## [4.1.1] - 2026-12-11

### Security
- Signup no longer returns the password hash or refresh token.
- Login/signup inputs are validated as strings (blocks NoSQL operator injection like `{"$ne": null}`).
- Rate limiting: 20 login/signup attempts per 15 min per IP; 10 AI prompts per minute per user.
- Only the receiver can mark a message as seen.
- User list no longer exposes other users' email addresses.
- AI model and system prompt are fixed server-side; prompts capped at 2,000 characters.
- Image uploads restricted to JPG/PNG/WEBP/GIF (SVG blocked).
- Socket auth token is no longer accepted from the URL query string.
- Security headers via `helmet`; all errors returned as JSON without stack traces.
- Startup check for required env variables and distinct JWT secrets.
- Upgraded Mongoose 8 → 9 (fixes critical MongoDB driver advisories) and patched vulnerable dependencies.

### Fixed
- Random logouts caused by parallel token refreshes (refresh is now single-flight).
- Socket reconnects after 15 minutes failed with an expired token.
- Unread message counts were always 0 (wrong field names; now a single aggregation).
- Closing one browser tab marked the user offline for all tabs (socket rooms per user).
- Disabling image uploads also blocked text messages and profile edits.
- Crash on upload-disabled path (missing `fs` import).
- Logout failed when the access token had expired.
- Page refresh briefly redirected through `/login`.
- User model timestamps were never saved; email is now unique, lowercase and trimmed.
- AI assistant broken after Groq retired `llama-3.1-8b-instant` (now `openai/gpt-oss-20b`, configurable via `GROQ_MODEL`).
- Socket listener leak, hardcoded AI assistant id, unstable list keys, wrong file `accept` types.

### Added
- `npm run dev` in `backend` auto-restarts the server on file changes (`node --watch`).

## [4.1.0] - 2026-12-11

### Added
- Short-lived access tokens (15 min) with refresh tokens in an httpOnly cookie; no token in `localStorage`.
- `/api/auth/refresh-token` and `/api/auth/logout` endpoints, refresh-token rotation with reuse detection.
- Shared axios instance with automatic token refresh.
- CORS restricted to `FRONTEND_URL`.

## [3.1.0] - 2025-12-07

Original release: real-time 1:1 chat (React, Express, Socket.IO, MongoDB), JWT auth,
Cloudinary image messages, Groq-powered AI assistant with admin on/off switch,
animated backgrounds.

[4.7.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.6.1...v4.7.0
[4.6.1]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.6.0...v4.6.1
[4.6.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.5.0...v4.6.0
[4.5.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.4.0...v4.5.0
[4.4.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.3.0...v4.4.0
[4.3.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.2.0...v4.3.0
[4.2.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.1.1...v4.2.0
[4.1.1]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v4.1.0...v4.1.1
[4.1.0]: https://github.com/the-avc/Chatspace-mern-website-avc/compare/v3.1.0...v4.1.0
[3.1.0]: https://github.com/the-avc/Chatspace-mern-website-avc/releases/tag/v3.1.0
