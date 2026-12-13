import { Client } from '@colyseus/sdk';
import assert from 'node:assert/strict';
import { setTimeout as wait } from 'node:timers/promises';
import { spawn } from 'node:child_process';
import { once } from 'node:events';

const server = spawn(process.execPath, ['--import','tsx','server/src/index.ts'], {
  env: {...process.env, HOST:'127.0.0.1', PORT:'15987', DEDUPE_BY_IP:'0'},
  stdio: ['ignore','pipe','inherit']
});
const client = () => new Client('ws://127.0.0.1:15987');
async function join(intent, spectate = false) {
  const room = await client().join('match',{name:intent, intent, spectate});
  room.onMessage('fx',()=>{});
  await wait(100);
  return room;
}
try {
  const [line] = await once(server.stdout,'data');
  assert.match(line.toString(), /MA-BALL server/);
  const status = async () => (await fetch('http://127.0.0.1:15987/arena-status')).json();
  assert.deepEqual(await status(), { hosted:false, playing:false });
  await assert.rejects(client().create('match'), /invalid method/);
  await assert.rejects(join('join'),/No host yet/);
  const host = await join('host');
  await assert.rejects(join('host'),/Arena already hosted/);
  const viewer = await join('join',true);
  const player = await join('join');
  assert.equal(host.roomId, player.roomId);
  player.send('start');
  await wait(150);
  assert.equal(host.state.phase,'lobby');
  host.send('start');
  await wait(200);
  assert.equal(player.state.phase,'countdown');
  assert.deepEqual(await status(), { hosted:true, playing:true });
  await host.leave();
  await wait(150);
  assert.equal(player.state.hostId,player.sessionId);
  assert.notEqual(player.state.phase,'lobby');
  await player.leave();
  await wait(150);
  assert.equal(viewer.state.phase,'lobby');
  assert.equal(viewer.state.players.size,1);
  viewer.send('start');
  await wait(150);
  assert.equal(viewer.state.phase,'lobby');
  await viewer.leave();
  await wait(100);
  const next = await join('host');
  assert.equal(next.state.phase,'lobby');
  next.send('start');
  await wait(150);
  next.reconnection.enabled = false;
  await next.leave(false);
  await wait(150);
  assert.deepEqual(await status(), { hosted:false, playing:false });
  console.log('Arena lifecycle passed');
} finally {
  server.kill();
}
