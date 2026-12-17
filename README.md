# Minton

A web app for running badminton club days. Keep a player roster, split the day's
attendees into a **red** and a **blue** team, generate a running order of men's,
women's, and mixed doubles, and record the score of every match as it finishes.

Each conference is a single day. Each match is a single game. The conference is
won by the team with more match wins.

---

## Stack

| Layer | Choice |
| --- | --- |
| Front end | React 18 + TypeScript, Vite, React Router, TanStack Query |
| API | Azure Functions v4 (Node 20, TypeScript) |
| Data | Azure Cosmos DB for NoSQL (serverless) |
| Hosting | Azure Static Web Apps (site + managed API in one resource) |
| Auth | Static Web Apps sign-in (Microsoft + GitHub; Google optional), restricted to an allowlist |
| Infra | Bicep (`infra/main.bicep`) |
| CI/CD | GitHub Actions → Static Web Apps |

```
web/       React single-page app
api/       Azure Functions HTTP API + domain logic + tests
infra/     Bicep template and deploy script
scripts/   Local Azure stack helper
```

Requires **Node 20 or newer** — the Azure SDKs depend on globals that Node 18
does not expose, and Node 18 is past end of life.

---

## Data model

Three Cosmos containers:

| Container | Partition key | Holds |
| --- | --- | --- |
| `players` | `/id` | Club members: name, gender, grade (S–F), active flag |
| `conferences` | `/id` | One club day: date, venue, courts, red/blue rosters, how many of each discipline to schedule |
| `matches` | `/conferenceId` | Every match of a day — reading one conference's results is a single-partition query |
| `members` | `/id` | The sign-in allowlist, keyed by `provider:identifier` |

A player is never hard-deleted, because historical matches reference them.
"Delete" marks them inactive so they drop out of roster pickers while past
results keep resolving their name.

---

## How the scheduler works

`api/src/lib/matchmaking.ts` builds the running order:

1. **Interleave disciplines.** Requested counts (e.g. 4 MD / 4 WD / 4 XD) are
   spread across the day rather than played in blocks.
2. **Build candidate pairs** per side, filtered by the discipline's gender rule
   (MD: two men, WD: two women, XD: one of each).
3. **Score every pairing** and take the cheapest combination. The cost function
   penalises, in order of weight: repeat partners, players who have already
   played more than others, repeat opponents, and a skill-grade gap between the
   two sides.
4. **Report what it could not fill.** If the red team has no women, the WD and
   XD slots come back in `skipped` with a readable reason instead of failing.

The seed is part of the request, so hitting *Regenerate* produces a different
(still balanced) draw, and a given seed always reproduces the same schedule.

`balanceTeams` splits a pool into red and blue by dealing players out
strongest-first within each gender to whichever side is currently weaker, which
keeps both the gender mix and the total skill weight close.

Everything in that file is pure and covered by `api/test/matchmaking.test.ts`.

---

## Access control

Anyone can *sign in*; almost nobody can *get in*. The two are separate on
purpose, because that split is what lets this run on the **Free** plan.

### Sign-in options

| Provider | Plan | Identified by |
| --- | --- | --- |
| Microsoft (`aad`) | Free | Email address |
| GitHub | Free | GitHub **username** |
| Google | Standard | Email address |

Microsoft and GitHub are pre-configured by Static Web Apps and need no
registration. Google is a *custom* OpenID Connect provider, which is a
Standard-plan feature — so it is **off by default** and switched on
deliberately:

```bash
npm run google:status
npm run google:enable     # also moves the deployment to the Standard plan
npm run google:disable    # back to Free; Microsoft and GitHub keep working
```

That script edits `web/public/staticwebapp.config.json` and
`infra/main.parameters.json` together, so the site config and the
infrastructure cannot drift apart.

### The allowlist

Signing in with any provider gets you an authenticated session and nothing
else. Every request is then checked against an allowlist of accounts stored in
Cosmos (`resolveAccess` in `api/src/lib/members.ts`). An account that is not on
the list gets a `403` and a screen telling them to ask an organizer; they never
see club data.

Enforcement lives in the API rather than in Static Web Apps route rules because
mapping users to roles at the edge requires a `rolesSource` function — another
Standard-plan feature. Checking per request works on every plan and has a nicer
property besides: **adding or removing someone takes effect immediately**,
rather than when their session cookie is next reissued.

Two layers still guard every route: the edge rejects anonymous callers, and the
handler rejects un-allowlisted ones.

### Invitations are per provider

The API only ever sees `identityProvider` and `userDetails` from the signed-in
principal — there are no claims in that header. Since GitHub puts a *username*
there and Microsoft and Google put an *email*, allowlist entries are keyed
`provider:identifier`:

```
aad:jiwon@club.com
github:octocat
google:jiwon@gmail.com
```

So `jiwon@club.com` on Microsoft and a GitHub account are two separate
invitations. The **Access** screen makes you pick the provider when inviting
someone and labels each row accordingly.

### Roles

| Role | Can do |
| --- | --- |
| *(not listed)* | Nothing — sees the "not on the invite list" screen |
| `organizer` | Edit players, conferences, schedules, and results |
| `admin` | Everything an organizer can, plus manage the allowlist |

The first admin comes from the `ALLOWED_USERS` app setting, so a freshly
deployed site is never locked out. Entries there may be provider-qualified
(`github:octocat`) or a bare email, which matches that address on any provider.
They are always administrators, show up in the UI as read-only `bootstrap`
rows, and can only be changed in app settings.

### Public read access

The site is private by default: even reading requires an invited account. To
let anyone with the link see scores without signing in, set `PUBLIC_READ` to
`true` **and** narrow the catch-all route in
`web/public/staticwebapp.config.json` to write methods only:

```json
{ "route": "/api/*", "methods": ["POST", "PUT", "PATCH", "DELETE"], "allowedRoles": ["authenticated"] }
```

Both switches matter — the app setting governs the API handlers, the route rule
governs the Static Web Apps edge.

---

## API

Every route except `/api/me` requires an allowlisted caller.

| Method | Route | Purpose |
| --- | --- | --- |
| GET | `/api/me` | Current user, whether they are allowlisted and an admin, and which sign-in options exist |
| GET/POST | `/api/members` | List / invite allowlist entries (**admin**) |
| PATCH/DELETE | `/api/members/{id}` | Change a role / revoke access, where `id` is `provider:identifier` (**admin**) |
| GET/POST | `/api/players` | List / create players |
| GET/PATCH/DELETE | `/api/players/{id}` | Read / update / deactivate |
| GET/POST | `/api/conferences` | List / create conferences |
| GET/PATCH/DELETE | `/api/conferences/{id}` | Read / update / delete (cascades to matches) |
| GET/POST | `/api/conferences/{id}/matches` | List / add a match by hand |
| PATCH/DELETE | `/api/conferences/{id}/matches/{matchId}` | Edit line-up, record or clear a score, remove |
| POST | `/api/conferences/{id}/schedule` | Generate the running order. Pass `replace: true` to overwrite recorded results |
| POST | `/api/conferences/{id}/balance` | Propose a red/blue split; `apply: true` saves it |
| GET | `/api/conferences/{id}/standings` | Team standings + per-player records for the day |
| GET | `/api/stats/players` | All-time per-player record |

Scores are recorded by `PATCH`ing a match with `{"score": {"red": 21, "blue": 15}}`.
Sending `{"score": null}` clears the result and puts the match back on the
schedule. Ties are rejected — one side must have more points.

---

## Running it locally

The whole stack runs on your machine — no Azure subscription needed.

| Piece | Runs as |
| --- | --- |
| Cosmos DB | `azure-cosmos-emulator:vnext-preview` container (native arm64 build) |
| Azure Storage | Azurite container — the Functions host needs it for its own bookkeeping |
| Static Web Apps edge + `/.auth` | SWA CLI emulator on the host |
| Functions host | Azure Functions Core Tools on the host |

Install the Azure Functions Core Tools once — the SWA CLI shells out to `func`
to run the API. The npm distribution is broken on Node 18 and 20, so use
Homebrew:

```bash
brew tap azure/functions
brew trust azure/functions          # Homebrew now requires trusting third-party taps
brew install azure-functions-core-tools@4
```

If you would rather not grant a tap blanket trust, grab Microsoft's release
binary instead and keep it project-local — `.tools/` is gitignored:

```bash
V=4.17.0
gh release download "$V" --repo Azure/azure-functions-core-tools \
  --pattern "Azure.Functions.Cli.osx-arm64.$V.zip" --dir /tmp
unzip -q /tmp/Azure.Functions.Cli.osx-arm64.$V.zip -d .tools/func-cli
chmod +x .tools/func-cli/func
xattr -dr com.apple.quarantine .tools/func-cli    # clear the macOS download quarantine
export PATH="$PWD/.tools/func-cli:$PATH"
```

Each release publishes a `.zip.sha2` alongside it — a **SHA-256** digest,
despite the name. Verify with `shasum -a 256` before unzipping.

Then:

```bash
npm run install:all     # workspace deps, including the SWA CLI
npm run stack:up        # starts the Cosmos and Azurite containers
cp api/local.settings.json.sample api/local.settings.json
npm run seed            # 16 sample players + your bootstrap admin
npm run dev             # http://localhost:4280
```

Only `npm run dev` needs `func`. The tests, the seed script, and the builds all
run without it.

`npm run stack:up` works with either Docker or Podman — it picks whichever is
on your PATH and does not need `docker-compose`. If you do have compose, the
equivalent `docker-compose.yml` is in the repo root. Other commands:

```bash
npm run stack:status
npm run stack:down                  # containers are ephemeral; data is discarded
./scripts/local-stack.sh logs       # follow the Cosmos emulator log
```

The emulator runs over plain **HTTP** (`PROTOCOL=http`), which is why there is
no certificate to import — the usual sharp edge of the Cosmos emulator. The
account key in `local.settings.json.sample` is the emulator's well-known public
key, not a secret. The Cosmos data explorer is at <http://localhost:1234>.

### Signing in locally

`swa start` serves an auth emulator at `/.auth/login/aad` and
`/.auth/login/github`: a form where you type a username instead of talking to
the real provider. Enter the identifier from your `ALLOWED_USERS` setting —
with the sample settings that is `you@example.com` on the `aad`
route — to arrive as an administrator.

The allowlist itself *is* exercised locally, because the check runs in the API
on every request rather than at the Azure edge. Sign in with any other name to
see the real "not on the invite list" screen. Roles typed into that form are
ignored by the app; what matters is the provider and username you pick.

### Tests

```bash
npm test                 # scheduler, standings, allowlist parsing — no dependencies
npm run test:integration # real HTTP handlers against the local Cosmos emulator
```

The integration suite drives the compiled handlers with the same
`x-ms-client-principal` header Azure injects, so it covers the parts the local
auth emulator skips: an uninvited caller getting 403, an organizer being
refused the allowlist, invites granting and revoking roles, and a complete
conference from roster to final standings. It uses its own
`minton-integration-test` database and drops it afterwards. CI runs it against
the same emulator image as a service container.

## Deploying to Azure

The default path needs no OAuth registration at all.

```bash
az login
./infra/deploy.sh minton-rg koreacentral
```

That provisions a serverless Cosmos account, a **Free**-plan Static Web App
with Microsoft and GitHub sign-in, and wires the app settings. It prints the
site URL, the sign-in options, and the deployment token.

List your first administrators in `infra/main.parameters.json` before
deploying, so you can get in:

```json
"allowedUsers": { "value": "aad:you@yourclub.com,github:yourhandle" }
```

Add the deployment token to GitHub as a repository secret named
`AZURE_STATIC_WEB_APPS_API_TOKEN`. Pushing to `main` then runs the unit and
integration tests and deploys. To deploy by hand instead:

```bash
npm run build
npx swa deploy --env production --deployment-token <token>
```

### Adding Google sign-in

Google is optional and costs money, because custom identity providers require
the **Standard** plan ($9/month instead of $0). Microsoft and GitHub keep
working alongside it.

1. Create an **OAuth client ID** (type *Web application*) in the
   [Google Cloud console](https://console.cloud.google.com/apis/credentials).
   Leave the redirect URI blank for now — you need the site hostname first.
2. Turn it on and record the client ID:

   ```bash
   npm run google:enable
   # then put the client ID in infra/main.parameters.json → googleClientId
   ```

3. Redeploy with the secret. It is passed as a `@secure()` parameter and never
   written to the parameters file:

   ```bash
   export GOOGLE_CLIENT_SECRET='...'      # or let the script prompt
   ./infra/deploy.sh minton-rg koreacentral
   ```

4. Add the redirect URI the script prints to your OAuth client's **Authorized
   redirect URIs**:

   ```
   https://<your-site>.azurestaticapps.net/.auth/login/google/callback
   ```

   PR staging environments get their own hostnames, so add those too if you
   want sign-in to work on previews.

`npm run google:disable` reverses all of it and returns the site to the Free
plan. Existing `google:` allowlist entries are left alone and start working
again if you re-enable it.

### Choosing a region

`staticSiteLocation` is restricted to the regions Static Web Apps supports —
`eastasia` is the closest to Korea. Cosmos DB has no such restriction and
defaults to the resource group's location, so put the resource group in
`koreacentral` to keep data in-country.

### App settings

| Setting | Set by | Purpose |
| --- | --- | --- |
| `COSMOS_CONNECTION_STRING` | Bicep | Database access |
| `COSMOS_DATABASE` | Bicep | Database name (`minton`) |
| `ALLOWED_USERS` | Bicep | Bootstrap administrators |
| `AUTH_PROVIDERS` | Bicep | Sign-in options the UI offers |
| `PUBLIC_READ` | Bicep | `true` opens read-only access to everyone |
| `GOOGLE_CLIENT_ID` / `GOOGLE_CLIENT_SECRET` | Bicep | Only set when Google is enabled |

Change any of them later in the portal under *Configuration*, or by re-running
the deploy script.

---

## Costs

Default setup, with a club-sized workload:

- Static Web Apps **Free**: $0 — 100 GB bandwidth, managed API, Microsoft and
  GitHub sign-in all included
- Cosmos DB **serverless**: well under $1/month — billed per request unit and
  per GB stored; a season of matches is a few MB

So **under a dollar a month**. Turning on Google sign-in adds the $9/month
Standard plan, which is the only thing that costs real money here. Local
development is free: the emulator stack replaces both services.
