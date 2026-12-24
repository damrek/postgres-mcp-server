# Troubleshooting

See [README](../README.md) for the full project overview.

| Symptom                                        | Likely cause                         | Fix                                                                                                                        |
| ---------------------------------------------- | ------------------------------------ | -------------------------------------------------------------------------------------------------------------------------- |
| `ECONNREFUSED`                                 | Database not listening               | Start PostgreSQL and check `DB_HOST`/`DB_PORT`                                                                             |
| `password authentication failed`               | Wrong credentials                    | Check `DB_USER`/`DB_PASSWORD`                                                                                              |
| `permission denied for schema` or `table`      | Role lacks grants                    | Grant `USAGE` on the schema and `SELECT` on the tables                                                                     |
| `Schema '<name>' does not exist`               | Spelling or case mismatch            | Use `public`, or double-quote a mixed-case schema                                                                          |
| `canceling statement due to statement timeout` | Query exceeds `DB_STATEMENT_TIMEOUT` | Optimize the query or raise `DB_STATEMENT_TIMEOUT`; transient timeouts are retried `DB_MAX_RETRIES` times before surfacing |
| `No columns found for table ...`               | Wrong table or schema                | Check the name with `postgres_list_tables`                                                                                 |
| `Row count estimate is not available`          | Table was never analyzed             | Run `ANALYZE <table>` and retry                                                                                            |
