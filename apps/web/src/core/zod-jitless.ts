import { config } from 'zod';

// The Content-Security-Policy forbids eval, and Zod probes for it when an object schema is built.
// Import this before any module that builds a schema.
config({ jitless: true });
