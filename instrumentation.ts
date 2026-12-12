/**
 * The team works on Malaysia time, but the hosted server runs on UTC. Form times
 * arrive without a zone ("2026-12-14T09:00") and the calendar groups by local date,
 * so both are only right when the server clock is in this zone. Stored values are
 * absolute timestamps and do not change.
 */
export function register() {
  process.env.TZ = "Asia/Kuala_Lumpur";
}
