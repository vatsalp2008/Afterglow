import { Button } from '@afterglow/ui';
import type { Studio } from '../studio/studio';
import styles from './Intro.module.css';
import { CAMERA_IMPOSSIBLE, ERROR_COPY } from './errorCopy';
import { useStudioStore } from './store';

/** The first screen. `studio` is null while its code is still loading. */
export function Intro({ studio }: { studio: Studio | null }) {
  const phase = useStudioStore((s) => s.phase);
  const loading = useStudioStore((s) => s.loadingMessage);
  const error = useStudioStore((s) => s.error);
  const starting = phase === 'starting';
  const busy = starting || studio === null;

  return (
    <div className={styles.intro}>
      <main className={styles.card}>
        <p className={styles.tag}>Prototype</p>
        <h1 className={styles.title}>Afterglow</h1>
        <p className={styles.lede}>Paint with light, using nothing but your hands.</p>
        <p className={styles.body}>
          Pinch your thumb and index finger together to draw, and open them to lift the pen. Bring your hand closer to
          the camera for a brighter, thicker line.
        </p>

        {error && (
          <p className={styles.error} role="alert">
            {ERROR_COPY[error]}
          </p>
        )}
        {starting && loading && (
          <p className={styles.status} role="status">
            {loading}
          </p>
        )}

        <div className={styles.actions}>
          {!(error && CAMERA_IMPOSSIBLE.has(error)) && (
            <Button onClick={() => void studio?.startCamera()} disabled={busy}>
              {error ? 'Try again' : 'Start painting'}
            </Button>
          )}
          <Button variant="secondary" onClick={() => studio?.startPointer()} disabled={busy}>
            Paint without the camera
          </Button>
        </div>

        <p className={styles.privacy}>
          Your camera feed is processed on this device and never uploaded. Refine sends only a picture of your strokes.
          Works best in Chrome or Edge, in a dim room.
        </p>
      </main>
    </div>
  );
}

export function Unsupported() {
  return (
    <div className={styles.intro}>
      <main className={styles.card}>
        <h1 className={styles.title}>Afterglow</h1>
        <p className={styles.lede}>This browser can’t run the light renderer.</p>
        <p className={styles.body}>
          Afterglow needs WebGL2. Try a current version of Chrome, Edge, or Firefox on a laptop or desktop, and make
          sure hardware acceleration is turned on.
        </p>
      </main>
    </div>
  );
}
