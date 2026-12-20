const calendar = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Lisbon" });

export function lisbonDay(now = new Date()) {
  return calendar.format(now);
}
