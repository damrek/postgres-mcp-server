# Configuration

See [README](../README.md) for the full project overview.

| Variable                 | Default     | Description                                                                                               |
| ------------------------ | ----------- | --------------------------------------------------------------------------------------------------------- |
| `DB_HOST`                | `localhost` | PostgreSQL host                                                                                           |
| `DB_PORT`                | `5432`      | PostgreSQL port                                                                                           |
| `DB_USER`                | `postgres`  | Database user                                                                                             |
| `DB_PASSWORD`            | -           | Password (optional)                                                                                       |
| `DB_NAME`                | -           | Default database; when omitted, connections use the user's default database                               |
| `DB_STATEMENT_TIMEOUT`   | `15000`     | Per-statement timeout in integer milliseconds                                                             |
| `DB_CONNECT_TIMEOUT`     | `10000`     | Connection timeout in integer milliseconds                                                                |
| `DB_MAX_RETRIES`         | `0`         | Max retry attempts for transient failures (connection failures, statement timeouts); `0` disables retries |
| `DB_RETRY_BASE_DELAY_MS` | `500`       | Base delay in milliseconds for exponential backoff between retries                                        |

The server only opens TCP connections to `DB_HOST`/`DB_PORT`; authentication and TLS are handled by PostgreSQL or your own tunnel.
