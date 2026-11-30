export const defaultDeps = {
    fetch: (...args) => globalThis.fetch(...args),
    now: () => Date.now(),
    sleep: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
};
export function withDeps(partial) {
    return { ...defaultDeps, ...partial };
}
//# sourceMappingURL=deps.js.map