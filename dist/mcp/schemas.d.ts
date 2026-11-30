import * as z from 'zod';
export declare const url: z.ZodURL;
export declare const severity: z.ZodEnum<{
    error: "error";
    warning: "warning";
    notice: "notice";
}>;
export declare const category: z.ZodEnum<{
    crawlability: "crawlability";
    indexability: "indexability";
    rendering: "rendering";
    content: "content";
    duplicates: "duplicates";
    links: "links";
    "structured-data": "structured-data";
    i18n: "i18n";
    local: "local";
    performance: "performance";
    hosts: "hosts";
    sitemap: "sitemap";
    "search-console": "search-console";
    keywords: "keywords";
}>;
export declare const renderMode: z.ZodEnum<{
    off: "off";
    auto: "auto";
    always: "always";
}>;
export declare const crawlId: z.ZodString;
export declare const templateDef: z.ZodObject<{
    name: z.ZodString;
    pattern: z.ZodString;
    minWordCount: z.ZodOptional<z.ZodNumber>;
    entityLinkPattern: z.ZodOptional<z.ZodString>;
    minEntityLinks: z.ZodOptional<z.ZodNumber>;
    expectedSchema: z.ZodOptional<z.ZodArray<z.ZodString>>;
}, z.core.$strip>;
export declare const evidence: z.ZodObject<{
    kind: z.ZodString;
    detail: z.ZodString;
    value: z.ZodOptional<z.ZodUnknown>;
}, z.core.$loose>;
export declare const finding: z.ZodObject<{
    id: z.ZodString;
    ruleId: z.ZodString;
    severity: z.ZodEnum<{
        error: "error";
        warning: "warning";
        notice: "notice";
    }>;
    category: z.ZodString;
    message: z.ZodString;
    url: z.ZodOptional<z.ZodString>;
    template: z.ZodOptional<z.ZodString>;
    relatedUrls: z.ZodOptional<z.ZodArray<z.ZodString>>;
    evidence: z.ZodArray<z.ZodObject<{
        kind: z.ZodString;
        detail: z.ZodString;
        value: z.ZodOptional<z.ZodUnknown>;
    }, z.core.$loose>>;
    fix: z.ZodString;
    docs: z.ZodArray<z.ZodString>;
}, z.core.$loose>;
export declare const auditSummary: z.ZodObject<{
    pagesCrawled: z.ZodNumber;
    pagesIndexable: z.ZodNumber;
    findings: z.ZodObject<{
        error: z.ZodNumber;
        warning: z.ZodNumber;
        notice: z.ZodNumber;
    }, z.core.$loose>;
    byCategory: z.ZodRecord<z.ZodString, z.ZodNumber>;
}, z.core.$loose>;
export declare const templateSummary: z.ZodObject<{
    name: z.ZodString;
    pattern: z.ZodString;
    pages: z.ZodNumber;
    indexable: z.ZodNumber;
    medianWordCount: z.ZodNumber;
    medianInlinks: z.ZodNumber;
    medianDepth: z.ZodNullable<z.ZodNumber>;
    schemaCoverage: z.ZodRecord<z.ZodString, z.ZodNumber>;
    missingFields: z.ZodRecord<z.ZodString, z.ZodNumber>;
    nearDuplicateGroups: z.ZodArray<z.ZodArray<z.ZodString>>;
}, z.core.$loose>;
export declare const hostCheck: z.ZodObject<{
    url: z.ZodString;
    status: z.ZodNumber;
    location: z.ZodOptional<z.ZodString>;
    redirectsToCanonical: z.ZodBoolean;
}, z.core.$loose>;
export declare const pageData: z.ZodObject<{
    url: z.ZodString;
    finalUrl: z.ZodString;
    status: z.ZodNumber;
    indexable: z.ZodBoolean;
    nonIndexableReasons: z.ZodArray<z.ZodString>;
    title: z.ZodOptional<z.ZodString>;
    metaDescription: z.ZodOptional<z.ZodString>;
    h1: z.ZodArray<z.ZodString>;
    canonical: z.ZodOptional<z.ZodString>;
    wordCount: z.ZodNumber;
    textSample: z.ZodString;
}, z.core.$loose>;
export declare const onlyAfterJs: z.ZodObject<{
    title: z.ZodOptional<z.ZodString>;
    metaDescription: z.ZodOptional<z.ZodString>;
    canonical: z.ZodOptional<z.ZodString>;
    h1: z.ZodArray<z.ZodString>;
    internalLinks: z.ZodNumber;
    linkSample: z.ZodArray<z.ZodString>;
    jsonLdTypes: z.ZodArray<z.ZodString>;
    wordCountRaw: z.ZodNumber;
    wordCountRendered: z.ZodNumber;
}, z.core.$loose>;
export declare const sitemapFile: z.ZodObject<{
    url: z.ZodString;
    kind: z.ZodString;
    status: z.ZodNumber;
    entries: z.ZodNumber;
    errors: z.ZodArray<z.ZodString>;
}, z.core.$loose>;
export declare const regression: z.ZodObject<{
    kind: z.ZodString;
    url: z.ZodString;
    before: z.ZodOptional<z.ZodUnknown>;
    after: z.ZodOptional<z.ZodUnknown>;
}, z.core.$loose>;
export declare const baselineDiff: z.ZodObject<{
    baselineCreatedAt: z.ZodString;
    currentCreatedAt: z.ZodString;
    regressions: z.ZodArray<z.ZodObject<{
        kind: z.ZodString;
        url: z.ZodString;
        before: z.ZodOptional<z.ZodUnknown>;
        after: z.ZodOptional<z.ZodUnknown>;
    }, z.core.$loose>>;
    newFindingIds: z.ZodArray<z.ZodString>;
    resolvedFindingIds: z.ZodArray<z.ZodString>;
    failed: z.ZodBoolean;
}, z.core.$loose>;
export declare const analyticsRow: z.ZodObject<{
    keys: z.ZodArray<z.ZodString>;
    clicks: z.ZodNumber;
    impressions: z.ZodNumber;
    ctr: z.ZodNumber;
    position: z.ZodNumber;
}, z.core.$loose>;
export declare const totals: z.ZodObject<{
    clicks: z.ZodNumber;
    impressions: z.ZodNumber;
    ctr: z.ZodNumber;
    position: z.ZodNumber;
}, z.core.$loose>;
export declare const gscSitemap: z.ZodObject<{
    path: z.ZodString;
    lastSubmitted: z.ZodOptional<z.ZodString>;
    lastDownloaded: z.ZodOptional<z.ZodString>;
    isPending: z.ZodBoolean;
    isSitemapsIndex: z.ZodBoolean;
    warnings: z.ZodNumber;
    errors: z.ZodNumber;
    submitted: z.ZodNumber;
}, z.core.$loose>;
export declare const gscDimension: z.ZodEnum<{
    country: "country";
    device: "device";
    page: "page";
    query: "query";
    searchAppearance: "searchAppearance";
    date: "date";
    hour: "hour";
}>;
export declare const gscFilter: z.ZodObject<{
    dimension: z.ZodEnum<{
        country: "country";
        device: "device";
        page: "page";
        query: "query";
        searchAppearance: "searchAppearance";
    }>;
    operator: z.ZodEnum<{
        contains: "contains";
        equals: "equals";
        notContains: "notContains";
        notEquals: "notEquals";
        includingRegex: "includingRegex";
        excludingRegex: "excludingRegex";
    }>;
    expression: z.ZodString;
}, z.core.$strip>;
export declare const isoDate: z.ZodString;
export declare const urlInspection: z.ZodObject<{
    url: z.ZodString;
    verdict: z.ZodString;
}, z.core.$loose>;
export declare const cruxRecord: z.ZodObject<{
    key: z.ZodObject<{}, z.core.$loose>;
    metrics: z.ZodRecord<z.ZodString, z.ZodUnknown>;
}, z.core.$loose>;
export declare const cruxHistory: z.ZodObject<{
    key: z.ZodObject<{}, z.core.$loose>;
    periods: z.ZodArray<z.ZodObject<{
        firstDate: z.ZodString;
        lastDate: z.ZodString;
    }, z.core.$loose>>;
    p75: z.ZodRecord<z.ZodString, z.ZodArray<z.ZodUnion<readonly [z.ZodNumber, z.ZodString, z.ZodNull]>>>;
}, z.core.$loose>;
export declare const performanceSummary: z.ZodObject<{
    url: z.ZodString;
    strategy: z.ZodEnum<{
        mobile: "mobile";
        desktop: "desktop";
    }>;
    lab: z.ZodObject<{}, z.core.$loose>;
    fetchedAt: z.ZodString;
}, z.core.$loose>;
export declare const bingQueryStat: z.ZodObject<{
    query: z.ZodString;
    date: z.ZodString;
    clicks: z.ZodNumber;
    impressions: z.ZodNumber;
    avgClickPosition: z.ZodNumber;
    avgImpressionPosition: z.ZodNumber;
}, z.core.$loose>;
export declare const indexNowResult: z.ZodObject<{
    dryRun: z.ZodBoolean;
    endpoint: z.ZodString;
    request: z.ZodObject<{
        host: z.ZodString;
        key: z.ZodString;
        keyLocation: z.ZodOptional<z.ZodString>;
        urlList: z.ZodArray<z.ZodString>;
    }, z.core.$loose>;
    status: z.ZodOptional<z.ZodNumber>;
    meaning: z.ZodOptional<z.ZodString>;
}, z.core.$loose>;
export declare const keywordCandidate: z.ZodObject<{
    query: z.ZodString;
    lang: z.ZodOptional<z.ZodString>;
    source: z.ZodEnum<{
        user: "user";
        agent: "agent";
        gsc: "gsc";
        adapter: "adapter";
    }>;
}, z.core.$strip>;
export declare const demandHint: z.ZodObject<{
    source: z.ZodString;
    value: z.ZodNumber;
    period: z.ZodString;
    note: z.ZodString;
    subject: z.ZodOptional<z.ZodString>;
}, z.core.$loose>;
export declare const keywordCluster: z.ZodObject<{
    id: z.ZodString;
    label: z.ZodString;
    queries: z.ZodArray<z.ZodObject<{
        query: z.ZodString;
    }, z.core.$loose>>;
    demand: z.ZodArray<z.ZodObject<{
        source: z.ZodString;
        value: z.ZodNumber;
        period: z.ZodString;
        note: z.ZodString;
        subject: z.ZodOptional<z.ZodString>;
    }, z.core.$loose>>;
}, z.core.$loose>;
export declare const clusterMatch: z.ZodObject<{
    clusterId: z.ZodString;
    status: z.ZodEnum<{
        gap: "gap";
        covered: "covered";
        cannibalised: "cannibalised";
    }>;
    pages: z.ZodArray<z.ZodObject<{
        url: z.ZodString;
        similarity: z.ZodNumber;
    }, z.core.$loose>>;
}, z.core.$loose>;
export declare const keywordVolume: z.ZodObject<{
    query: z.ZodString;
    searchVolume: z.ZodNullable<z.ZodNumber>;
    source: z.ZodString;
}, z.core.$loose>;
export declare const issueDraft: z.ZodObject<{
    draftId: z.ZodString;
    title: z.ZodString;
    body: z.ZodString;
    labels: z.ZodArray<z.ZodString>;
    findingIds: z.ZodArray<z.ZodString>;
}, z.core.$loose>;
