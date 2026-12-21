import { ErrorWithCode } from "@calcom/lib/errors";

export const TEAM_LOGO_MAX_BYTES = 512 * 1024;

const DATA_URL = /^data:[^;,]*;base64,([A-Za-z0-9+/]+={0,2})$/;

type LogoMimeType = "image/png" | "image/jpeg" | "image/webp";

// The declared MIME type is client-controlled, so the type comes from the file's own signature.
function detectMimeType(bytes: Buffer): LogoMimeType | null {
  const isPng =
    bytes.length >= 8 &&
    bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
  if (isPng) return "image/png";
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  const isWebp =
    bytes.length >= 12 &&
    bytes.subarray(0, 4).toString("ascii") === "RIFF" &&
    bytes.subarray(8, 12).toString("ascii") === "WEBP";
  if (isWebp) return "image/webp";
  return null;
}

export function parseTeamLogoDataUrl(dataUrl: string): string {
  const match = DATA_URL.exec(dataUrl);
  if (!match) throw ErrorWithCode.Factory.BadRequest("Logo must be a base64 encoded image");

  const base64 = match[1];
  // Checked before decoding so an oversized payload is never allocated.
  if (Math.floor((base64.length * 3) / 4) - 2 > TEAM_LOGO_MAX_BYTES) {
    throw ErrorWithCode.Factory.BadRequest("Logo must be 512 KB or smaller");
  }

  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > TEAM_LOGO_MAX_BYTES) {
    throw ErrorWithCode.Factory.BadRequest("Logo must be 512 KB or smaller");
  }

  const mimeType = detectMimeType(bytes);
  if (!mimeType) throw ErrorWithCode.Factory.BadRequest("Logo must be a PNG, JPEG or WebP image");

  return `data:${mimeType};base64,${base64}`;
}
