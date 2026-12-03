# Deployment

What runs where, how each part is deployed, and the settings each one needs. The reasons are in [ADR 0019](adr/0019-hosting.md) for the site and [ADR 0018](adr/0018-rooms.md) for the rooms server.

| Part                                        | Runs on                                      | Address                                             | Deployed                                                                 |
| ------------------------------------------- | -------------------------------------------- | --------------------------------------------------- | ------------------------------------------------------------------------ |
| The site ([`apps/web`](../apps/web))        | Cloudflare Workers, as static files (free)   | https://afterglow.vatsalp2008.workers.dev           | By CI's deploy job, on each push to main once every other job has passed |
| Rooms ([`apps/realtime`](../apps/realtime)) | Railway, California                          | `wss://realtime-production-67bb8097.up.railway.app` | By Railway, on each push to main that changes it, once CI has passed     |
| Refine ([`apps/api`](../apps/api))          | Not deployed: Refine is off on the live site |                                                     |                                                                          |

## The site

### Settings

The build bakes these in. They're set in the deploy job in [`.github/workflows/ci.yml`](../.github/workflows/ci.yml).

| Variable            | On the live site                                    | What it does                                                                                                                                                                                                    |
| ------------------- | --------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `VITE_REALTIME_URL` | `wss://realtime-production-67bb8097.up.railway.app` | The rooms server. Unset, the studio looks on its own host at port 1234, where `pnpm dev` runs it.                                                                                                               |
| `VITE_API_URL`      | Empty                                               | Refine's API. Empty builds the site without Refine: the studio sends nothing and says Refine isn't set up. Unset, it's `/api` on the site's own origin, which `pnpm dev` and `vite preview` send to `apps/api`. |

Both also shape the Content-Security-Policy: the browser may connect only to the site, the hand model's host, and these two addresses ([`apps/web/src/site/headers.ts`](../apps/web/src/site/headers.ts)).

CI's repository secrets:

| Secret                  | What it is                                                                          |
| ----------------------- | ----------------------------------------------------------------------------------- |
| `CLOUDFLARE_API_TOKEN`  | A Cloudflare API token from the "Edit Cloudflare Workers" template, for one account |
| `CLOUDFLARE_ACCOUNT_ID` | That account's ID                                                                   |

### How a deploy works

CI's deploy job runs [`apps/web/scripts/deploy.mjs`](../apps/web/scripts/deploy.mjs):

1. **Upload the build as a new version** of the `afterglow` Worker. It isn't live yet, but it has its own address, `<version>-afterglow.<subdomain>.workers.dev`.
2. **Check that version at its address:**
   - the landing page is this build, with its Content-Security-Policy;
   - a room link opens the studio;
   - the Filter Lab loads;
   - a missing file answers 404.

   Then Lighthouse, with the budgets in [`apps/web/lighthouserc.cjs`](../apps/web/lighthouserc.cjs). One SEO audit is left out there: Cloudflare marks a version's own address noindex, so search engines keep to the live site.

3. **Make the version live,** then wait until the live address serves it, and check it the same way, including that it isn't marked noindex.

If any step fails, the live site stays as it was. The run keeps the Lighthouse reports as its `lighthouse-deployed` artifact.

The first deploy of a Worker can't be an uploaded version, so the very first run deploys directly, then checks the live site.

### Deploying by hand

From `apps/web`, signed in with `pnpm exec wrangler login` (or with the two variables above set):

```sh
VITE_REALTIME_URL=wss://realtime-production-67bb8097.up.railway.app VITE_API_URL= pnpm build
node scripts/deploy.mjs
```

### Going back

From `apps/web`, `pnpm exec wrangler rollback` makes the previous version live again. The Worker's Deployments page in Cloudflare's dashboard does the same. The next push to main deploys as usual.

### Setting it up from scratch

1. Create a Cloudflare account; new accounts are on the Workers Free plan. Its `workers.dev` subdomain is part of the site's address. Find it, or change it, under **Workers & Pages**.
2. Create an API token: **Account API tokens**, then **Create Token**, then the **Edit Cloudflare Workers** template, scoped to that account.
3. Save the token and the account's ID as repository secrets, from the repository's folder:

   ```sh
   gh secret set CLOUDFLARE_API_TOKEN
   gh secret set CLOUDFLARE_ACCOUNT_ID
   ```

4. Push to main.
5. Set the rooms server's `ALLOWED_ORIGINS` to the site's address (below).

## The rooms server

It runs on Railway. [`apps/realtime/README.md`](../apps/realtime/README.md) lists every setting and how to rebuild the service.

| Variable          | On the live server                                                               |
| ----------------- | -------------------------------------------------------------------------------- |
| `ALLOWED_ORIGINS` | `https://afterglow.vatsalp2008.workers.dev`: browsers on other sites are refused |
| `DATABASE_PATH`   | `/data/rooms.sqlite`, on the service's volume                                    |
| `PORT`            | Set by Railway                                                                   |

## Refine's API (off)

Refine is off on the live site, by the owner's choice (2026-12-03). To turn it on:

1. **Make the API safe behind a proxy.**
   - Read the visitor's address from the proxy's header. Today the rate limit keys on the connection's address, so behind Railway's proxy every visitor would share one limit of 6 refines a minute and 60 a day.
   - Add a daily cap across all visitors, to bound spending.
2. **Deploy [`apps/api`](../apps/api)**, for example as a second Railway service, with:

   | Variable          | Value                                            |
   | ----------------- | ------------------------------------------------ |
   | `GEMINI_API_KEY`  | The model key, as a secret                       |
   | `GEMINI_MODEL`    | Optional; the default is `gemini-3.5-flash-lite` |
   | `ALLOWED_ORIGINS` | The site's address, so only the site can call it |
   | `PORT`            | Set by the host                                  |

3. **Set `VITE_API_URL`** in the deploy job to the API's address. The next deploy turns Refine on, and the site's Content-Security-Policy lets it reach the API.
