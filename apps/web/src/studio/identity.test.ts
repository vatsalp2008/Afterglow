import { describe, expect, it } from 'vitest';
import { newRoomId, ROOM_ID, roomFromPath } from './identity';

describe('room ids and links', () => {
  it('makes unguessable, URL-safe ids', () => {
    const ids = new Set(Array.from({ length: 200 }, newRoomId));
    expect(ids.size).toBe(200);
    for (const id of ids) expect(id).toMatch(ROOM_ID);
  });

  it('reads the room from a link, under any base path', () => {
    const id = 'abcdefghijklmnopqrstu';
    expect(roomFromPath(`/r/${id}`, '/')).toBe(id);
    expect(roomFromPath(`/r/${id}/`, '/')).toBe(id);
    expect(roomFromPath(`/afterglow/r/${id}`, '/afterglow/')).toBe(id);
  });

  it('ignores paths that are not a room', () => {
    expect(roomFromPath('/', '/')).toBeNull();
    expect(roomFromPath('/lab/', '/')).toBeNull();
    expect(roomFromPath('/r/too-short', '/')).toBeNull();
    expect(roomFromPath('/r/abcdefghijklmnopqrstu/extra', '/')).toBeNull();
  });
});
