export interface AiCrawler {
    token: string;
    vendor: string;
    purpose: string;
    docs: string;
}
export declare const AI_CRAWLERS: readonly AiCrawler[];
/** The default list, or the user's own tokens (unknown ones get vendor "custom"). */
export declare function aiCrawlerList(tokens?: string[]): AiCrawler[];
