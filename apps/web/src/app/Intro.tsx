import { Button } from '@afterglow/ui';
import type { Studio } from '../studio/studio';
import styles from './Intro.module.css';
import { CAMERA_IMPOSSIBLE, ERROR_COPY } from './errorCopy';
import { METRICS, REPO_URL } from './landing/metrics';
import { useStudioStore } from './store';

const BASE = import.meta.env.BASE_URL;

/** The pipeline, camera to light: the "how it works" diagram. */
const STAGES: ReadonlyArray<{ name: string; text: string }> = [
  { name: 'Camera', text: 'Your webcam’s frames stay in this browser tab. Nothing is uploaded.' },
  { name: 'Hand tracking', text: 'MediaPipe finds 21 points on each hand, 30 times a second, in a background thread.' },
  { name: 'Smoothing', text: 'A One Euro filter steadies the fingertip without making it lag behind your hand.' },
  {
    name: 'Gestures',
    text: 'Thumb to index finger draws. An open palm opens the menu, a fist pauses, and framing with both hands asks Refine to redraw it.',
  },
  { name: 'Strokes', text: 'Points become smooth curves, and rough circles, lines, and boxes can snap to clean ones.' },
  { name: 'Light', text: 'Three.js draws glowing ribbons with additive blending, and bloom on the light alone.' },
];

/**
 * The landing page: the hero (a light painting replayed live by the studio's renderer,
 * behind this) with the way in, then how it works and the measured numbers. `studio` is
 * null while its code is still loading.
 */
export function Intro({ studio }: { studio: Studio | null }) {
  const phase = useStudioStore((s) => s.phase);
  const loading = useStudioStore((s) => s.loadingMessage);
  const error = useStudioStore((s) => s.error);
  const starting = phase === 'starting';
  const busy = starting || studio === null;

  return (
    <div className={styles.landing}>
      <section className={styles.hero} aria-labelledby="afterglow-title">
        <div className={styles.card}>
          <h1 id="afterglow-title" className={styles.title}>
            Afterglow
          </h1>
          <p className={styles.lede}>Paint with light, using nothing but your hands.</p>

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
            Your camera feed is processed on this device and never uploaded. Works best in Chrome or Edge, in a dim
            room.
          </p>
          <a className={styles.more} href="#how-it-works">
            How it works
          </a>
        </div>
      </section>

      <section id="how-it-works" className={styles.section} aria-labelledby="how-title">
        <h2 id="how-title">How it works</h2>
        <p className={styles.intro}>
          Everything runs in your browser, on every camera frame: from the camera’s shutter to light on the screen takes
          about 60 ms.
        </p>
        <ol className={styles.pipeline}>
          {STAGES.map((stage, i) => (
            <li key={stage.name}>
              <span className={styles.step} aria-hidden="true">
                {String(i + 1)}
              </span>
              <h3>{stage.name}</h3>
              <p>{stage.text}</p>
            </li>
          ))}
        </ol>
        <p className={styles.note}>
          Paint together, too: share a room’s link and up to 8 people draw on one canvas, each with their own glowing
          cursor. Rooms share only strokes and cursor positions. Refine sends only a picture of your strokes, never the
          camera.
        </p>
      </section>

      <section className={styles.section} aria-labelledby="numbers-title">
        <h2 id="numbers-title">The numbers</h2>
        <p className={styles.intro}>
          Measured on an Apple M3 Pro laptop and recorded hands; each links to its method and caveats.
        </p>
        <table className={styles.metrics}>
          <thead>
            <tr>
              <th scope="col">What</th>
              <th scope="col">Result</th>
              <th scope="col">How</th>
            </tr>
          </thead>
          <tbody>
            {METRICS.map((m) => (
              <tr key={m.name}>
                <th scope="row">{m.name}</th>
                <td>{m.result}</td>
                <td>
                  <a href={m.href} target="_blank" rel="noreferrer">
                    {m.method}
                  </a>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      <footer className={`${styles.section} ${styles.footer}`}>
        <nav aria-label="More">
          <a href={`${BASE}lab/`}>Filter Lab: the smoothing filters on recorded hands</a>
          <a href={`${BASE}bench/`}>Pipeline bench: run the benchmark in your browser</a>
          <a href={REPO_URL} target="_blank" rel="noreferrer">
            Source on GitHub
          </a>
          <a href={`${REPO_URL}/blob/main/docs/architecture.md`} target="_blank" rel="noreferrer">
            How it’s built
          </a>
        </nav>
      </footer>
    </div>
  );
}

export function Unsupported() {
  return (
    <div className={styles.landing}>
      <section className={styles.hero}>
        <div className={styles.card}>
          <h1 className={styles.title}>Afterglow</h1>
          <p className={styles.lede}>This browser can’t run the light renderer.</p>
          <p className={styles.privacy}>
            Afterglow needs WebGL2. Try a current version of Chrome, Edge, or Firefox on a laptop or desktop, and make
            sure hardware acceleration is turned on.
          </p>
        </div>
      </section>
    </div>
  );
}
