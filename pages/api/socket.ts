import { NextApiRequest, NextApiResponse } from 'next';

// Socket.io is initialized in server.js
// This endpoint is just for compatibility
export default function handler(req: NextApiRequest, res: NextApiResponse) {
  res.status(200).json({ status: 'Socket server is running' });
}
