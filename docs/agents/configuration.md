# Configuration

Configuration is environment-only. There is no `.env` loader and no config file.

| Variable                                                  | Notes                                                                                                                                  |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Connection settings                                                                                                                    |
| `DB_STATEMENT_TIMEOUT`                                    | Per-statement timeout, integer milliseconds                                                                                            |
| `DB_CONNECT_TIMEOUT`                                      | Connection timeout, integer milliseconds                                                                                               |
| `DB_ALLOW_PRIVILEGED_ROLE`                                | `true`/`1` allows superusers and members of sensitive built-in roles; unset (default) denies them. Only for disposable local databases |
| `DB_MAX_RETRIES`                                          | Max retry attempts for transient query failures (connection failures, statement timeouts). Integer; `0` (default) disables retries     |
| `DB_RETRY_BASE_DELAY_MS`                                  | Base delay in milliseconds for exponential backoff between retries. Integer; default `500`                                             |

Defaults live in `src/constants.ts` and `src/db.ts`. `DB_CONNECT_TIMEOUT` and `DB_STATEMENT_TIMEOUT` must be positive integers; invalid values fall back to defaults. Role privilege checks are cached per pool for at most 60 seconds (`ROLE_CHECK_TTL_MS`), and failed checks are not cached. `DB_MAX_RETRIES` defaults to `0` (retries off); `DB_RETRY_BASE_DELAY_MS` defaults to `500` ms.
