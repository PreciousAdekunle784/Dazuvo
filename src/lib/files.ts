export const MAX_UPLOAD_BYTES = 25 * 1024 * 1024;

export type AssetKind = 'brand_logo' | 'brand_guideline' | 'document' | 'reference' | 'project_file' | 'chat_attachment';

const IMAGES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/svg+xml'];
const DOCS = [
  'application/pdf',
  'text/plain',
  'text/markdown',
  'text/csv',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  'application/vnd.ms-excel',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-powerpoint',
  'application/vnd.openxmlformats-officedocument.presentationml.presentation',
];

export const ALLOWED_TYPES: Record<AssetKind, string[]> = {
  brand_logo: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'],
  brand_guideline: ['application/pdf', 'image/png', 'image/jpeg', ...DOCS.filter((d) => d.includes('officedocument'))],
  document: [...DOCS, ...IMAGES],
  reference: [...IMAGES, ...DOCS],
  project_file: [...IMAGES, ...DOCS],
  // Files sent with a message: images and readable documents.
  chat_attachment: [...IMAGES.filter((t) => t !== 'image/svg+xml'), 'application/pdf', 'text/plain', 'text/markdown', 'text/csv'],
};

export const KIND_LABEL: Record<AssetKind, string> = {
  brand_logo: 'Logo',
  brand_guideline: 'Brand guidelines',
  document: 'Document',
  reference: 'Reference',
  project_file: 'Project file',
  chat_attachment: 'Conversation file',
};

export const ASSET_KINDS = Object.keys(KIND_LABEL) as AssetKind[];

export function acceptFor(kind: AssetKind) {
  return ALLOWED_TYPES[kind].join(',');
}

export function formatBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(0)} KB`;
  return `${(n / 1024 / 1024).toFixed(1)} MB`;
}

export function safeFileName(name: string) {
  const dot = name.lastIndexOf('.');
  const base = (dot > 0 ? name.slice(0, dot) : name).normalize('NFKD').replace(/[^\w.-]+/g, '-').replace(/-+/g, '-').replace(/^-|-$/g, '');
  const ext = dot > 0 ? name.slice(dot + 1).replace(/[^\w]/g, '').slice(0, 10) : '';
  return `${(base || 'file').slice(0, 80)}${ext ? `.${ext}` : ''}`;
}
