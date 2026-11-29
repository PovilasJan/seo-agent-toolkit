// Owner: Stream A. One file per area under rules/; every rule is registered here. Rule ids are listed in notes/10-architecture.md §2.6.
import type { AuditRule } from '../../types.js';
import { i18nRules } from './i18n.js';
import { onPageRules } from './onpage.js';
import { perfRules } from './perf.js';
import { schemaRules } from './schema.js';
import { siteRules } from './site.js';

export const allRules: AuditRule[] = [...siteRules, ...onPageRules, ...schemaRules, ...i18nRules, ...perfRules];
