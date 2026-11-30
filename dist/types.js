/**
 * Shared contract for every stream. FROZEN after the scaffold commit:
 * a change here goes in its own small PR to main, approved by the PM,
 * before any stream depends on it. Streams may add types in their own
 * modules; anything another stream consumes must live here.
 *
 * Conventions:
 * - URLs are absolute, normalised strings (see core/url.ts normaliseUrl).
 * - Times are ISO-8601 strings; durations are milliseconds.
 * - Every exported function that touches the network takes `deps?: Deps`
 *   so tests can inject a fake fetch and clock.
 */
export {};
//# sourceMappingURL=types.js.map