import { Buffer } from "node:buffer";
import { createHash } from "node:crypto";
import sharp from "sharp";
import type {
  GeminiInteractionImageBlock,
  PainterImageEncodeResult,
  PainterImageEncoder,
} from "../interfaces/index.ts";

export interface SharpImageEncoderOptions {
  quality?: number;
}

const BASE64_RE =
  /^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const ALLOWED_INPUT_FORMATS = new Set(["jpeg", "png", "webp"]);
const MAX_DIMENSION = 4_096;
const MAX_INPUT_PIXELS = MAX_DIMENSION * MAX_DIMENSION;

export function createSharpImageEncoder(
  options?: SharpImageEncoderOptions
): PainterImageEncoder {
  const rawQuality =
    typeof options?.quality === "number" && Number.isFinite(options.quality)
      ? options.quality
      : 86;
  const quality = Math.min(100, Math.max(1, Math.round(rawQuality)));

  return async (
    outputImage: GeminiInteractionImageBlock | null | undefined
  ): Promise<PainterImageEncodeResult> => {
    const rawBase64 = (outputImage?.data ?? "")
      .replace(/[\r\n]+/g, "")
      .trim();
    if (
      rawBase64.length === 0 ||
      rawBase64.length % 4 !== 0 ||
      !BASE64_RE.test(rawBase64)
    ) {
      return {
        ok: false,
        reason: "Missing or invalid base64 image data in Gemini response",
      };
    }

    const decoded = Buffer.from(rawBase64, "base64");
    if (decoded.byteLength === 0) {
      return {
        ok: false,
        reason: "Decoded Gemini image payload is empty",
      };
    }

    try {
      const metadata = await sharp(decoded, {
        failOn: "error",
        limitInputPixels: MAX_INPUT_PIXELS,
      }).metadata();

      if (!metadata.format || !ALLOWED_INPUT_FORMATS.has(metadata.format)) {
        return {
          ok: false,
          reason: `Unsupported Gemini image format "${metadata.format ?? "unknown"}" (expected jpeg, png, or webp)`,
        };
      }

      const width = metadata.width ?? 0;
      const height = metadata.height ?? 0;
      if (
        width <= 0 ||
        width > MAX_DIMENSION ||
        height <= 0 ||
        height > MAX_DIMENSION
      ) {
        return {
          ok: false,
          reason: `Gemini image dimensions ${width}x${height} exceed ${MAX_DIMENSION}x${MAX_DIMENSION} limit`,
        };
      }

      const webpBuffer = await sharp(decoded, {
        failOn: "error",
        limitInputPixels: MAX_INPUT_PIXELS,
      })
        .webp({ quality })
        .toBuffer();

      const sha256 = createHash("sha256").update(webpBuffer).digest("hex");
      return { ok: true, webpBuffer, sha256 };
    } catch (error) {
      return {
        ok: false,
        reason:
          error instanceof Error
            ? `Failed to decode or encode Gemini image payload: ${error.message}`
            : "Failed to decode or encode Gemini image payload",
      };
    }
  };
}

export const sharpImageEncoder: PainterImageEncoder = createSharpImageEncoder();
