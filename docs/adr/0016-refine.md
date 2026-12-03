# 0016: Refine: a picture of the strokes in, checked line art out

- Status: accepted
- Date: 2026-10-07

## Context

The brief's Phase 5 asks for Refine:

- a `/refine` endpoint in `apps/api`, with Zod validation, rate limiting, retries, and tests;
- an animation in the studio as the refined art arrives.

Refine is triggered by the two-hand frame gesture ([ADR 0006](0006-tool-gestures.md)), the dock, the gesture menu, or R. It redraws a rough air sketch as clean line art of the same subject.

The brief planned this on Anthropic's API. The owner chose Google's Gemini instead and supplies its key. The design below doesn't depend on the provider.

Answers from the model can't be trusted as they come:

- **They may not be line art:** a model can answer with fills, text, or path data that doesn't parse, or with nothing.
- **They're slow:** an answer takes seconds, not milliseconds.
- **The provider can fail:** it can rate-limit, refuse the key, or be overloaded.

## Decision

1. **What's sent: the strokes alone, never the camera** (`apps/web/src/studio/refineImage.ts`).
   - The strokes are drawn dark on white, like a pencil sketch, in a 1024x1024 PNG.
   - The PNG covers a square around the strokes, with an 8% margin on every side (`refineBox` in core).
   - **First use:** a toast says that a picture of the strokes, never the camera, goes to Google Gemini.

2. **The answer's contract** (`apps/api/src/refine.ts`).
   - The answer is `{ title, paths: [{ d }] }`: SVG path data in a 1000x1000 viewBox matching the picture, with at most 40 paths, and a short title.
   - **Checked twice:** the answer is checked with Zod, and then every path must parse with core's SVG path reader. That reader handles the whole path grammar: M L H V C S Q T A Z, absolute and relative.
   - **Same contract, enforced at the source:** it's given to the provider as a JSON Schema too, so Gemini's JSON mode produces the right shape. The checks still run on every answer.

3. **The prompt asks for redrawing, not reinterpreting.**
   - It keeps the composition, position, and size, so the clean lines land where the sketch's lines were.
   - It makes circles round, straight lines straight, repeated parts (rays, petals, windows) evenly spaced and equal, and symmetric subjects symmetric.
   - Paths are single lines, as a pen draws them: no fills, no text, and no shape elements.
   - The title names the subject ("a sun"), not the drawing's quality.

4. **The endpoint** (`apps/api/src/app.ts`, Hono).
   - `POST /refine` takes `image/png`, at most 2 MB, checked by its PNG signature.
   - The model key lives only on the server.
   - **Rate limits:** each client gets 6 refines a minute and 60 a day, counted in memory.
   - **Time limits:** the whole refine gets 25 s.
   - **Errors** come back as `{ error, message }`, with a status for each kind: `badImage`, `tooLarge`, `rateLimited` (with `Retry-After`), `notConfigured`, `timeout`, `invalidOutput`, and `unavailable`. The API README has the full table.
   - **Logging:** each refine logs one line, with the model, the time it took, the number of attempts, and any error kind.

5. **One retry, for the failures a retry fixes.**
   - It's at most two attempts. Each one gets 12 s, within the 25 s overall limit.
   - **Retried:** an answer that fails the checks, an attempt that times out, and an overloaded or unreachable model. Answers usually arrive in about 2 s, so one that hasn't come after 12 s is usually stuck in an overloaded queue, and a fresh request does better.
   - **Not retried:** a rate limit or a refused key. Asking again wouldn't help.

6. **The model:** Gemini through its REST API, with plain `fetch` and no SDK (`apps/api/src/gemini.ts`).
   - JSON mode with the schema, and no sampling settings: Google ignores `temperature`, `top_p`, and `top_k` from Gemini 3.5 Flash-Lite on, and says later models will reject requests that set them. (Until 2026-12-03 it sent a temperature of 0.4, which had no effect.)
   - **The default is `gemini-3.5-flash-lite`.** The first default, `gemini-3.8-flash`, was replaced after live calls: the flagship models were overloaded or took over 25 s.
   - **The provider is swappable:** the model sits behind a small `RefineModel` interface, and `GEMINI_MODEL` changes the model.

7. **In the studio.**
   - The answer's paths become strokes in the current brush, color, and size, at normal depth.
   - **They draw themselves in,** one after another, at 1.2 canvas units per ms with a 90 ms pause between strokes. The whole draw-in is capped at 4 s, so long art draws faster.
   - **One undo step:** the refined strokes replace the strokes that were sent, so one undo brings back the sketch.
   - **Drawing carries on while Refine waits.** Strokes drawn meanwhile stay, and only strokes that were sent and still exist are replaced.
   - **The title names the drawing,** as an accepted doodle guess does ([ADR 0015](0015-doodle-model.md)).
   - **When Refine can't finish,** a calm message for each kind of failure says what to do next, for example "Refine is resting for a minute. Try again soon." The drawing is kept.
   - **The stats panel** shows the last refine's time, from sending the picture to having the art.

## Evidence

- **API tests** use a stand-in model, so no request reaches Gemini. They cover:
  - the contract: the Zod schema, unparseable paths, and the title;
  - the PNG, content-type, and size checks;
  - the rate limits;
  - the retry rules: what is retried and what isn't, including a stuck attempt that's abandoned and asked again;
  - the timeout;
  - Gemini's request shape, and how each of its failures maps to an error kind.
- **The SVG path reader** has unit tests for the whole grammar: relative commands, implicit repeats, packed numbers, and arc flags. They also check that it rejects bad path data and data too long to accept.
- **End to end,** against a stand-in `/api/refine`:
  - the studio sends a PNG;
  - the answer replaces the drawing in one undo step, and redo is available;
  - the title names the saved file;
  - each failure shows its message and keeps the drawing.
- **A live check:** `pnpm --filter @afterglow/api smoke:refine` sends a sketched house through the same `/refine` code to the real model. `--runs 10` reports latency, and `--svg` draws the sketch under the answer.

## Alternatives considered

- **Sending the camera frame,** or the composited canvas. It would send the person's face and room to a third party; the strokes are all Refine needs.
- **Sending stroke coordinates as text.** Vision models read a sketch more reliably as a picture, and a picture needs no format of its own.
- **Raster output,** such as a generated image. It couldn't become strokes, so it couldn't be undone stroke by stroke, drawn in, or exported as SVG.
- **The provider's SDK.** It's one request shape. Plain `fetch` keeps the API small and runs on any runtime that has `fetch`.
- **Retrying everything.** Retrying after a rate limit or a refused key only spends quota and time.

## Consequences

- **Refine needs the network and a key.** Without a key, `/health` reports it and `/refine` answers `notConfigured`, and the studio says that Refine isn't set up.
- **Rate limits are per server instance.** A deployment with several instances needs a shared store (Phase 7).
- **Latency depends on the provider.** The smoke script measures it, and Phase 7's deploy measures it again from where the API runs.
- **Results vary.** The same sketch can come back a little different each time, and undo is the way back.
