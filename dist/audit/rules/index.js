import { i18nRules } from './i18n.js';
import { onPageRules } from './onpage.js';
import { perfRules } from './perf.js';
import { schemaRules } from './schema.js';
import { siteRules } from './site.js';
export const allRules = [...siteRules, ...onPageRules, ...schemaRules, ...i18nRules, ...perfRules];
//# sourceMappingURL=index.js.map