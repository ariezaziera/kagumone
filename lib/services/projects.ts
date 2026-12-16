import { db } from "@/lib/db";
import { settings } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { PROJECT_TEMPLATES_KEY, readTemplates } from "@/lib/project-rules";

/** Phase templates are set by management and stored in settings. */
export async function loadPhaseTemplates() {
  const row = await db.query.settings.findFirst({ where: eq(settings.key, PROJECT_TEMPLATES_KEY) });
  return readTemplates(row?.value);
}
