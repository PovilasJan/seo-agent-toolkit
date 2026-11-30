#!/usr/bin/env node
import { Command } from 'commander';
import { type StepRunner } from './setup.js';
/** Exit codes: 0 ok, 1 regressions / --fail-on threshold hit, 2 usage or config error, 3 runtime error, 4 not implemented. */
export declare const EXIT: {
    readonly OK: 0;
    readonly FAILED_GATE: 1;
    readonly USAGE: 2;
    readonly RUNTIME: 3;
    readonly NOT_IMPLEMENTED: 4;
};
export interface CliIO {
    stdout: (s: string) => void;
    stderr: (s: string) => void;
    isTTY: boolean;
    readStdin: () => Promise<string>;
    env: Record<string, string | undefined>;
    setupRunner?: StepRunner;
    startMcp?: () => Promise<void>;
}
export declare function defaultIO(): CliIO;
export declare function buildProgram(io?: CliIO): {
    program: Command;
    state: {
        exitCode: number;
    };
};
export declare function exitCodeFor(e: unknown): number;
export declare function main(argv: string[], io?: CliIO): Promise<number>;
/**
 * Ends a CLI run. The mcp command keeps running on stdio. Everything else sets the exit code and lets the event loop
 * drain: calling process.exit() while fetch/timer handles are still closing aborts on Windows with a libuv assertion
 * and exit code 127 (#5). The unref'd timer is only a safety net for a handle that never closes; it does not keep the
 * process alive by itself.
 */
export declare function finishCli(code: number, command: string | undefined, proc?: Pick<NodeJS.Process, 'exit'> & {
    exitCode?: number | string | null;
}): void;
