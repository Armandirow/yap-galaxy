import { createHash, randomBytes } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const newPlayerId = (): string => randomBytes(8).toString('hex');
const letters = (count: number): string => Array.from(randomBytes(count), (byte) => BASE32[byte & 31]).join('');
export const newRoomCode = (): string => letters(10);
/** Drawn separately from the room code, so the public name gives nothing away. */
export const newTeamName = (): string => `Team ${letters(4)}`;
