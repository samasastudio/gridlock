import { z } from "zod";

export const Sha256HashSchema = z
  .string()
  .regex(/^[a-f0-9]{64}$/, "Expected 64-character lowercase hex SHA-256 hash");

export type Sha256Hash = z.infer<typeof Sha256HashSchema>;

export const TdlrProjectNumberSchema = z
  .string()
  .regex(/^TABS\d+$/, "Expected TDLR TABS project number (e.g. TABS2027003697)");

export type TdlrProjectNumber = z.infer<typeof TdlrProjectNumberSchema>;

export const IsoCalendarDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, "Expected YYYY-MM-DD calendar date");

export type IsoCalendarDate = z.infer<typeof IsoCalendarDateSchema>;

export const PositiveIntegerStringSchema = z
  .string()
  .regex(/^\d+$/, "Expected positive integer")
  .transform((val) => Number.parseInt(val, 10));

export const GcsBucketUriSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\/+$/, ""))
  .refine(
    (value) =>
      /^gs:\/\/[a-z0-9][a-z0-9._-]{1,61}[a-z0-9]$/.test(value) &&
      !value.slice(5).includes(".."),
    "Expected GCS bucket URI (e.g. gs://samasastudio-gridlock-artifacts) without object path segments"
  );

export type GcsBucketUri = z.infer<typeof GcsBucketUriSchema>;

export const GcpProjectIdSchema = z
  .string()
  .trim()
  .regex(
    /^[a-z][a-z0-9-]{4,28}[a-z0-9]$/,
    "Expected valid Google Cloud project ID (6-30 lowercase letters, digits, or hyphens)"
  );

export type GcpProjectId = z.infer<typeof GcpProjectIdSchema>;

export const HttpUrlSchema = z
  .string()
  .trim()
  .transform((value) => value.replace(/\/+$/, ""))
  .refine((value) => {
    try {
      const url = new URL(value);
      return url.protocol === "http:" || url.protocol === "https:";
    } catch {
      return false;
    }
  }, "Expected a valid http:// or https:// URL");

export type HttpUrl = z.infer<typeof HttpUrlSchema>;
