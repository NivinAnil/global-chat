# Local Chat Application

A real-time chat application built with Next.js, Socket.io, and Redis. No login required - just enter your name and start chatting!

## Features

- 🚀 Real-time messaging with WebSocket
- 💾 Redis storage (messages auto-expire after 1 hour)
- 🎨 Modern, responsive UI
- 🔌 No authentication required - just a name
- ☁️ Ready for Vercel deployment

## Prerequisites

- Node.js 18+ installed
- Upstash Redis account (free tier available)

## Setup

1. **Install dependencies:**

   ```bash
   npm install
   ```

2. **Set up Upstash Redis:**
   - Go to [Upstash Console](https://console.upstash.com/)
   - Create a new Redis database
   - Copy the REST URL and REST Token

3. **Create environment variables:**

   ```bash
   cp .env.example .env.local
   ```

   Then edit `.env.local` and add your Upstash credentials:

   ```env
   UPSTASH_REDIS_REST_URL=your_upstash_redis_url
   UPSTASH_REDIS_REST_TOKEN=your_upstash_redis_token
   ```

4. **Run the development server:**

   ```bash
   npm run dev
   ```

5. **Open your browser:**
   Navigate to [http://localhost:3000](http://localhost:3000)

## Deployment to Vercel

⚠️ **Important:** Vercel's serverless functions do not support persistent WebSocket connections. See [DEPLOYMENT.md](./docs/DEPLOYMENT.md) for detailed deployment options.

### Quick Start

1. **Push code to GitHub:**
   ```bash
   git add .
   git commit -m "Prepare for deployment"
   git push origin main
   ```

2. **Deploy via Vercel Dashboard:**
   - Go to [Vercel Dashboard](https://vercel.com/dashboard)
   - Click "Add New..." → "Project"
   - Import your GitHub repository
   - Add environment variables:
     - `UPSTASH_REDIS_REST_URL`
     - `UPSTASH_REDIS_REST_TOKEN`
   - Click "Deploy"

3. **For WebSocket support:** Deploy to a platform that supports WebSocket:
   - **Render.com** (Recommended - 750 free hours/month) ⭐
   - **Fly.io** (Free tier - 3GB storage)
   - **Replit** (Free - easiest setup)
   - See [DEPLOYMENT.md](./docs/DEPLOYMENT.md) for complete instructions

### Deployment Options

- **Frontend Only (Vercel):** Fast CDN, but WebSocket won't work
- **Full Stack (Railway/Render):** WebSocket works, single deployment
- **Hybrid (Vercel + Railway):** Best of both worlds (recommended)

See [DEPLOYMENT.md](./docs/DEPLOYMENT.md) for detailed deployment guide.

## Project Structure

```text
├── components/
│   └── Chat.tsx          # Main chat component
├── lib/
│   ├── redis.ts          # Redis utilities
│   └── socket.ts         # Socket.io client
├── pages/
│   ├── api/
│   │   └── socket.ts     # WebSocket server
│   ├── _app.tsx          # App wrapper
│   └── index.tsx         # Home page
├── styles/
│   └── globals.css       # Global styles
└── server.js             # Custom Next.js server
```

## Technologies Used

- **Next.js** - React framework
- **Socket.io** - WebSocket communication
- **Upstash Redis** - Serverless Redis for message storage
- **TypeScript** - Type safety
- **Tailwind CSS** (via inline styles) - Styling

## License

MIT
