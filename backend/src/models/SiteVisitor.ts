import mongoose, { Document, Model, Schema, Types } from "mongoose";

/**
 * First-party anonymous website visitor profile (PIPEDA-friendly).
 * Identified by a random visitorId cookie — no raw IP addresses are stored.
 */
export interface SiteVisitorDocument extends Document {
  visitorId: string;
  firstSeenAt: Date;
  lastSeenAt: Date;
  /** Optional link when the visitor later authenticates as a customer. */
  userId?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const siteVisitorSchema = new Schema<SiteVisitorDocument>(
  {
    visitorId: { type: String, required: true, trim: true, maxlength: 64 },
    firstSeenAt: { type: Date, required: true },
    lastSeenAt: { type: Date, required: true },
    userId: { type: Schema.Types.ObjectId, ref: "User" },
  },
  { timestamps: true },
);

siteVisitorSchema.index({ visitorId: 1 }, { unique: true });
siteVisitorSchema.index({ firstSeenAt: 1 });
siteVisitorSchema.index({ lastSeenAt: 1 });

siteVisitorSchema.set("toJSON", {
  transform: (_doc, ret) => {
    const json = ret as unknown as Record<string, unknown>;
    json.id = String(json._id);
    delete json._id;
    delete json.__v;
    return json;
  },
});

export const SiteVisitor: Model<SiteVisitorDocument> =
  mongoose.models.SiteVisitor || mongoose.model<SiteVisitorDocument>("SiteVisitor", siteVisitorSchema);

/** One row per visitor per Calgary calendar day — used for unique visitor KPIs. */
export interface SiteVisitorDayDocument extends Document {
  visitorId: string;
  /** YYYY-MM-DD in America/Edmonton */
  dayKey: string;
  dayStart: Date;
  /** True when this visitor's first-ever visit fell on this day. */
  isNew: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const siteVisitorDaySchema = new Schema(
  {
    visitorId: { type: String, required: true, trim: true, maxlength: 64 },
    dayKey: { type: String, required: true, trim: true },
    dayStart: { type: Date, required: true },
    isNew: { type: Boolean, required: true, default: false },
  },
  { timestamps: true },
);

siteVisitorDaySchema.index({ visitorId: 1, dayKey: 1 }, { unique: true });
siteVisitorDaySchema.index({ dayKey: 1, isNew: 1 });
siteVisitorDaySchema.index({ dayStart: 1 });

export const SiteVisitorDay: Model<SiteVisitorDayDocument> =
  mongoose.models.SiteVisitorDay ||
  mongoose.model<SiteVisitorDayDocument>("SiteVisitorDay", siteVisitorDaySchema);
