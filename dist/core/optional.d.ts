export declare const EXTRAS_SHIM = "load.mjs";
/** SEO_AGENT_EXTRAS_DIR, else ~/.seo-agent-toolkit/extras. An empty value counts as unset (the plugin's .mcp.json passes `${VAR:-}`). */
export declare function extrasDir(env?: Record<string, string | undefined>): string;
/** Creates the extras folder with its own package.json (so npm installs there and keeps earlier installs) and the loader shim. */
export declare function prepareExtrasDir(dir: string): Promise<void>;
/** Where `name` resolves from the extras folder (a file URL), or undefined when it is not installed there. */
export declare function resolveFromExtras(name: string, dir: string): Promise<string | undefined>;
/** The installed version in the extras folder, from node_modules/<name>/package.json. */
export declare function extrasVersion(name: string, dir: string): Promise<string | undefined>;
export interface ImportOptionalOptions {
    /** Defaults to extrasDir(). */
    extrasDir?: string;
    /** The OPTIONAL_DEP_MISSING message and hint when the package is not found anywhere. */
    missing: {
        message: string;
        hint: string;
    };
    /** Test seam for step 1 (the bare import). */
    bareImport?: (name: string) => Promise<unknown>;
}
/** Imports an optional package: bare import first, then the extras folder. OPTIONAL_DEP_MISSING when neither has it. */
export declare function importOptional<T>(name: string, opts: ImportOptionalOptions): Promise<T>;
