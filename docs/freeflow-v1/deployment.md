# Deployment and rollback runbook

## Environments and source branches

Staging tracks the `feature/freeflow-v1` branch. Every change merged into
`feature/freeflow-v1` is built and deployed to the public staging URL
`https://freeflow-staging.up.railway.app/` after the required CI checks pass.

Production builds `main` only after the approved feature release. No other
branch deploys to production.

Each deployment records its source branch and commit SHA in the Railway
deployment metadata. The operator verifies the branch and commit SHA before
accepting the deployment.

## Health routes

| Route | Purpose |
|---|---|
| `/health/live` | Process liveness. Returns `200` when the web process is serving. |
| `/health/ready` | Database connectivity and migration readiness. |
| `/health/version` | Non-secret build identity: branch, commit and expected migration revision. |

Readiness requires a reachable database whose applied migration revision is at
least the build's expected revision. A database ahead of the build is allowed
because expand/contract migrations keep the previous release compatible and
rollback must not be blocked. Readiness returns `503` only when the database is
unreachable or behind the expected revision. The response is JSON with
`status`, `expectedRevision` and `appliedRevision`; it never returns connection
details or detailed errors.

`/health/version` returns the Railway platform variables
`RAILWAY_GIT_BRANCH` and `RAILWAY_GIT_COMMIT_SHA`. Both are non-secret and
provided by the platform. Missing or blank values are returned as `null`.
When Railway metadata is unavailable, this route keeps the deployed revision
verifiable.

## Railway configuration

Railway runs `npm run db:migrate` as the pre-deploy command and uses
`/health/ready` as the health check. The pre-deploy migration runs with
production dependencies only from the compiled migration entrypoint.

A failed pre-deploy migration or readiness check keeps traffic on the previous
healthy deployment. Railway does not shift traffic to the new release, and the
failure is visible to operators through the Railway deployment log and the
failed health check.

Staging sets the following web variables. `DATABASE_URL` holds the staging
connection string and is never echoed into documentation or logs.

| Variable | Staging value |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | Staging PostgreSQL connection URL (secret) |
| `DATABASE_SSL` | `require` when the connection leaves Railway private networking, otherwise `disable` |
| `ORIGIN` | `https://freeflow-staging.up.railway.app` |
| `XFF_DEPTH` | `1` |
| `PROTOCOL_HEADER` | `x-forwarded-proto` |
| `HOST_HEADER` | `x-forwarded-host` |
| `ADDRESS_HEADER` | `x-forwarded-for` |

`XFF_DEPTH=1` selects the rightmost trusted forwarded address. A missing
`XFF_DEPTH` stops startup before the process listens. Secrets are stored in
Railway platform variables and are never echoed into documentation, logs or
build output.

## Deploy staging

1. Merge the change into `feature/freeflow-v1` and confirm the required CI
   checks pass.
2. Confirm Railway builds the `feature/freeflow-v1` commit and records its
   branch and commit SHA.
3. Confirm the pre-deploy `npm run db:migrate` completes.
4. Confirm the Railway health check against `/health/ready` returns `200`.
5. Check `/health/live` and `/health/version`.
6. Record the deployment evidence.

## Deployment record

For every staging deployment, record the deployment evidence before accepting
the release:

- source branch and commit SHA;
- builder used by Railway;
- migration result and the expected/applied revision;
- health results from `/health/live`, `/health/ready` and `/health/version`;
- the staging URL and the deployment timestamp.

## Rollback runbook

1. Identify the faulty release from the deployment record and its commit SHA.
2. Redeploy the prior healthy Railway release. Do not rebuild from an
   unrecorded branch.
3. Record the rolled-back branch and commit SHA, and which release is serving
   staging.
4. Check `/health/ready` after rollback and confirm the applied revision is at
   least the rollback build's expected revision; a database ahead of the
   rollback build is allowed.
5. Take a fresh backup before any destructive migration.
6. Never apply an incompatible schema change during rollback. Use
   expand/contract migrations so the previous release remains compatible.

## Dependency updates

Dependency updates keep the committed lockfile and install reproducibly with
`npm ci`. A security review of the update is recorded before deployment. The
same review covers transitive dependency changes in the lockfile.

## Security headers

Every staging response carries:

- `Content-Security-Policy`
- `Strict-Transport-Security` in production
- `X-Frame-Options`
- `Referrer-Policy`
- `X-Content-Type-Options`

The CSP allows only the application's own scripts and styles plus the required
YouTube image and frame origins.

## Log redaction

Logs are structured JSON and never contain `DATABASE_URL`, secrets,
SQL parameters, visitor preferences or favourites. Detailed database errors
stay out of public responses.
