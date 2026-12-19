# Trellis Protocol — Build Automation
#

.PHONY: help build test lint fmt deploy clean setup
.PHONY: build-contract build-cli build-frontend
.PHONY: test-contract test-cli test-snapshots-update test-frontend
.PHONY: lint-contract lint-frontend typecheck-frontend fmt-check
.PHONY: changelog deploy-mainnet dev-up

help: ## list all targets
	@echo "Trellis Protocol — Build Targets"
	@echo ""
	@grep -E '^[a-z-]+:.*## ' $(MAKEFILE_LIST) | sort | while IFS= read -r line; do \
		target=$${line%%:*}; \
		desc=$${line##*## }; \
		printf "  %-20s %s\n" "$$target" "$$desc"; \
	done

# ── Build ──────────────────────────────────────────────────────────────────

build: build-contract build-cli build-frontend ## build everything (contract WASM + frontend)

build-contract: ## build only the contract WASM
	cargo build --frozen --manifest-path contracts/trellis_core/Cargo.toml --target wasm32-unknown-unknown --release

build-cli: ## build only the CLI binary
	cargo build --frozen --manifest-path cli/trellis_cli/Cargo.toml --release

build-frontend: ## build only the frontend bundle
	# npm ci (not npm install) installs exact versions from package-lock.json
	# for reproducible builds.
	cd frontend && npm ci && npm run build

# ── Test ───────────────────────────────────────────────────────────────────

test: test-contract test-cli test-frontend ## run all tests (contract + CLI + frontend)

test-contract: ## run only contract tests
	cargo test --frozen --manifest-path contracts/trellis_core/Cargo.toml

# CI does not shell out to make: the `verify` job in
# .github/workflows/contract-ci.yml runs `cargo test --workspace`, which
# already covers cli/trellis_cli. This target keeps `make test` in parity.
test-cli: ## run only CLI tests
	cargo test --frozen --manifest-path cli/trellis_cli/Cargo.toml

test-snapshots-update: ## regenerate Soroban test snapshots for test.rs/test_storage.rs (commit the result)
	SOROBAN_TEST_SNAPSHOT_FILE=overwrite cargo test --manifest-path contracts/trellis_core/Cargo.toml
	@echo "Snapshots regenerated. Review the diff with: git diff contracts/trellis_core/test_snapshots/"

test-frontend: ## run only frontend tests
	cd frontend && npm ci && npm test

# ── Lint ───────────────────────────────────────────────────────────────────

lint: fmt-check lint-contract lint-frontend typecheck-frontend ## run all linters (fmt + clippy + oxlint + typecheck)

lint-contract: ## run clippy on the whole workspace, including tests and benches
	cargo clippy --frozen --workspace --all-targets -- -D warnings

lint-frontend: ## run only oxlint on frontend
	cd frontend && npm ci && npm run lint

fmt: ## run cargo fmt on the workspace
	cargo fmt --all

fmt-check: ## check formatting without modifying files (matches CI)
	cargo fmt --all -- --check

typecheck-frontend: ## run tsc typecheck on the frontend
	cd frontend && npm run typecheck

# ── Changelog ──────────────────────────────────────────────────────────────

# Requires git-cliff: https://github.com/orhun/git-cliff
changelog: ## regenerate CHANGELOG.md from git history (git-cliff)
	# Regenerate the committed CHANGELOG.md from conventional commits.
	@command -v git-cliff >/dev/null 2>&1 || { \
		echo "git-cliff not found. Install it with: cargo install git-cliff"; \
		exit 1; \
	}
	git-cliff --config cliff.toml --output CHANGELOG.md
	@echo "CHANGELOG.md regenerated from git history."

# ── Deploy ─────────────────────────────────────────────────────────────────

DEPLOYER_IDENTITY ?= trellis-deployer
# Admin address stored in the contract constructor (defaults to the deployer identity).
ADMIN_ADDRESS ?= $(shell stellar keys address $(DEPLOYER_IDENTITY) 2>/dev/null)

deploy: ## deploy contract to testnet (override ADMIN_ADDRESS=...; see DEPLOYMENT.md)
	@echo "=== Deploying Trellis to Stellar Testnet ==="
	@echo "Ensure you have:"
	@echo "  1. A funded testnet identity: stellar keys fund <name> --network testnet"
	@echo "  2. The contract WASM built: make build-contract"
	@echo ""
	@test -n "$(ADMIN_ADDRESS)" || { echo "ADMIN_ADDRESS is empty. Set ADMIN_ADDRESS=<address> or create the $(DEPLOYER_IDENTITY) identity."; exit 1; }
	@echo "Admin:       $(ADMIN_ADDRESS)"
	@echo "Running: stellar contract deploy ..."
	stellar contract deploy \
		--wasm target/wasm32-unknown-unknown/release/trellis_core.wasm \
		--source $(DEPLOYER_IDENTITY) \
		--network testnet \
		-- \
		--admin $(ADMIN_ADDRESS)

MAINNET_IDENTITY ?= trellis-mainnet-deployer
# Admin address stored in the contract constructor (defaults to the deployer identity).
MAINNET_ADMIN_ADDRESS ?= $(shell stellar keys address $(MAINNET_IDENTITY) 2>/dev/null)

deploy-mainnet: ## deploy contract to MAINNET (override MAINNET_ADMIN_ADDRESS=...; see DEPLOYMENT.md#mainnet-deployment)
	@echo "=== Deploying Trellis to Stellar MAINNET (real funds, irreversible) ==="
	@test -f target/wasm32-unknown-unknown/release/trellis_core.wasm || { echo "Build first: make build-contract"; exit 1; }
	@test -n "$(MAINNET_ADMIN_ADDRESS)" || { echo "MAINNET_ADMIN_ADDRESS is empty. Set MAINNET_ADMIN_ADDRESS=<address> or create the $(MAINNET_IDENTITY) identity."; exit 1; }
	@echo "WASM sha256: $$(sha256sum target/wasm32-unknown-unknown/release/trellis_core.wasm | cut -d' ' -f1)"
	@echo "Identity:    $(MAINNET_IDENTITY)"
	@echo "Admin:       $(MAINNET_ADMIN_ADDRESS)"
	@read -p "Type 'mainnet' to confirm the reviewed WASM hash above: " ans && [ "$$ans" = "mainnet" ] || { echo "Aborted."; exit 1; }
	stellar contract deploy \
		--wasm target/wasm32-unknown-unknown/release/trellis_core.wasm \
		--source $(MAINNET_IDENTITY) \
		--network mainnet \
		-- \
		--admin $(MAINNET_ADMIN_ADDRESS)

dev-up: ## start local stack: Stellar node + contract + frontend (docker compose)
	docker compose up

# ── Clean ──────────────────────────────────────────────────────────────────

clean: ## remove all build artifacts
	cargo clean
	cd frontend && rm -rf dist node_modules
	rm -rf target

# ── Setup ──────────────────────────────────────────────────────────────────

setup: ## install prerequisites (rustup target + npm deps)
	rustup target add wasm32-unknown-unknown
	cd frontend && npm ci