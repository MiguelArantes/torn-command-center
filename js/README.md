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

## Stock forecast model

The stock forecast in `features/market.js` uses up to 365 days of Torn chart history, aggregated into daily median prices.

- Baseline forecast: EMA(7) plus momentum, calculated separately for 7-, 15- and 30-day horizons.
- Seasonal candidate: an additive daily-return adjustment estimated from day of week, weekday/weekend and week-of-month groups. Each historical backtest origin uses only observations available at that origin.
- Model selection: retain the seasonal adjustment only when it improves walk-forward backtest error and does not materially degrade out-of-sample R²; otherwise retain the baseline.
- Confidence: MAPE (20%), out-of-sample R² (15%), error dispersion (15%), tested cycles (10%), current market context (20%) and seasonal evidence (20%). Negative out-of-sample R² or MAPE above 20% caps confidence below High.
- Market context: distance from the 365-day high for an upward trend or low for a downward trend, trend duration, momentum deceleration and recent volatility.

The confidence tooltip exposes the selected model and its diagnostic scores. The initial weights and thresholds are calibration starting points and should be revised only after observing performance across stocks and forecast horizons. The seasonal candidate is deliberately optional: it is not applied when it fails the historical comparison.
