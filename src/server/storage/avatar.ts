import 'server-only';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';

export const AVATAR_BUCKET = 'profile-media';
export const AVATAR_MAX_BYTES = 4 * 1024 * 1024;
const SIZE = 256;

/** What the bytes actually are, from their signature (the file name and declared type are ignored). */
export function sniffImage(buf: Uint8Array): 'png' | 'jpeg' | 'webp' | 'gif' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0x89 && buf[1] === 0x50 && buf[2] === 0x4e && buf[3] === 0x47) return 'png';
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf[0] === 0x52 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x46 && buf[8] === 0x57 && buf[9] === 0x45 && buf[10] === 0x42 && buf[11] === 0x50) return 'webp';
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) return 'gif';
  return null;
}

/**
 * Decodes and re-encodes the picture as a 256px square WebP. Re-encoding drops
 * everything but the pixels (location data and other metadata included), and
 * anything that isn't a decodable image fails here.
 */
export async function normaliseAvatar(buf: Uint8Array): Promise<Buffer> {
  return sharp(buf, { limitInputPixels: 40_000_000, animated: false, failOn: 'error' })
    .rotate()
    .resize(SIZE, SIZE, { fit: 'cover', position: 'attention' })
    .webp({ quality: 82 })
    .toBuffer();
}

export function newAvatarPath(userId: string): string {
  return `avatars/${userId}/${randomBytes(12).toString('hex')}.webp`;
}
