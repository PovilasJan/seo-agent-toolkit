export interface SetupStep {
    description: string;
    cmd: string;
    args: string[];
    cwd: string;
}
export interface SetupPlan {
    /** The folder the packages are installed into. */
    extrasDir: string;
    /** Packages that must resolve from extrasDir after the steps ran. */
    packages: string[];
    steps: SetupStep[];
}
/** dist/cli/setup.js or src/cli/setup.ts -> package root. */
export declare function packageRoot(): string;
export declare function planSetup(opts: {
    embeddings?: boolean;
    playwright?: boolean;
}, extrasDir: string, root?: string): Promise<SetupPlan>;
export type StepRunner = (step: SetupStep) => Promise<number>;
/**
 * Runs a fixed command. npm/npx are .cmd shims on Windows, which Node can't start directly, so they go through
 * cmd.exe with every argument (not the command name) double-quoted (the args are constants from planSetup, never user input; quoting also
 * keeps the `^` in version ranges literal). The cwd is passed as an option, not on the command line.
 */
export declare const defaultStepRunner: StepRunner;
export interface SetupResult {
    extrasDir: string;
    installed: {
        name: string;
        version: string | null;
        resolved: string;
    }[];
}
/** Prepares the extras folder, runs the steps, then checks that every package resolves from the folder. */
export declare function runSetup(plan: SetupPlan, run?: StepRunner, log?: (s: string) => void): Promise<SetupResult>;
