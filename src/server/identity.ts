import { createHash, randomBytes } from 'node:crypto';

const BASE32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

export const newToken = (): string => randomBytes(32).toString('base64url');
export const hashToken = (token: string): string => createHash('sha256').update(token).digest('hex');
export const newPlayerId = (): string => randomBytes(8).toString('hex');
export const newRoomCode = (): string => Array.from(randomBytes(10), (byte) => BASE32[byte & 31]).join('');
