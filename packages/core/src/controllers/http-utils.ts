import { Buffer } from "node:buffer";
import type { ServerResponse } from "node:http";
import type { z } from "zod";

export const CORS_HEADERS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, OPTIONS",
  "access-control-allow-headers": "content-type",
} as const;

export function sendJson(
  res: ServerResponse,
  statusCode: number,
  payload: unknown
): void {
  const body = JSON.stringify(payload);
  res.writeHead(statusCode, {
    "content-type": "application/json; charset=utf-8",
    ...CORS_HEADERS,
    "cache-control": "no-store",
  });
  res.end(body);
}

function sanitizeAttachmentFilename(filename?: string): string {
  const base = (filename ?? "")
    .replace(/[\r\n"\\/]+/g, "-")
    .replace(/[^a-zA-Z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!base) return "gridlock-repair-changelog.md";
  return base.endsWith(".md") ? base : `${base}.md`;
}

export function sendMarkdown(
  res: ServerResponse,
  statusCode: number,
  markdown: string,
  filename?: string
): void {
  const safeFilename = sanitizeAttachmentFilename(filename);
  res.writeHead(statusCode, {
    "content-type": "text/markdown; charset=utf-8",
    "content-disposition": `attachment; filename="${safeFilename}"`,
    ...CORS_HEADERS,
    "cache-control": "no-store",
  });
  res.end(markdown);
}

export function sendMethodNotAllowed(
  res: ServerResponse,
  allowedMethod: "GET" | "POST",
  message: string
): void {
  res.writeHead(405, {
    "content-type": "application/json; charset=utf-8",
    allow: allowedMethod,
    ...CORS_HEADERS,
    "cache-control": "no-store",
  });
  res.end(JSON.stringify({ error: "method_not_allowed", message }));
}

export function sendWebp(
  res: ServerResponse,
  webpBuffer: Buffer,
  options: { immutable: boolean }
): void {
  const cacheControl = options.immutable
    ? "public, max-age=31536000, immutable"
    : "no-store";
  res.writeHead(200, {
    "content-type": "image/webp",
    "content-length": String(webpBuffer.byteLength),
    ...CORS_HEADERS,
    "cache-control": cacheControl,
  });
  res.end(webpBuffer);
}

type ParsedQueryResult<T> =
  | { ok: true; data: T }
  | { ok: false; message: string; issues: readonly z.ZodIssue[] };

function parseSingleValueSearchParams<TSchema extends z.ZodTypeAny>(
  searchParams: URLSearchParams,
  schema: TSchema
): ParsedQueryResult<z.output<TSchema>> {
  const duplicateKeys = Array.from(new Set(searchParams.keys())).filter(
    (key) => searchParams.getAll(key).length > 1
  );
  if (duplicateKeys.length > 0) {
    return {
      ok: false,
      message: duplicateKeys.map((key) => `${key}: Duplicate query parameter is not permitted`).join("; "),
      issues: [],
    };
  }
  const parsed = schema.safeParse(Object.fromEntries(searchParams.entries()));
  if (!parsed.success) {
    return {
      ok: false,
      message: parsed.error.issues.map((i) => `${i.path.join(".") || "query"}: ${i.message}`).join("; "),
      issues: parsed.error.issues,
    };
  }
  return { ok: true, data: parsed.data };
}

export function parseQueryOrSendBadRequest<TSchema extends z.ZodTypeAny>(
  res: ServerResponse,
  searchParams: URLSearchParams,
  schema: TSchema
): z.output<TSchema> | null {
  const parsed = parseSingleValueSearchParams(searchParams, schema);
  if (!parsed.ok) {
    sendJson(res, 400, {
      error: "invalid_query_parameters",
      message: parsed.message,
      issues: parsed.issues,
    });
    return null;
  }
  return parsed.data;
}
