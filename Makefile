.PHONY: setup dev build start prod test test-unit test-integration test-e2e verify format lint typecheck db-start db-stop db-migrate db-seed sync help

LOCAL_ENV = . ./scripts/local-env &&
LOCAL_TEST_ENV = LOCAL_NODE_ENV=test . ./scripts/local-env &&

setup:
	$(LOCAL_ENV) npm ci
	docker compose up -d --wait db
	$(LOCAL_ENV) npm run build
	$(LOCAL_ENV) npm run db:migrate
	$(LOCAL_ENV) npm run db:seed
	$(LOCAL_ENV) npx playwright install chromium firefox webkit

dev:
	$(LOCAL_ENV) npm run dev

build:
	$(LOCAL_ENV) npm run build

start:
	$(LOCAL_ENV) npm run start

prod: build
	$(LOCAL_ENV) npm run start

test:
	$(LOCAL_TEST_ENV) npm run test

test-unit:
	$(LOCAL_TEST_ENV) npm run test:unit

test-integration:
	$(LOCAL_TEST_ENV) npm run test:integration

test-e2e:
	$(LOCAL_TEST_ENV) npm run test:e2e

verify:
	$(LOCAL_TEST_ENV) npm run verify

format:
	$(LOCAL_ENV) npm run format

lint:
	$(LOCAL_ENV) npm run lint

typecheck:
	$(LOCAL_ENV) npm run typecheck

db-start:
	docker compose up -d --wait db

db-stop:
	docker compose down

db-migrate: build
	$(LOCAL_ENV) npm run db:migrate

db-seed:
	$(LOCAL_ENV) npm run db:seed

sync: build
	@DATABASE_URL="$${DATABASE_URL:-postgres://freeflow:freeflow@127.0.0.1:5432/freeflow}" \
	DATABASE_SSL="$${DATABASE_SSL:-disable}" \
	NODE_ENV="$${NODE_ENV:-development}" \
	YOUTUBE_API_KEY="$${YOUTUBE_API_KEY:-}" \
	YOUTUBE_API_BASE_URL="$${YOUTUBE_API_BASE_URL:-}" \
	npm run jobs:sync

help:
	@echo "setup              Install dependencies, start PostgreSQL, migrate, seed and install browsers"
	@echo "dev                Start the development server at http://localhost:5173"
	@echo "build              Build the production application"
	@echo "start              Start the production build"
	@echo "prod               Build then run the production build with local development configuration"
	@echo "test               Run unit, integration and browser tests"
	@echo "test-unit          Run unit tests"
	@echo "test-integration   Run integration tests"
	@echo "test-e2e           Run browser tests"
	@echo "verify             Run formatting, lint, type-check, tests and build"
	@echo "format             Format the codebase"
	@echo "lint               Run ESLint"
	@echo "typecheck          Run svelte-check"
	@echo "db-start           Start the local PostgreSQL container"
	@echo "db-stop            Stop the local PostgreSQL container"
	@echo "db-migrate         Apply database migrations"
	@echo "db-seed            Seed the database"
	@echo "sync               Run the YouTube sync job"
	@echo "help               List supported targets"
