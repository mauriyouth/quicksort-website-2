/**
 * Registers Quicksort OS's French strings. Imported first in main.tsx so
 * module-level t() calls elsewhere see them.
 *
 * Each file in ./fr/ default-exports one area's French dictionary
 * (English text → French text); they are merged here, so areas can be
 * translated without touching a shared file.
 */
import { addTranslations } from "@quicksort/i18n";
import hrUi from "@quicksort/hr-ui/fr";

const areas = import.meta.glob<{ default: Record<string, string> }>("./fr/*.ts", { eager: true });

addTranslations(hrUi);
for (const area of Object.values(areas)) addTranslations(area.default);
