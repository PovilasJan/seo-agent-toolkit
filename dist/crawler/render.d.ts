import type { PageData, RenderedDiff } from '../types.js';
export interface Renderer {
    render: (url: string) => Promise<{
        html: string;
        finalUrl: string;
    }>;
    close: () => Promise<void>;
}
export declare const PLAYWRIGHT_HINT = "Install the optional renderer: seo-agent setup --playwright --yes (installs playwright and Chromium into the extras folder)";
export declare function createRenderer(opts: {
    userAgent: string;
    timeoutMs: number;
}): Promise<Renderer>;
/** Compare raw extraction with the extraction of the rendered DOM. title/description/canonical are set when JS adds or changes them. */
export declare function diffRendered(raw: PageData, rendered: PageData): RenderedDiff;
