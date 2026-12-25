# Standardize error handling, timeouts, and retries

Objective: introduce a centralized, categorized, retry-aware error model plus a retry wrapper around read-only queries.
Branch: refactor/separate-protocol-handlers
Delivery strategy: ask-on-risk (default)
Test runner: tsx --test over package.json test list

## Specs

S1: New `src/errors.ts` defines a `McpError` carrying `code`, `category` (validation, connection, timeout, query, permission, internal) and a `retryable` flag, plus a factory/classification helper that maps thrown values (pg errors, timeouts, guard rejections) to a `McpError`.

S2: `src/response.ts` `err()` emits structured error content `{ error: { code, message, category, retryable } }` plus a one-line text summary; all seven tools map thrown errors through it instead of ad-hoc message concatenation.

S3: Timeout configuration is centralized (`src/constants.ts`): statement timeout and connect timeout env overrides kept, per-query margin preserved, no new per-tool knobs added.

S4: A retry wrapper around `query()`/`queryLimited()` retries only transient errors (connection failures, statement timeouts) with exponential backoff; max attempts and base delay come from env (`DB_MAX_RETRIES`, `DB_RETRY_BASE_DELAY_MS`), defaulting to 0 retries so current behavior is unchanged unless opted in.

S5: Read-only queries are idempotent, so retries are safe; retry logging surfaces attempts via console.error.

S6: All existing unit and integration tests pass; add unit tests for error classification, structured error emission, and retry behavior.

## Tasks

| ID  | Specs | Route  | Commit                                                          | Status |
| --- | ----- | ------ | --------------------------------------------------------------- | ------ |
| T1  | S1    | inline | error module: McpError + classification                         | done   |
| T2  | S2    | inline | response.ts: structured error emission                          | done   |
| T3  | S2    | inline | all seven tools route errors through standardized handler       | done   |
| T4  | S3    | inline | constants.ts: centralize timeout config                         | done   |
| T5  | S4,S5 | inline | db.ts: retry wrapper around query()/queryLimited()              | done   |
| T6  | S6    | inline | unit tests for error classification, structured errors, retries | done   |

## Log

L1: working at current branch lets get into standardizing error handling, timeouts and retries
L2: added src/errors.ts with McpError, classifyError, and validationError; connection/timeout errors retryable, others not
L3: response.ts err() now emits structured error content { code, message, category, retryable }; all seven tools pass caught errors through it
L4: constants.ts centralizes timeouts and adds DEFAULT_MAX_RETRIES / DEFAULT_RETRY_BASE_DELAY_MS (retries off by default)
L5: db.ts wraps query() and queryLimited() with exponential-backoff retry for transient failures only; guard rejections use validationError
L6: added test/errors.test.ts (classification, structured errors, retry behavior); typecheck, lint, and full suite pass
L7: all tasks committed as b63eb09 (feat: standardize error handling, timeouts, and retries)
