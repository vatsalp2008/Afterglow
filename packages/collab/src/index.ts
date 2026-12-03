// Shared rooms (ADR 0018): the Yjs document schema for strokes and its binding to the
// studio's stroke store, live strokes in progress, and presence. Pure: no network, clock,
// or randomness; the web app connects it and passes time and ids in.
export * from './codec.ts';
export * from './live.ts';
export * from './presence.ts';
export * from './roomStrokes.ts';
export * from './space.ts';
