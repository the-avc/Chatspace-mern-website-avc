# ChatSpace - Modern MERN Stack Chat Application

A full-featured real-time chat application built with the MERN stack, featuring a streaming AI assistant, live typing and read receipts, and media support.

![CI](https://github.com/the-avc/Chatspace-mern-website-avc/actions/workflows/ci.yml/badge.svg) ![MERN Stack](https://img.shields.io/badge/Stack-MERN-green) ![Real-time](https://img.shields.io/badge/Real--time-Socket.IO-orange) ![Version](https://img.shields.io/github/v/tag/the-avc/Chatspace-mern-website-avc?label=version)

## ✨ Features
### Core Functionality
-  **Secure JWT Authentication** - Short-lived access tokens + rotating refresh tokens in an httpOnly cookie, with token-reuse detection
-  **Real-time Messaging** - Instant messaging over authenticated Socket.IO connections, delivered to every open tab
-  **Typing Indicator & Read Receipts** - Live "typing…" and ✓ / ✓✓ seen status
-  **Message Pagination** - Latest 30 messages on open, older ones load on scroll (cursor based)
-  **Media Support** - Image uploads with validation (5MB limit, JPG/PNG/WEBP/GIF)
-  **Profile Management** - Profile updates with avatar upload
-  **Real-time Presence** - Online/offline status that stays correct across multiple tabs

### AI Assistant (Alison)
-  **Streaming Replies** - Answers stream in word by word over the existing socket
-  **Conversation Memory** - Recent chat history is sent as context
-  **Markdown Rendering** - Code blocks, lists and tables, with no raw HTML rendered
-  **Admin Controls** - Admin can switch the AI on/off for everyone in real time
-  **Rate Limited** - 10 prompts per minute per user, model fixed on the server

### Tech Stack
- **Frontend**: React 19 + Vite + TailwindCSS
- **Backend**: Node.js + Express 5 + Socket.IO
- **Database**: MongoDB with Mongoose 9
- **Authentication**: JWT (access + refresh) with bcryptjs
- **File Upload**: Multer + Cloudinary
- **AI Integration**: Groq SDK (`openai/gpt-oss-20b`, configurable)
- **Testing & CI**: Vitest + Supertest + mongodb-memory-server (34 tests), GitHub Actions
- **Deployment**: Vercel (frontend) + Render (backend)

## 🏗️ Architecture

```mermaid
flowchart LR
    Browser["React app<br/>(axios + socket.io-client)"]
    subgraph Server["Express + Socket.IO server"]
        MW["helmet · CORS · rate limits<br/>JWT auth · multer"]
        REST["REST controllers<br/>auth · messages · ai"]
        IO["Socket.IO<br/>rooms per user"]
    end
    Mongo[("MongoDB")]
    Cloud["Cloudinary"]
    Groq["Groq API"]

    Browser -- "HTTPS (Bearer token + refresh cookie)" --> MW --> REST
    Browser <-- "WebSocket (JWT handshake)" --> IO
    REST --> Mongo
    REST --> Cloud
    REST -- "streamed completion" --> Groq
    REST -- "newMessage · messagesSeen · ai:chunk" --> IO
```

Every socket joins a room named after its user id, so an event sent to a user reaches all of their tabs.

## ✅ Security & Performance

### Security
- ✅ **Socket Authentication** - JWT verified in Socket.IO middleware against the database
- ✅ **Refresh Token Rotation** - New refresh token on every refresh; reusing an old one ends all sessions
- ✅ **Input Validation** - String-only credentials (blocks NoSQL operator injection), email/password/length checks
- ✅ **Rate Limiting** - 20 login/signup attempts per 15 min per IP + account, 10 AI prompts per minute per user
- ✅ **No Data Leaks** - Password hash and refresh token never returned; other users' emails never exposed
- ✅ **Upload Security** - Client & server validation, SVG blocked, temp files always cleaned up
- ✅ **Hardened Server** - helmet headers, CORS bound to `FRONTEND_URL`, JSON errors without stack traces

### Performance
| Metric | Result |
|---|---|
| Load test: 100 concurrent users, ~100 msgs/s | **100% delivered, p95 < 50 ms** |
| Same message flow against MongoDB Atlas (30 users, 15 msgs/s) | **100% delivered, p50 ~300 ms** |
| Opening a 1,000-message chat (pagination) | **290 kB → 8.7 kB** downloaded (97% less) |
| CSS bundle (icon subsetting) | **1,186 kB → 38.7 kB** (97% less) |
| Production build | **16 MB → 1.6 MB** |
| AI reply, time until first words appear (8 prompts) | **~0.6 s** (p50) |

*Run it yourself:* `npm install`, then `npm run bench` in `backend/` (about a minute, the first run also downloads a MongoDB binary) repeats the load test and the 1,000-message chat test, see [`bench.js`](backend/benchmarks/bench.js). CI also runs it on every push and shows the result in the run summary.

*How these were measured:* the load test runs the server as its own process with an in-memory MongoDB, and 100 Socket.IO clients that each send one message per second and measure send → receive time, all on one 8 GB Windows laptop. The Atlas row was measured the same way against the cloud database. CSS size is what `npm run build` prints and build size is the `dist` folder, for `v4.5.0` (before) and `v4.6.0` (after).

- **Icon subsetting** - `npm run icons` keeps only the icons the app uses (fonts went from ~1 MB to under 3 KB)
- **Lazy Loading** - Pages, the animated background and the markdown renderer load on demand; the background no longer blocks the first render
- **Indexed Queries** - Indexes for conversation paging and unread counts (one aggregation instead of a query per user)
- **Disk Storage Uploads** - Multer disk storage + Cloudinary with automatic cleanup

## 📁 Project Structure

```
chat-app/
├── README.md
├── CHANGELOG.md                # Version history
├── .github/workflows/ci.yml    # Tests, lint and build on every push
├── backend/                    # Node.js/Express server
│   ├── server.js              # Express app + Socket.IO
│   ├── vitest.config.js
│   ├── benchmarks/bench.js    # Load test + pagination benchmark
│   ├── controllers/
│   │   ├── ai-controllers.js  # Streaming AI chat + memory
│   │   ├── message-controllers.js
│   │   └── user-controllers.js
│   ├── lib/
│   │   ├── cloudinary.js      # Cloudinary configuration
│   │   ├── db.js              # MongoDB connection
│   │   └── util.js            # JWT utilities
│   ├── middlewares/
│   │   ├── auth.js            # JWT verification (HTTP + socket)
│   │   ├── multer.js          # File upload handling
│   │   └── rate-limit.js      # Login / AI rate limits
│   ├── models/
│   │   ├── message-model.js
│   │   └── user-model.js
│   ├── routes/
│   │   ├── ai-routes.js
│   │   ├── messages-routes.js
│   │   └── user-routes.js
│   └── tests/                 # Vitest + Supertest suites
└── frontend/                  # React application
    ├── vite.config.js
    ├── scripts/build-icons.js # Generates the icon subset
    ├── context/
    │   ├── AuthContext.jsx    # Auth, tokens and socket connection
    │   ├── AiContext.jsx      # AI on/off state
    │   └── ChatContext.jsx    # Messages, typing, read receipts, paging
    ├── src/
    │   ├── App.jsx
    │   ├── components/
    │   │   ├── ChatContainer.jsx
    │   │   ├── AiMessage.jsx  # Markdown + streaming bubble
    │   │   ├── Sidebar.jsx
    │   │   ├── RightSidebar.jsx
    │   │   ├── Silk/          # Animated background
    │   │   └── TextType/      # Typing text effect
    │   ├── pages/
    │   │   ├── HomePage.jsx
    │   │   ├── LoginPage.jsx
    │   │   └── ProfilePage.jsx
    │   ├── lib/
    │   │   ├── axiosInstance.js # Token refresh interceptor
    │   │   ├── ai.js
    │   │   └── utils.js
    │   └── assets/icons/      # Generated icon subset
    └── public/
```

## API Endpoints

### Authentication
- `POST /api/auth/signup` - Register new user
- `POST /api/auth/login` - Login user
- `POST /api/auth/refresh-token` - Refresh access token (httpOnly cookie)
- `POST /api/auth/logout` - Logout user (clears cookie and revokes server token)
- `GET /api/auth/get-profile` - Get current user (protected)
- `PUT /api/auth/update-profile` - Update profile with avatar (protected)

### Messages (Protected)
- `GET /api/messages/users` - Users for sidebar + unread counts
- `GET /api/messages/:userId?before=<msgId>&limit=30` - Conversation page (returns `hasMore`)
- `POST /api/messages/send/:userId` - Send message (text/image)
- `PUT /api/messages/seen/:msgId` - Mark message as read

### AI Assistant (Protected)
- `POST /api/ai/chat` - Send `{ prompt, requestId }`; reply streams as `ai:chunk` socket events
- `POST /api/ai/limiter` - Toggle AI globally (admin only)
- `GET /api/ai/limiter` - Get the AI availability status

### Health
- `GET /api/status` - Basic server health check

### Socket Events
| Event | Direction | Payload |
|---|---|---|
| `getOnlineUsers` | server → all | array of online user ids |
| `newMessage` | server → receiver | message |
| `typing` | client → server → receiver | `{ to, isTyping }` / `{ from, isTyping }` |
| `messagesSeen` | server → sender | `{ by }` |
| `ai:chunk` | server → user | `{ requestId, delta }` |
| `aiStatusChanged` | server → all | `true` / `false` |

**Note:**
- Protected endpoints require `Authorization: Bearer <token>` header.
- Refresh tokens are stored in an httpOnly cookie; frontend uses `withCredentials: true` (configured in `frontend/src/lib/axiosInstance.js`).

## 🛠️ Installation & Setup

### Backend Setup

1. **Navigate and install dependencies**
   ```powershell
   cd backend
   npm install
   ```
2. **Create environment file** (`backend/.env`, see `.env.example`)
   ```powershell
   # Server Configuration
   PORT=5000
   FRONTEND_URL=http://localhost:5173
   
   # Database
   MONGODB_URI=mongodb://localhost:27017
   
   # JWT Configuration (the two secrets must be different)
   JWT_SECRET_KEY=your-access-token-secret
   JWT_REFRESH_SECRET_KEY=your-refresh-token-secret
   ACCESS_TOKEN_EXPIRY=15m
   REFRESH_TOKEN_EXPIRY=7d
   
   # Cloudinary Configuration
   CLOUDINARY_CLOUD_NAME=your-cloud-name
   CLOUDINARY_API_KEY=your-api-key
   CLOUDINARY_API_SECRET=your-api-secret
   
   # AI Configuration
   GROQ_API_KEY=your-groq-api-key
   GROQ_MODEL=openai/gpt-oss-20b
   AI_ASSISTANT_ID=ai-assistant-user-id
   AI_ENABLED=true

   # Admin Configuration
   ADMIN_ID=admin-user-id
   ```
3. **Start the backend server**
   ```powershell
   npm run dev     # restarts on file changes
   npm start       # plain start
   ```

### Frontend Setup

1. **Navigate and install dependencies**
   ```powershell
   cd frontend
   npm install
   ```
2. **Create environment file** (`frontend/.env`)
   ```powershell
   # Backend Connection
   VITE_BACKEND_URL='http://localhost:5000'
   
   # User IDs
   VITE_ADMIN_ID=admin-user-id
   VITE_AI_ASSISTANT_ID=ai-assistant-user-id
   
   # Feature Flags
   VITE_AI_ENABLED=true
   ```
3. **Start the development server**
   ```powershell
   npm run dev
   ```
4. **After adding a new `fi fi-…` icon**
   ```powershell
   npm run icons
   ```

## 🚀 Deployment

Live at **https://chatspace-avc.vercel.app**. Both parts redeploy on every push to `main`.

| Part | Host | Why |
|---|---|---|
| Frontend | Vercel | Static React build + `/api` rewrite |
| Backend | Render (web service, root `backend`, `npm ci --omit=dev`, `npm start`) | One long-running server, needed for Socket.IO rooms, presence and streaming |

- The frontend's `vercel.json` rewrites `/api/*` to the backend, so API calls are same-site and the httpOnly refresh cookie works (in development, Vite's proxy does the same).
- Socket.IO connects directly to `VITE_BACKEND_URL` and authenticates with the access token.
- Backend env must include `FRONTEND_URL` (CORS), both JWT secrets and `NODE_ENV=production`; health check path is `/api/status`.
- The backend runs on Render's free tier, so after ~15 minutes without traffic it sleeps and the first request can take up to a minute.

## 🧪 Testing

```powershell
cd backend
npm test
```

34 tests cover auth, token rotation, validation, uploads, pagination, rate limiting, socket delivery, presence, typing and read receipts. They run against an in-memory MongoDB, so no database setup is needed. The same tests run on every push through GitHub Actions, together with the frontend lint and build.

## 📦 Versioning

The project follows [Semantic Versioning](https://semver.org/). Every release is tagged (`v4.6.0`, …) and listed in [`CHANGELOG.md`](CHANGELOG.md).

## 🤝 Contributing

1. Fork the repository
2. Create a feature branch: `git checkout -b feature-name`
3. Commit changes: `git commit -m 'Add feature'`
4. Push to branch: `git push origin feature-name`
5. Submit a pull request

## 📄 License
This project is licensed under the ISC License.

## 🙏 Acknowledgments

- Socket.IO for secure real-time communication
- Cloudinary for robust media management
- Groq for AI integration capabilities
- Multer for efficient file upload handling
- The React and Node.js communities for excellent tooling

---

**Built with ❤️ by [the-avc](https://github.com/the-avc)**
