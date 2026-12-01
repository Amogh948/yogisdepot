import { randomBytes } from "crypto";
import { Types } from "mongoose";
import { SiteVisitor, SiteVisitorDay } from "../../models/SiteVisitor";
import { addCalendarDays, zonedParts, zonedWallTimeToUtc } from "../../utils/sameDayDelivery";
import { calendarKey, SALES_TIME_ZONE } from "./analytics.insights";

export const VISITOR_COOKIE_NAME = "yd_vid";
const VISITOR_ID_RE = /^[a-zA-Z0-9_-]{16,64}$/;

function edmontonDayStart(daysAgo: number, now = new Date()): Date {
  const today = zonedParts(now, SALES_TIME_ZONE);
  const day = addCalendarDays(today, -daysAgo);
  return zonedWallTimeToUtc(
    { year: day.year, month: day.month, day: day.day, hour: 0, minute: 0, second: 0 },
    SALES_TIME_ZONE,
  );
}

function dayKeyFor(date: Date): string {
  return calendarKey(zonedParts(date, SALES_TIME_ZONE));
}

export function normalizeVisitorId(value: unknown): string | null {
  const raw = String(value || "").trim();
  if (!VISITOR_ID_RE.test(raw)) return null;
  return raw;
}

export function createVisitorId(): string {
  return randomBytes(16).toString("base64url");
}

export type TrafficPeriodStats = {
  visitors: number;
  newVisitors: number;
  returningVisitors: number;
};

async function trafficForRange(start: Date, endExclusive?: Date): Promise<TrafficPeriodStats> {
  const match: Record<string, unknown> = { dayStart: { $gte: start } };
  if (endExclusive) {
    (match.dayStart as Record<string, Date>).$lt = endExclusive;
  }

  const rows = await SiteVisitorDay.aggregate<{
    _id: string;
    isNew: boolean;
  }>([
    { $match: match },
    {
      $group: {
        _id: "$visitorId",
        // If any day in-range was their first day, they are "new" for this period.
        isNew: { $max: { $cond: ["$isNew", 1, 0] } },
      },
    },
  ]);

  let newVisitors = 0;
  for (const row of rows) {
    if (row.isNew) newVisitors += 1;
  }
  const visitors = rows.length;
  return {
    visitors,
    newVisitors,
    returningVisitors: Math.max(0, visitors - newVisitors),
  };
}

export const visitService = {
  /**
   * Record a storefront visit. Dedupes to one row per visitor per Calgary day.
   * Does not store IP addresses.
   */
  async recordVisit(input: {
    visitorId?: string | null;
    userId?: string | null;
    path?: string | null;
  }): Promise<{ visitorId: string; isNewVisitor: boolean }> {
    const now = new Date();
    const existingId = normalizeVisitorId(input.visitorId);
    const visitorId = existingId || createVisitorId();
    const dayKey = dayKeyFor(now);
    const dayStart = edmontonDayStart(0, now);

    let visitor = existingId ? await SiteVisitor.findOne({ visitorId: existingId }) : null;
    let isNewVisitor = false;

    if (!visitor) {
      isNewVisitor = true;
      visitor = await SiteVisitor.create({
        visitorId,
        firstSeenAt: now,
        lastSeenAt: now,
        userId: input.userId && Types.ObjectId.isValid(input.userId) ? input.userId : undefined,
      });
    } else {
      visitor.lastSeenAt = now;
      if (input.userId && Types.ObjectId.isValid(input.userId) && !visitor.userId) {
        visitor.userId = new Types.ObjectId(input.userId);
      }
      await visitor.save();
      // First-ever day still in Calgary "today" counts as new for today's KPI.
      isNewVisitor = dayKeyFor(visitor.firstSeenAt) === dayKey;
    }

    await SiteVisitorDay.updateOne(
      { visitorId, dayKey },
      {
        $setOnInsert: {
          visitorId,
          dayKey,
          dayStart,
          isNew: isNewVisitor,
        },
      },
      { upsert: true },
    );

    return { visitorId, isNewVisitor };
  },

  async trafficOverview(now = new Date()) {
    const todayStart = edmontonDayStart(0, now);
    const last7Start = edmontonDayStart(6, now);
    const last30Start = edmontonDayStart(29, now);
    const [today, last7, last30] = await Promise.all([
      trafficForRange(todayStart),
      trafficForRange(last7Start),
      trafficForRange(last30Start),
    ]);
    return {
      timeZone: SALES_TIME_ZONE,
      periods: { today, last7, last30 },
    };
  },
};
