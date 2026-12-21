import { ErrorWithCode } from "@calcom/lib/errors";
import { convertImageToPng } from "@calcom/lib/server/imageUtils";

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

// The stored row is always served as image/png by the avatar route, so every accepted format is re-encoded.
// Re-encoding also drops metadata and any bytes appended after the image.
export async function normalizeTeamLogo(dataUrl: string): Promise<string> {
  const match = DATA_URL.exec(dataUrl);
  if (!match) throw ErrorWithCode.Factory.BadRequest("team_logo_invalid_format");

  const base64 = match[1];
  // Checked before decoding so an oversized payload is never allocated.
  if (Math.floor((base64.length * 3) / 4) - 2 > TEAM_LOGO_MAX_BYTES) {
    throw ErrorWithCode.Factory.BadRequest("team_logo_too_large");
  }

  const bytes = Buffer.from(base64, "base64");
  if (bytes.length > TEAM_LOGO_MAX_BYTES) {
    throw ErrorWithCode.Factory.BadRequest("team_logo_too_large");
  }

  if (!detectMimeType(bytes)) throw ErrorWithCode.Factory.BadRequest("team_logo_invalid_type");

  try {
    const png = await convertImageToPng(bytes);
    return `data:image/png;base64,${png.toString("base64")}`;
  } catch {
    throw ErrorWithCode.Factory.BadRequest("team_logo_invalid_format");
  }
}
