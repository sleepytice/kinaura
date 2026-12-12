import {
  pgTable,
  text,
  timestamp,
  boolean,
  integer,
  jsonb,
  uuid,
  pgEnum,
  index,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import type { PlanContent, IntakeFacts, SlotRef } from "@/lib/types";
import { DEFAULT_HOURS, type OpeningHours } from "../lib/hours";

export const staffRole = pgEnum("staff_role", ["admin", "physio", "reception"]);
export const channel = pgEnum("channel", ["sms", "whatsapp", "email", "voice", "note"]);
export const direction = pgEnum("direction", ["in", "out"]);
export const sender = pgEnum("sender", ["patient", "kina", "staff", "system"]);
export const caseStatus = pgEnum("case_status", [
  "intake", // Kina is gathering what's missing
  "awaiting_review", // briefing + draft plan waiting for a physio
  "escalated", // red flag: a person must call the patient
  "plan_sent", // approved plan sent, booking offered
  "booked", // appointment made in the PMS
  "monitoring", // waiting on the check-in
  "needs_attention", // check-in says same/worse
  "closed",
]);
export const urgency = pgEnum("urgency", ["routine", "soon", "urgent", "emergency"]);

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () => timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** A clinic is a Kinaura workspace. Patients only ever see `brandName`. */
export const clinics = pgTable("clinics", {
  id: id(),
  slug: text("slug").notNull().unique(),
  name: text("name").notNull(),
  brandName: text("brand_name").notNull(),
  brandPrimary: text("brand_primary").notNull().default("#481e60"),
  brandAccent: text("brand_accent").notNull().default("#4aa49b"),
  logoUrl: text("logo_url"),
  timezone: text("timezone").notNull().default("Australia/Sydney"),
  openingHours: jsonb("opening_hours").$type<OpeningHours>().notNull().default(DEFAULT_HOURS),
  smsNumber: text("sms_number"), // E.164 number patients text / calls forward to
  whatsappNumber: text("whatsapp_number"),
  inboundEmail: text("inbound_email"), // forwarding address for the reception inbox
  replyFromEmail: text("reply_from_email"),
  checkInDays: integer("check_in_days").notNull().default(3),
  autoBookOnYes: boolean("auto_book_on_yes").notNull().default(true),
  createdAt: createdAt(),
});

export const locations = pgTable("locations", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  name: text("name").notNull(),
  externalId: text("external_id"),
});

export const practitioners = pgTable("practitioners", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  name: text("name").notNull(),
  externalId: text("external_id"),
  defaultLocationId: uuid("default_location_id").references(() => locations.id),
});

export const staffUsers = pgTable("staff_users", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  passwordHash: text("password_hash").notNull(),
  role: staffRole("role").notNull(),
  practitionerId: uuid("practitioner_id").references(() => practitioners.id),
  createdAt: createdAt(),
});

/** Local mirror of the PMS patient list. Nookal can't search by phone, so we match here. */
export const patients = pgTable(
  "patients",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
    externalId: text("external_id"),
    firstName: text("first_name"),
    lastName: text("last_name"),
    dob: text("dob"),
    mobile: text("mobile"),
    email: text("email"),
    primaryPractitionerId: uuid("primary_practitioner_id").references(() => practitioners.id),
    provisional: boolean("provisional").notNull().default(false), // not (yet) matched to the PMS
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    index("patients_clinic_mobile").on(t.clinicId, t.mobile),
    index("patients_clinic_email").on(t.clinicId, t.email),
    uniqueIndex("patients_clinic_external").on(t.clinicId, t.externalId),
  ],
);

export const conversations = pgTable(
  "conversations",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
    patientId: uuid("patient_id").references(() => patients.id),
    contactPhone: text("contact_phone"),
    contactEmail: text("contact_email"),
    preferredChannel: channel("preferred_channel").notNull().default("sms"),
    lastMessageAt: timestamp("last_message_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: createdAt(),
  },
  (t) => [index("conversations_clinic_phone").on(t.clinicId, t.contactPhone)],
);

export const messages = pgTable(
  "messages",
  {
    id: id(),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    direction: direction("direction").notNull(),
    channel: channel("channel").notNull(),
    sender: sender("sender").notNull(),
    staffUserId: uuid("staff_user_id").references(() => staffUsers.id),
    body: text("body").notNull(),
    meta: jsonb("meta").$type<Record<string, unknown>>(),
    externalId: text("external_id"),
    deliveryStatus: text("delivery_status"),
    createdAt: createdAt(),
  },
  (t) => [index("messages_conversation").on(t.conversationId, t.createdAt)],
);

/** One flare-up episode: from first contact to closed. */
export const cases = pgTable(
  "cases",
  {
    id: id(),
    clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
    patientId: uuid("patient_id").notNull().references(() => patients.id),
    conversationId: uuid("conversation_id").notNull().references(() => conversations.id),
    status: caseStatus("status").notNull().default("intake"),
    urgency: urgency("urgency").notNull().default("routine"),
    title: text("title"),
    intake: jsonb("intake").$type<IntakeFacts>(),
    redFlags: jsonb("red_flags").$type<string[]>(),
    report: text("report"), // Kina's briefing for the physio
    reviewWithinDays: integer("review_within_days"),
    assignedPractitionerId: uuid("assigned_practitioner_id").references(() => practitioners.id),
    offeredSlot: jsonb("offered_slot").$type<SlotRef>(),
    bookingExternalId: text("booking_external_id"),
    bookedAt: timestamp("booked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("cases_clinic_status").on(t.clinicId, t.status)],
);

export const plans = pgTable("plans", {
  id: id(),
  caseId: uuid("case_id").notNull().references(() => cases.id),
  version: integer("version").notNull(),
  content: jsonb("content").$type<PlanContent>().notNull(),
  approvedByStaffId: uuid("approved_by_staff_id").references(() => staffUsers.id),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  publicToken: text("public_token").unique(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  createdAt: createdAt(),
});

/** The physio's review chat with Kina on a case. */
export const reviewMessages = pgTable("review_messages", {
  id: id(),
  caseId: uuid("case_id").notNull().references(() => cases.id),
  role: text("role").$type<"physio" | "kina">().notNull(),
  staffUserId: uuid("staff_user_id").references(() => staffUsers.id),
  body: text("body").notNull(),
  createdAt: createdAt(),
});

export const checkIns = pgTable("check_ins", {
  id: id(),
  caseId: uuid("case_id").notNull().references(() => cases.id),
  dueAt: timestamp("due_at", { withTimezone: true }).notNull(),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  response: text("response").$type<"better" | "same" | "worse" | "unclear">(),
  respondedAt: timestamp("responded_at", { withTimezone: true }),
});

export const auditLog = pgTable("audit_log", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  actor: text("actor").notNull(), // "kina", "system", or a staff user id
  action: text("action").notNull(),
  entity: text("entity"),
  entityId: text("entity_id"),
  detail: jsonb("detail").$type<Record<string, unknown>>(),
  createdAt: createdAt(),
});

// ---- Mock PMS storage (used only when PMS_MODE=mock) ----

export const mockPmsAppointments = pgTable("mock_pms_appointments", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  practitionerExternalId: text("practitioner_external_id").notNull(),
  locationExternalId: text("location_external_id").notNull(),
  patientExternalId: text("patient_external_id"),
  start: timestamp("start", { withTimezone: true }).notNull(),
  durationMins: integer("duration_mins").notNull().default(30),
  kind: text("kind").notNull().default("booked"),
});

export const mockPmsNotes = pgTable("mock_pms_notes", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  patientExternalId: text("patient_external_id").notNull(),
  practitionerExternalId: text("practitioner_external_id"),
  date: timestamp("date", { withTimezone: true }).notNull().defaultNow(),
  html: text("html").notNull(),
  source: text("source").notNull().default("pms"),
});

export const mockPmsPatients = pgTable("mock_pms_patients", {
  id: id(),
  clinicId: uuid("clinic_id").notNull().references(() => clinics.id),
  externalId: text("external_id").notNull(),
  data: jsonb("data").$type<{
    firstName: string;
    lastName: string;
    dob: string | null;
    mobile: string | null;
    email: string | null;
    primaryPractitionerExternalId?: string | null;
  }>().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});
