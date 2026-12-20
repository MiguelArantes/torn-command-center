# TCC JavaScript architecture

## Current migration stage

The frontend is split into files by responsibility, but it deliberately remains a set of **ordered classic scripts**. This is a compatibility boundary for the existing application: HTML event handlers call global functions, and the original code shares top-level state across the script sequence.

Do not add `type="module"`, `async`, or `defer` to these script tags, and do not reorder them, until the global dependencies and inline event handlers have been migrated deliberately. The ordered bundle is syntax-checked in GitHub Actions.

## Directory ownership

- `core/`: application state, shared runtime helpers, session/navigation and technical settings.
- `services/`: provider-specific request adapters and external data sources (Torn, TornStats, FFScouter, Weav3r, travel data).
- `features/`: UI and business logic grouped by TCC section.
- `background/`: foreground-to-Service-Worker configuration, diagnostics and monitoring coordination.
- `app.js`: final bootstrap only.

## Adding or moving a script

1. Keep script execution order explicit in `index.html`.
2. Add every local script to the Service Worker `APP_SHELL` in `sw.js`.
3. Bump `CACHE_NAME` when changing the offline app shell.
4. Keep the ordered script list in `.github/workflows/tcc-validation.yml` in sync.
5. Run the GitHub Actions validation before merging.

## Credentials and local data

- Never commit API keys, tokens, cookies, or personal credentials.
- API keys remain in browser-local storage as in the current implementation.
- Background configuration is synchronized to same-origin IndexedDB for the Service Worker; it is not part of the repository.
- Do not log credential values or authorization headers.

## Follow-up migration

This extraction intentionally does not change request behavior, polling intervals, storage schemas, or feature logic. A later phase can migrate one service/feature at a time to native ES Modules and introduce a shared multi-provider scheduler, but only after browser-level regression testing and explicit dependency boundaries are in place.
