.PHONY: setup dev build start prod test test-unit test-integration test-e2e verify format lint typecheck db-start db-stop db-migrate db-seed help

setup:
	npm ci
	docker compose up -d --wait db
	npm run build
	npm run db:migrate
	NODE_ENV=development npm run db:seed
	npx playwright install chromium firefox webkit

dev:
	npm run dev

build:
	npm run build

start:
	npm run start

prod: build
	npm run start

test:
	npm run test

test-unit:
	npm run test:unit

test-integration:
	npm run test:integration

test-e2e:
	npm run test:e2e

verify:
	npm run verify

format:
	npm run format

lint:
	npm run lint

typecheck:
	npm run typecheck

db-start:
	docker compose up -d --wait db

db-stop:
	docker compose down

db-migrate: build
	npm run db:migrate

db-seed:
	NODE_ENV=development npm run db:seed

help:
	@echo "setup              Install dependencies, start PostgreSQL, migrate, seed and install browsers"
	@echo "dev                Start the development server at http://localhost:5173"
	@echo "build              Build the production application"
	@echo "start              Start the production build"
	@echo "prod               Build then start the production application"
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
	@echo "help               List supported targets"
