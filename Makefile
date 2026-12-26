APP := apps/workbench

.PHONY: check audit install build start package-desktop

check: build
	npm --prefix apps/cloud test
	npm --prefix $(APP) test
	npm --prefix $(APP) run test:ui
	node apps/cloud/tests/browser.ts

audit:
	node --test scripts/config.test.mjs scripts/pr-check.test.mjs scripts/feedback-triage.test.mjs scripts/desktop-release.test.mjs
	node scripts/tests/release-rehearsal.mjs
	node $(APP)/tests/audit.ts

install:
	npm --prefix apps/cloud ci
	npm ci

build:
	npm --prefix $(APP) run build

start: build
	npm --prefix $(APP) start

package-desktop: build
	npm run pack -w apps/workbench
