# Configuration

Configuration is environment-only. There is no `.env` loader and no config file.

| Variable                                                  | Notes                                       |
| --------------------------------------------------------- | ------------------------------------------- |
| `DB_HOST`, `DB_PORT`, `DB_USER`, `DB_PASSWORD`, `DB_NAME` | Connection settings                         |
| `DB_STATEMENT_TIMEOUT`                                    | Per-statement timeout, integer milliseconds |
| `DB_CONNECT_TIMEOUT`                                      | Connection timeout, integer milliseconds    |

Defaults live in `src/constants.ts` and `src/db.ts`. `DB_CONNECT_TIMEOUT` and `DB_STATEMENT_TIMEOUT` must be positive integers; invalid values fall back to defaults.
