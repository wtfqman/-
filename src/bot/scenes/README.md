Telegraf scenes are intentionally not used yet.

Admin multi-step flows are stored in `UserSession` through `src/repositories/session.repository.js`.
This keeps state persistent across restarts and avoids mixing business logic into handlers.
