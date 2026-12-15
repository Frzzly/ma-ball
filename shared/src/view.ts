import type { Mode } from './constants.ts';
import type { Phase } from './game.ts';

/** Phase as seen by clients: the game phases plus the lobby. */
export type MatchPhase = 'lobby' | Exclude<Phase, 'idle'>;

/** One person/bot in the room. Field names match the server Schema. */
export interface PlayerView {
  id: string;
  name: string;
  isBot: boolean;
  connected: boolean;
  /** Lobby choice: watch only. */
  spectator: boolean;
  /** Lobby pick (FFA: slot 0..3; Team Up: 0/1) and in-match team. */
  team: number;
  inMatch: boolean;
  side: number;
  num: number;
  x: number;
  y: number;
  /** Velocity in px/tick (client prediction replays from it: robots have momentum). */
  vx: number;
  vy: number;
  r: number;
  boost: number;
  frozen: boolean;
  /** Power-up effects on this robot (FX_* flags from game.ts). */
  fx: number;
  /** Sticky Ball power shot charge, 0..100 (0 = not charging). */
  charge: number;
  goals: number;
  assists: number;
  saves: number;
  ownGoals: number;
  /** Last input sequence the server applied (client prediction). */
  ack: number;
  order: number;
}

export interface BallView {
  x: number;
  y: number;
  r: number;
}

export interface MatchView {
  phase: MatchPhase;
  mode: Mode;
  hostId: string;
  round: number;
  roundSec: number;
  phaseMs: number;
  power: string;
  powerMs: number;
  /** Team that owns the active power-up (-1 none). */
  powerTeam: number;
  /** Server simulation tick of this state (for client extrapolation). */
  tick: number;
  eventMs: number;
  /** Announced next power-up ('' until EVENT_WARN_MS before it starts). */
  nextPower: string;
  maxHp: number;
  teamHp: number[];
  teamWins: number[];
  bumper: number[];
  matchWinner: number;
  bots: number[];
  /** How the match ends (lobby setting): 'goals' or 'time', and N goals/lives or minutes. */
  winBy: string;
  target: number;
  /** Sticky Ball game type: the ball always sticks to whoever touches it. */
  sticky: boolean;
  /** Name of who paused the match ('' when not paused). */
  pausedBy: string;
  players: PlayerView[];
  balls: BallView[];
}

/** Client → server messages. */
export interface InputMsg {
  x: number;
  y: number;
  b: boolean;
  s: number;
}
