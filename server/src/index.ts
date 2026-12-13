import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { Server, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { MatchRoom } from './MatchRoom.ts';

const PORT = Number(process.env.PORT) || 1234;
const HOST = process.env.HOST || '0.0.0.0';
const DIST = process.env.CLIENT_DIST || path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../client/dist');

let arenaId = '';
const server = new Server({
  transport: new WebSocketTransport(),
  greet: false,
  express: app => {
    app.get('/arena-status', (_req, res) => {
      const arena = matchMaker.getLocalRoomById(arenaId) as MatchRoom | undefined;
      res.set('Cache-Control', 'no-store');
      if (!arena) return res.sendStatus(503);
      res.json({ hosted: !!arena.state.hostId, playing: arena.state.phase !== 'lobby' });
    });
    app.get('/healthz', (_req, res) => {
      res.json({ ok: true });
    });
    app.use(
      express.static(DIST, {
        setHeaders(res, file) {
          // Vite assets are content-hashed; index.html must always revalidate.
          res.setHeader('Cache-Control', file.includes(`${path.sep}assets${path.sep}`) ? 'public, max-age=31536000, immutable' : 'no-cache');
        },
      }),
    );
  },
});

// Only this process creates the persistent arena. Clients may join or reconnect.
matchMaker.controller.exposedMethods = ['join', 'reconnect'];
server.define('match', MatchRoom);
await server.listen(PORT, HOST);
arenaId = (await matchMaker.createRoom('match', {})).roomId;
console.log(`MA-BALL server on http://${HOST}:${PORT} (client: ${DIST})`);
