import { createApp } from './app.js';
const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || '0.0.0.0';
createApp({ dbPath: process.env.DATABASE_PATH || './data/watchlist.sqlite' }).listen(port, host, () => console.log(`Watchlist server listening on ${host}:${port}`));
