/**
 * Gate for developer-only UI (Instant Pass, sandbox payment, demo login shortcuts,
 * test-mode cancellation simulators, etc.). Those controls are safe in dev and
 * during interviewer demos, but must stay hidden on the production clinical build.
 *
 * Shows when either:
 *   - the Vite dev server is running (`import.meta.env.DEV`), or
 *   - the deployment explicitly opts in via `VITE_ENABLE_SANDBOX_UI=true`.
 */
const env = (import.meta as unknown as { env?: Record<string, unknown> }).env ?? {};

export const SHOW_SANDBOX_UI: boolean =
  env.DEV === true ||
  String(env.VITE_ENABLE_SANDBOX_UI ?? '').toLowerCase() === 'true';
