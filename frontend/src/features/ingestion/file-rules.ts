// What the backend accepts, checked in the browser first so a wrong file fails at once, without an upload.
// Keep in step with backend/app/core/config.py (max_file_size) and document_service.py (supported types).
import {formatBytes} from '@/lib/format';

export const ACCEPTED_EXTENSIONS = ['.pdf', '.docx', '.md', '.markdown', '.txt'] as const;
export const MAX_FILE_BYTES = 2 * 1024 * 1024;

/** For the file picker's `accept`. */
export const ACCEPT_ATTRIBUTE = ACCEPTED_EXTENSIONS.join(',');

export const FILE_RULES_SUMMARY = `PDF, Word (.docx), Markdown or plain text, up to ${formatBytes(MAX_FILE_BYTES)} each`;

/** Why a file cannot be uploaded, or null when it can. */
export function validateFile(file: Pick<File, 'name' | 'size'>): string | null {
  const name = file.name.toLowerCase();
  if (!ACCEPTED_EXTENSIONS.some((extension) => name.endsWith(extension))) {
    return 'Unsupported file type. Use PDF, Word (.docx), Markdown or plain text.';
  }
  if (file.size === 0) return 'This file is empty.';
  if (file.size > MAX_FILE_BYTES) return `This file is ${formatBytes(file.size)}. The limit is ${formatBytes(MAX_FILE_BYTES)}.`;
  return null;
}
