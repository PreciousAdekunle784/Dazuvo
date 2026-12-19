import 'server-only';
import { randomUUID } from 'node:crypto';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Tables } from '@/lib/database.types';
import { AUDIO_EXTENSION, AUDIO_TYPES, sniffAudio, type AudioType } from './audioFormat';
import { EXTENSION, sniffImage, type ImageType } from './imageFormat';
import { sniffVideo, VIDEO_EXTENSION, VIDEO_TYPES, type VideoType } from './videoFormat';

/**
 * Private files for the API: images, audio and video that models made, and inputs
 * that callers uploaded. Objects live in the `ai-media` bucket, which only the
 * server can read or write; each has an ai_files row tying it to its
 * workspace. Callers reach them only through the API, for their own
 * workspace, or through signed links that expire.
 */

type Client = SupabaseClient<Database>;
export type AiFile = Tables<'ai_files'>;
export type FileKind = 'image' | 'audio' | 'video';

export const MEDIA_BUCKET = 'ai-media';
/** Largest image or audio file kept. */
export const MAX_FILE_BYTES = 25 * 1024 * 1024;
/** Largest video kept (the bucket's own limit). */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
export const maxBytesFor = (kind: FileKind) => (kind === 'video' ? MAX_VIDEO_BYTES : MAX_FILE_BYTES);
export const VIDEO_FILE_TYPES: readonly VideoType[] = VIDEO_TYPES;
export const IMAGE_FILE_TYPES: readonly ImageType[] = ['image/png', 'image/jpeg', 'image/webp'];
export const AUDIO_FILE_TYPES: readonly AudioType[] = AUDIO_TYPES;

/** The file store couldn't be reached or refused an operation. */
export class StorageFailure extends Error {}

/** A file can't be used as asked. `code` is the API error code. */
export class FileError extends Error {
  constructor(
    readonly code: 'file_not_found' | 'wrong_file_kind' | 'upload_incomplete' | 'unsupported_image' | 'unsupported_audio' | 'unsupported_video',
    message: string,
  ) {
    super(message);
  }
}

const extensionFor = (kind: FileKind, mimeType: string) =>
  kind === 'image' ? EXTENSION[mimeType as ImageType] : kind === 'audio' ? AUDIO_EXTENSION[mimeType as AudioType] : VIDEO_EXTENSION[mimeType as VideoType];
const FOLDER: Record<FileKind, string> = { image: 'images', audio: 'audio', video: 'videos' };
const KIND_NAME: Record<FileKind, string> = { image: 'an image', audio: 'audio', video: 'a video' };

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** A file of this workspace, or null. Files of other workspaces are never returned. */
export async function workspaceFile(admin: Client, workspaceId: string, id: string): Promise<AiFile | null> {
  if (!UUID.test(id)) return null;
  const { data } = await admin.from('ai_files').select('*').eq('id', id).eq('workspace_id', workspaceId).maybeSingle();
  return data;
}

export async function fileBytes(admin: Client, file: AiFile): Promise<Uint8Array> {
  const { data, error } = await admin.storage.from(file.bucket).download(file.storage_path);
  if (error || !data) throw new StorageFailure(error?.message ?? 'missing object');
  return new Uint8Array(await data.arrayBuffer());
}

/** A link to the file that works for `seconds`, then stops. */
export async function signedFileUrl(admin: Client, path: string, seconds: number): Promise<{ url: string; expiresAt: string }> {
  const { data, error } = await admin.storage.from(MEDIA_BUCKET).createSignedUrl(path, seconds);
  if (error || !data) throw new StorageFailure(error?.message ?? 'no signed URL');
  return { url: data.signedUrl, expiresAt: new Date(Date.now() + seconds * 1000).toISOString() };
}

export async function deleteFile(admin: Client, file: AiFile) {
  const { error: objError } = await admin.storage.from(file.bucket).remove([file.storage_path]);
  if (objError) throw new StorageFailure(objError.message);
  const { error } = await admin.from('ai_files').delete().eq('id', file.id).eq('workspace_id', file.workspace_id);
  if (error) throw new StorageFailure(error.message);
}

export type FileOrigin = {
  workspaceId: string;
  requestId: string;
  apiKeyId?: string | null;
  userId: string | null;
  model?: { id: string; slug: string } | null;
};

export type KeptFile = { id: string; path: string; mimeType: string; sizeBytes: number; width: number | null; height: number | null };

/** Keeps files DAZUVO produced, all or none: if any upload or the record fails, nothing is left behind. */
export async function keepFiles(
  admin: Client,
  origin: FileOrigin,
  files: { kind: FileKind; purpose: 'generated' | 'edited' | 'speech'; mimeType: string; data: Uint8Array; width?: number | null; height?: number | null }[],
): Promise<KeptFile[]> {
  const kept: (KeptFile & { kind: FileKind; purpose: string })[] = [];
  try {
    for (const f of files) {
      const id = randomUUID();
      const path = `${origin.workspaceId}/${FOLDER[f.kind]}/${id}.${extensionFor(f.kind, f.mimeType)}`;
      const { error } = await admin.storage.from(MEDIA_BUCKET).upload(path, f.data, { contentType: f.mimeType, upsert: false });
      if (error) throw new StorageFailure(error.message);
      kept.push({ id, path, kind: f.kind, purpose: f.purpose, mimeType: f.mimeType, sizeBytes: f.data.byteLength, width: f.width ?? null, height: f.height ?? null });
    }
    const { error } = await admin.from('ai_files').insert(
      kept.map((k) => ({
        id: k.id,
        workspace_id: origin.workspaceId,
        kind: k.kind,
        purpose: k.purpose,
        storage_path: k.path,
        mime_type: k.mimeType,
        size_bytes: k.sizeBytes,
        width: k.width,
        height: k.height,
        request_id: origin.requestId,
        api_key_id: origin.apiKeyId ?? null,
        user_id: origin.userId,
        model_id: origin.model?.id ?? null,
        model_slug: origin.model?.slug ?? null,
      })),
    );
    if (error) throw new StorageFailure(error.message);
    return kept.map(({ kind: _k, purpose: _p, ...k }) => k);
  } catch (e) {
    if (kept.length) await admin.storage.from(MEDIA_BUCKET).remove(kept.map((k) => k.path));
    throw e;
  }
}

// ─────────────────────────── Direct uploads ───────────────────────────

/** How long an upload link works (Supabase's signed upload links last two hours). */
export const UPLOAD_SECONDS = 2 * 60 * 60;

/**
 * Registers an upload and returns a link the caller sends the bytes to, straight
 * to storage. Nothing is trusted until the stored bytes are checked (readyFile).
 */
export async function createUpload(admin: Client, origin: FileOrigin, input: { kind: FileKind; mimeType: string; sizeBytes: number }) {
  const id = randomUUID();
  const path = `${origin.workspaceId}/uploads/${id}.${extensionFor(input.kind, input.mimeType)}`;
  const { error } = await admin.from('ai_files').insert({
    id,
    workspace_id: origin.workspaceId,
    kind: input.kind,
    purpose: 'uploaded',
    status: 'pending',
    storage_path: path,
    mime_type: input.mimeType,
    size_bytes: input.sizeBytes,
    request_id: origin.requestId,
    api_key_id: origin.apiKeyId ?? null,
    user_id: origin.userId,
  });
  if (error) throw new StorageFailure(error.message);
  const { data, error: signError } = await admin.storage.from(MEDIA_BUCKET).createSignedUploadUrl(path);
  if (signError || !data) {
    await admin.from('ai_files').delete().eq('id', id);
    throw new StorageFailure(signError?.message ?? 'no upload URL');
  }
  return { id, url: data.signedUrl, expiresAt: new Date(Date.now() + UPLOAD_SECONDS * 1000).toISOString() };
}

/**
 * The file, checked and ready, with its bytes. An upload is checked the first
 * time it's used: its stored bytes must be the kind it was registered as. One
 * that isn't is deleted. One whose bytes haven't arrived yet is refused.
 */
export async function readyFile(admin: Client, file: AiFile): Promise<{ file: AiFile; bytes: Uint8Array }> {
  if (file.status === 'ready') return { file, bytes: await fileBytes(admin, file) };
  const { data, error } = await admin.storage.from(file.bucket).download(file.storage_path);
  if (error || !data) throw new FileError('upload_incomplete', 'This file’s upload hasn’t finished. Send the bytes to its upload link first.');
  const bytes = new Uint8Array(await data.arrayBuffer());
  const kind = file.kind as FileKind;
  const reject = async (code: 'unsupported_image' | 'unsupported_audio' | 'unsupported_video', message: string): Promise<never> => {
    await deleteFile(admin, file).catch(() => {});
    throw new FileError(code, message);
  };
  let patch: Partial<AiFile> = { status: 'ready', size_bytes: bytes.byteLength };
  if (bytes.byteLength === 0 || bytes.byteLength > maxBytesFor(kind)) {
    return reject(`unsupported_${kind}`, `The uploaded file is empty or larger than ${kind === 'video' ? 50 : 25} MB, so it was deleted.`);
  }
  if (kind === 'image') {
    const info = sniffImage(bytes);
    if (!info || !(IMAGE_FILE_TYPES as readonly string[]).includes(info.mimeType)) return reject('unsupported_image', 'The uploaded file isn’t a PNG, JPEG or WebP image, so it was deleted.');
    patch = { ...patch, mime_type: info.mimeType, width: info.width, height: info.height };
  } else if (kind === 'video') {
    const info = sniffVideo(bytes);
    if (!info) return reject('unsupported_video', 'The uploaded file isn’t an MP4, WebM or MOV video, so it was deleted.');
    patch = { ...patch, mime_type: info.mimeType };
  } else {
    const info = sniffAudio(bytes);
    if (!info) return reject('unsupported_audio', 'The uploaded file isn’t a supported audio file (MP3, WAV, OGG, WebM, FLAC or M4A), so it was deleted.');
    patch = { ...patch, mime_type: info.mimeType };
  }
  const { data: updated, error: upError } = await admin.from('ai_files').update(patch).eq('id', file.id).select('*').single();
  if (upError || !updated) throw new StorageFailure(upError?.message ?? 'update failed');
  return { file: updated, bytes };
}

/** A file of this workspace, of the given kind, ready to use, with its bytes. */
export async function useFile(admin: Client, workspaceId: string, id: string, kind: FileKind) {
  const file = await workspaceFile(admin, workspaceId, id);
  if (!file) throw new FileError('file_not_found', 'There is no file with that ID in this key’s workspace.');
  if (file.kind !== kind) throw new FileError('wrong_file_kind', `That file is ${KIND_NAME[file.kind as FileKind]}, not ${KIND_NAME[kind]}.`);
  return readyFile(admin, file);
}
