const PARIS_DAY = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit" });

/** Today's calendar date in Paris (YYYY-MM-DD): the team's day, not the server's UTC one. */
export function parisDate(now: Date = new Date()): string {
  return PARIS_DAY.format(now);
}
