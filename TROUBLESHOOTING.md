# Troubleshooting WebSocket Connection

## If WebSocket is not connecting:

### 1. Check Server is Running
```bash
npm run dev
```

You should see:
```
> Ready on http://localhost:3000
Socket.io server initialized on path: /socket.io/
```

### 2. Check Browser Console
Open browser DevTools (F12) and check the Console tab. You should see:
- `Connecting to Socket.io server at: http://localhost:3000`
- `✅ Socket connected successfully! ID: [socket-id]`

### 3. Common Issues

#### Issue: "WebSocket is closed before the connection is established"
**Solution:**
- Make sure the server is running on port 3000
- Check if port 3000 is already in use: `lsof -i :3000`
- Restart the server: Stop (Ctrl+C) and run `npm run dev` again

#### Issue: Connection keeps failing
**Solution:**
- Check if Redis credentials are set in `.env.local`
- Verify the server logs for errors
- Try accessing `http://localhost:3000` in browser first

#### Issue: Messages not sending/receiving
**Solution:**
- Check browser console for connection status
- Verify the connection indicator shows "Connected" (green)
- Check server console for "Client connected" messages

### 4. Test Connection Manually

Open browser console and run:
```javascript
const socket = io('http://localhost:3000', { path: '/socket.io/' });
socket.on('connect', () => console.log('Connected!', socket.id));
socket.on('connect_error', (err) => console.error('Error:', err));
```

### 5. Check Network Tab
In browser DevTools → Network tab:
- Look for requests to `/socket.io/`
- Check if they return 200 status
- Verify WebSocket upgrade is successful

### 6. Environment Variables
Make sure `.env.local` exists with:
```
UPSTASH_REDIS_REST_URL=your_url
UPSTASH_REDIS_REST_TOKEN=your_token
```

### 7. Port Conflicts
If port 3000 is busy:
```bash
# Kill process on port 3000
lsof -ti:3000 | xargs kill -9

# Or use a different port
PORT=3001 npm run dev
```
