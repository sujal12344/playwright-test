# Autonmis Playwright E2E Tests

This repository contains the end-to-end (E2E) test suite for the Autonmis application. These tests are designed to run against a deployed instance of the application.

## Prerequisites

- [Node.js](https://nodejs.org/) (v18 or higher)
- [npm](https://www.npmjs.com/)

## Installation

1. Clone or download this folder.
2. Navigate to the folder in your terminal.
3. Install dependencies:
   ```bash
   npm install
   ```
4. Install Playwright browsers:
   ```bash
   npx playwright install --with-deps
   ```

## Configuration

1. Copy the example environment file:
   ```bash
   cp .env.test.example .env.test
   ```
2. Open `.env.test` and fill in the required values:
   - `NEXT_PUBLIC_APP_URL`: The URL of the application to test (e.g., https://staging.autonmis.com).
   - `PLAYWRIGHT_SKIP_WEBSERVER`: Must be set to `true` when testing a deployed site.
   - `SUPABASE_*`: Database credentials for direct assertions.
   - `TEST_*`: Credentials for analyst, engineer, and executive test accounts.

## Running Tests

### Run all tests
```bash
npm test
```

### Run with UI mode (best for development)
```bash
npx playwright test --ui
```

### Run a specific test file
```bash
npx playwright test tests/01-noteapp-workflow.spec.ts
```

### Debugging
If tests fail, check the `playwright-report` folder for a detailed HTML report including screenshots and videos:
```bash
npx playwright show-report
```

## Folder Structure

- `tests/`: Main test suite.
- `setup/`: Authentication setup scripts (analyst, engineer, executive).
- `helpers/`: Shared utility functions (DB assertions, polling, test data).
- `playwright.config.ts`: Main configuration file.
