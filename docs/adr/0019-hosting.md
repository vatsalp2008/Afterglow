# 0019: The site on Cloudflare, checked where it's served before it goes live

- Status: accepted
- Date: 2026-12-03

## Context

Phase 7 deploys the site. The brief asks for:

- production deploys with environment docs;
- Lighthouse CI on the deployed preview;
- CSP headers (brief 3.12), with CORS locked to the app's origin.

It named Vercel or Cloudflare Pages for the site.

The site is static. Vite builds three pages: the studio, the Filter Lab, and the bench. Room links (`/r/<id>`) are the studio's page, which reads the room from the address. The rooms server already runs on Railway (ADR 0018). Refine's API isn't deployed: the owner keeps Refine off on the live site for now. The owner compared the free hosts below and chose Cloudflare.

## Decision

1. **Cloudflare Workers, with static assets only** (`apps/web/wrangler.jsonc`).
   - **Cost:** requests for static assets are free and unlimited. No Worker script runs, so the free plan's daily limit on Worker requests doesn't apply.
   - **Workers, not Pages:** both serve static files for free. Workers gives every uploaded version its own URL, which the deploys below use to check a build before it goes live. Cloudflare documents moving Pages projects to Workers.
   - **The address** is `afterglow.<subdomain>.workers.dev`. A custom domain would cost money.

2. **Routing.**
   - Files are served as built, and `/lab` redirects to `/lab/`.
   - **Room links** are rewritten to the studio's page by `public/_redirects` (`/r/* / 200`).
   - **Any other path is a 404** (`not_found_handling: "none"`).
   - **Not the single-page-app fallback.** It answers every missing path with the studio's page and a 200. That includes a missing script, such as a file an older page still asks for after a newer build dropped it. The script then fails as HTML, and under `/assets/` the page would be cached for a year in the script's name.

3. **Headers** (`apps/web/src/site/headers.ts`). The build writes them to `dist/_headers`, which Cloudflare applies.
   - **Content-Security-Policy:**
     - `default-src 'self'`
     - `script-src 'self' 'wasm-unsafe-eval'`: MediaPipe and onnxruntime compile WebAssembly, and nothing evaluates JavaScript from strings.
     - `connect-src`: the site itself, the hand model's host (`storage.googleapis.com`), the rooms server, and Refine's API when the build names one.
     - `img-src 'self' data: blob:`, for the inline favicon and exported images.
     - `style-src`, `font-src`, and `worker-src`: `'self'`.
     - `object-src 'none'`, `base-uri 'none'`, `form-action 'self'`, `frame-ancestors 'none'`.
   - **The others:**
     - `Cross-Origin-Opener-Policy: same-origin`;
     - `Permissions-Policy`: the camera for this site only, with no microphone or location;
     - `Referrer-Policy: strict-origin-when-cross-origin`;
     - `X-Content-Type-Options: nosniff`.
   - **Caching:** Vite's content-hashed files (`/assets/*`) are cached for a year, as immutable. Everything else keeps Cloudflare's default, which checks for a newer copy on each use. That covers the pages, MediaPipe's runtime, the doodle model, and the hero drawing.
   - **Tested in every e2e run:** `vite preview` sends the same headers, so the whole e2e suite runs under the policy. A test checks the policy is there, and that painting breaks none of it.

4. **Build settings.**
   - `VITE_REALTIME_URL` is the Railway server.
   - `VITE_API_URL` is empty, which builds the site without Refine (`apps/web/src/studio/refineApi.ts`): the studio sends nothing and says Refine isn't set up.
   - **Turning Refine on** means deploying the API, then setting `VITE_API_URL` to its address. Its origin then joins `connect-src` on its own.

5. **Deploys** (`apps/web/scripts/deploy.mjs`). CI's deploy job runs on main, after every other job has passed:
   1. Upload the build as a new version. It isn't live, but it has its own URL.
   2. Check that version there: the landing page, a room link, the Filter Lab, a 404 for a missing file, and the Content-Security-Policy. Then run Lighthouse, with the same budgets as CI's run on the build, except crawlability. Cloudflare marks a version's own address noindex, so that search engines keep to the live site. Every other SEO audit must pass, and the live address is checked for that header instead.
   3. Make it live, and wait until the live address serves it.
   - **The first upload** of a Worker must be a plain `wrangler deploy`, so the first run goes live directly and is checked after.
   - **Credentials:** an API token limited to editing Workers on the owner's account, and the account's ID. Both are GitHub secrets; nothing in the repository grants access.

6. **The rooms server** accepts only this site's origin (`ALLOWED_ORIGINS`, ADR 0018).

7. **No preview per pull request.** Changes land on main, and each one gets a version URL that's checked before it goes live. If pull requests come into use, Cloudflare's Previews (`wrangler preview`) are the tool.

## Evidence

- **Cloudflare's runtime, run locally** (`wrangler dev`, serving the same files and settings):
  - `/`, `/lab/`, and `/bench/` answer 200, and `/lab` redirects to `/lab/`;
  - a room link (`/r/<id>`) serves the studio's page;
  - an unknown path and a missing file answer 404, and `_headers` and `_redirects` aren't served;
  - every response has the policy, and hashed files are cached as immutable.
- **The deploy's checks** pass against that local runtime.
- **The e2e suite** passes under the policy: 27 tests in Chrome, including real hand tracking in a worker with the model from Google's storage, plus Firefox's smoke set.
- **The policy test fails** when a script is injected inline (`script-src-elem`).
- **Lighthouse on the build** is unchanged.
- **On Cloudflare** (2026-12-03):
  - **The first deploy** went live directly, as Cloudflare requires, then passed the deploy's checks and Lighthouse's budgets at the live address. Both pages scored 100 on accessibility, best practices, and SEO; on performance, the landing page scored 75 and the Filter Lab 100 ([benchmarks](../benchmarks.md#lighthouse-phase-7)).
  - **The live site answers as the local runtime did:** the pages, the `/lab` redirect, room links, 404s, and every header, with no noindex.
  - **The second deploy stopped before going live.** Cloudflare marks a version's own address noindex, and Lighthouse's crawlability audit failed it: SEO scored 63, with every other SEO audit passing. Crawlability is now left out at version addresses only.
  - **The third deploy went through every step:** uploaded, checked at its own address with Lighthouse, made live, then seen serving at the live address.
  - **The rooms server, with `ALLOWED_ORIGINS` set:** a WebSocket upgrade from the live site succeeds (101). One from another site, or from localhost, gets 403.
  - **Two browsers painted together on the live site,** through the Railway server, with no console errors.
  - **Hand tracking on the live site:** Chrome's fake camera played a recorded hand. The studio found it in its worker, on the GPU, about 11 s after the page opened, including the model's download, with no errors in the page or the worker.

## Alternatives considered

- **GitHub Pages.** It needs no new account, but it can't send headers, so there's no Content-Security-Policy. Room links would need a copy of the page as `404.html`, the site would live under `/Afterglow/`, and there are no previews.
- **Netlify.** It sends headers and has previews, with about 15 GB of traffic a month on the free plan.
- **Vercel.** Its free plan is for non-commercial use, and previews sit behind a login.
- **Cloudflare Pages,** as the brief planned: Workers serves static files the same way and adds the version URLs.
- **The policy in a `<meta>` tag.** It can't set `frame-ancestors`, and the hand-tracking worker doesn't inherit it. A header covers the worker's script too.
- **Deploying straight to the live site and auditing after:** a build that failed the audit would already be live.

## Consequences

- **`workers.dev` runs Cloudflare's Browser Integrity Check** on every request. Some clients that send a library's default user agent are refused, so the deploy's checks send their own.
- **A page left open across a deploy** can ask for a file the new version doesn't have. It gets a 404, and reloading fixes it.
- **Refine is off on the live site** until the owner turns it on. Before it goes on, the API must read the client's address from the proxy's header, since behind a proxy every visitor would otherwise share one limit, and it needs a daily cap across all visitors.
