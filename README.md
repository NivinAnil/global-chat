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

### Option 1: Using Vercel CLI

1. **Install Vercel CLI:**

   ```bash
   npm i -g vercel
   ```

2. **Deploy:**

   ```bash
   vercel
   ```

3. **Set environment variables in Vercel Dashboard:**
   - Go to your project settings
   - Add `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`

### Option 2: Using Vercel Dashboard

1. **Push your code to GitHub**

2. **Import project in Vercel:**
   - Go to [Vercel Dashboard](https://vercel.com/dashboard)
   - Click "New Project"
   - Import your GitHub repository

3. **Configure environment variables:**
   - In project settings, go to "Environment Variables"
   - Add:
     - `UPSTASH_REDIS_REST_URL` = your Upstash Redis REST URL
     - `UPSTASH_REDIS_REST_TOKEN` = your Upstash Redis REST Token

4. **Deploy!**

### Important Note for WebSocket on Vercel

Vercel's serverless functions have limitations with WebSocket connections. For production deployment, consider:

1. **Using a separate WebSocket service** (like Pusher, Ably, or a dedicated WebSocket server)
2. **Using Server-Sent Events (SSE)** instead of WebSocket
3. **Deploying the WebSocket server separately** on a platform like Railway, Render, or Fly.io

The current setup works great for local development. For production, you may need to adapt the WebSocket implementation based on your hosting choice.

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
