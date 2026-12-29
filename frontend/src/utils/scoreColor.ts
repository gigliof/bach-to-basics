/** The colour a score (0-100) is written in */
export function scoreColor(score: number): string {
  if (score >= 80) return "var(--color-success-text)";
  if (score >= 50) return "var(--color-caution-text)";
  return "var(--color-danger-text)";
}
