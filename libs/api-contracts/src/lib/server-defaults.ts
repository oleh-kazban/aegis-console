import { z } from 'zod';

export const PORT_MIN = 1024;
export const PORT_MAX = 65535;
export const DEFAULT_GAME_PORT = 2302;
export const DEFAULT_QUERY_PORT = 27016;
export const DEFAULT_RCON_PORT = 2310;

export const portSchema = z.number().int().min(PORT_MIN).max(PORT_MAX);
export const PORT_RANGE_MESSAGE = `Port must be between ${PORT_MIN} and ${PORT_MAX}.`;
