import { schema, t, type SchemaType } from '@colyseus/schema';

// Field names mirror PlayerView / MatchView in @maball/shared.

export const PlayerS = schema(
  {
    id: t.string(),
    name: t.string(),
    isBot: t.boolean(),
    connected: t.boolean(),
    spectator: t.boolean(),
    team: t.int8(),
    inMatch: t.boolean(),
    side: t.uint8(),
    num: t.uint8(),
    x: t.float32(),
    y: t.float32(),
    vx: t.float32(),
    vy: t.float32(),
    r: t.uint8(),
    boost: t.uint8(),
    frozen: t.boolean(),
    fx: t.uint8(),
    charge: t.uint8(),
    goals: t.uint8(),
    assists: t.uint8(),
    saves: t.uint8(),
    ownGoals: t.uint8(),
    ack: t.uint32(),
    order: t.uint32(),
  },
  'Player',
);
export type PlayerS = SchemaType<typeof PlayerS>;

export const BallS = schema({ x: t.float32(), y: t.float32(), r: t.uint8() }, 'Ball');
export type BallS = SchemaType<typeof BallS>;

export const MatchS = schema(
  {
    phase: t.string(),
    mode: t.string(),
    hostId: t.string(),
    round: t.uint8(),
    roundSec: t.uint16(),
    phaseMs: t.uint16(),
    power: t.string(),
    powerMs: t.uint16(),
    powerTeam: t.int8(),
    tick: t.uint32(),
    eventMs: t.uint16(),
    nextPower: t.string(),
    maxHp: t.uint8(),
    teamHp: t.array('uint8'),
    teamWins: t.array('uint8'),
    bumper: t.array('uint8'),
    matchWinner: t.int8(),
    /** Lobby choice: bots per team (FFA: one number). */
    bots: t.array('uint8'),
    pausedBy: t.string(),
    winBy: t.string(),
    target: t.uint8(),
    sticky: t.boolean(),
    players: t.map(PlayerS),
    balls: t.array(BallS),
  },
  'MatchState',
);
export type MatchS = SchemaType<typeof MatchS>;
