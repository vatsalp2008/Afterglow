import { CloseIcon, IconButton, LinkIcon, Panel } from '@afterglow/ui';
import type { CSSProperties } from 'react';
import type { Studio } from '../studio/studio';
import styles from './RoomChip.module.css';
import { useStudioStore, type RoomInfo } from './store';

function statusText(room: RoomInfo): string {
  switch (room.status) {
    case 'connecting':
      return 'Joining the room…';
    case 'offline':
      return 'Offline. Reconnecting…';
    case 'full':
      return 'This room is full: 8 people are painting';
    case 'refused':
      return 'This link isn’t a room';
    case 'connected':
      return room.people.length === 0 ? 'Just you so far' : `${String(room.people.length + 1)} painting here`;
  }
}

/** Who's in the room (ADR 0018), its link, and the way out. */
export function RoomChip({ studio }: { studio: Studio }) {
  const room = useStudioStore((s) => s.room);
  if (!room) return null;
  const everyone = room.status === 'connected' ? [{ ...room.me, name: `${room.me.name} (you)` }, ...room.people] : [];
  const usable = room.status !== 'full' && room.status !== 'refused';
  return (
    <Panel as="section" className={styles.chip} aria-label="Room">
      <span className={styles.dot} data-status={room.status} aria-hidden="true" />
      <span className={styles.text} role="status">
        {statusText(room)}
      </span>
      {everyone.length > 0 && (
        <ul className={styles.people} aria-label="People here">
          {everyone.map((p, i) => (
            <li key={`${p.name}-${String(i)}`} style={{ '--who': p.color } as CSSProperties} title={p.name}>
              <span className={styles.name}>{p.name}</span>
            </li>
          ))}
        </ul>
      )}
      {usable && (
        <IconButton label="Copy room link" onClick={() => void studio.copyRoomLink()}>
          <LinkIcon />
        </IconButton>
      )}
      <IconButton label={usable ? 'Leave room' : 'Paint on your own'} onClick={() => studio.leaveRoom(usable)}>
        <CloseIcon />
      </IconButton>
    </Panel>
  );
}
