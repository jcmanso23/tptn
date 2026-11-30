import { playPortugal, PortugalError } from './_lib/portugal.js';

export const config = { maxDuration: 30 };

export default async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return res.status(405).json({ error: 'Method not allowed' });
  }
  try {
    return res.status(200).json(await playPortugal(req.body || {}));
  } catch (error) {
    if (error instanceof PortugalError) return res.status(error.status).json({ error: error.message });
    console.error('Portugal campaign unavailable', { name: error.name });
    return res.status(503).json({ error: 'PORTUGAL_UNAVAILABLE' });
  }
}
