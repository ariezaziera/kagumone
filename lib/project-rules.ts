// Pure project progress rules. No database access.

export const PROJECT_TEMPLATES_KEY = "project.phase_templates";
export const PHASE_STATUSES = ["planned", "active", "completed"] as const;

export type PhaseTemplate = { name: string; phases: string[] };

export const DEFAULT_PHASE_TEMPLATES: PhaseTemplate[] = [
  {
    name: "Web project",
    phases: ["Planning & Discovery", "Information Architecture", "Design & Prototyping", "Development", "Testing & Go Live"],
  },
];

/** One template per line: "Name: phase one, phase two, phase three". */
export function parseTemplates(raw: string): PhaseTemplate[] {
  const out: PhaseTemplate[] = [];
  const seen = new Set<string>();
  for (const line of raw.split("\n")) {
    const at = line.indexOf(":");
    if (at < 1) continue;
    const name = line.slice(0, at).trim().slice(0, 60);
    const phases = [...new Set(line.slice(at + 1).split(",").map((item) => item.trim().slice(0, 80)).filter(Boolean))];
    if (!name || phases.length === 0 || seen.has(name.toLowerCase())) continue;
    seen.add(name.toLowerCase());
    out.push({ name, phases });
  }
  return out;
}

export function templatesToText(templates: PhaseTemplate[]) {
  return templates.map((item) => `${item.name}: ${item.phases.join(", ")}`).join("\n");
}

export function readTemplates(value: string | undefined): PhaseTemplate[] {
  try {
    const parsed = JSON.parse(value ?? "") as PhaseTemplate[];
    const ok = Array.isArray(parsed) ? parsed.filter((item) => item && typeof item.name === "string" && Array.isArray(item.phases) && item.phases.length > 0) : [];
    if (ok.length > 0) return ok;
  } catch {
    // use the defaults
  }
  return DEFAULT_PHASE_TEMPLATES;
}

/** Draft tasks are not planned work yet, so they stay out of the count. */
export function taskProgress(tasks: { status: string }[]) {
  const counted = tasks.filter((task) => task.status !== "draft");
  const done = counted.filter((task) => task.status === "completed").length;
  const awaitingReview = counted.filter((task) => task.status === "submitted").length;
  return { counted: counted.length, done, awaitingReview, percent: counted.length === 0 ? null : Math.round((done / counted.length) * 100) };
}

export function phaseProgress(phases: { status: string }[]) {
  const done = phases.filter((phase) => phase.status === "completed").length;
  return { total: phases.length, done, percent: phases.length === 0 ? null : Math.round((done / phases.length) * 100) };
}

/** Late means the project end date has passed and the project is not closed. */
export function projectSchedule(input: { endAt: Date | string | null; status: string; now?: Date }) {
  if (!input.endAt) return { daysLeft: null as number | null, late: false };
  const end = new Date(input.endAt).getTime();
  const daysLeft = Math.ceil((end - (input.now ?? new Date()).getTime()) / 86_400_000);
  const closed = input.status === "completed" || input.status === "archived";
  return { daysLeft, late: !closed && daysLeft < 0 };
}
