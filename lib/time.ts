const APP_TIMEZONE = process.env.APP_TIMEZONE || "America/New_York";

type ZonedParts = {
  dateKey: string;
  weekday: string;
  hour: number;
  minute: number;
};

function readPart(parts: Intl.DateTimeFormatPart[], type: string) {
  return parts.find((part) => part.type === type)?.value ?? "";
}

export function getAppTimeZone() {
  return APP_TIMEZONE;
}

export function getZonedNow(now = new Date()): ZonedParts {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: APP_TIMEZONE,
    weekday: "short",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false
  }).formatToParts(now);

  const year = readPart(parts, "year");
  const month = readPart(parts, "month");
  const day = readPart(parts, "day");

  return {
    dateKey: `${year}-${month}-${day}`,
    weekday: readPart(parts, "weekday"),
    hour: Number(readPart(parts, "hour")),
    minute: Number(readPart(parts, "minute"))
  };
}

export function getTodayAvailability(now = new Date()) {
  const zoned = getZonedNow(now);
  const isWeekend = zoned.weekday === "Sat" || zoned.weekday === "Sun";
  const beforeRelease = zoned.hour < 6;

  return {
    ...zoned,
    isWeekend,
    beforeRelease,
    isLive: !isWeekend && !beforeRelease
  };
}
