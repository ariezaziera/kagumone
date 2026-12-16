// Pure reporting-line rules. No database access.

export type ReportingEdge = { personId: string; superiorId: string };

/**
 * Giving `personId` the superior `superiorId` would make a loop when `superiorId`
 * already reports, directly or through others, up to `personId`. Reporting to oneself is a loop too.
 */
export function wouldCreateCycle(edges: ReportingEdge[], personId: string, superiorId: string): boolean {
  if (personId === superiorId) return true;
  const seen = new Set<string>();
  const stack = [superiorId];
  while (stack.length > 0) {
    const current = stack.pop() as string;
    if (current === personId) return true;
    if (seen.has(current)) continue;
    seen.add(current);
    for (const edge of edges) if (edge.personId === current) stack.push(edge.superiorId);
  }
  return false;
}
