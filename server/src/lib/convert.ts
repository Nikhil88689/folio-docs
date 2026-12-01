import path from 'node:path';
import mammoth from 'mammoth';
import { marked } from 'marked';
import { HttpError } from '../errors.js';
import { sanitizeDocHtml } from './sanitize.js';

export const SUPPORTED_EXTENSIONS = ['.txt', '.md', '.markdown', '.docx'] as const;
export const MAX_UPLOAD_BYTES = 4 * 1024 * 1024; // Vercel caps request bodies at 4.5 MB;

export interface ConvertedFile {
  title: string;
  html: string;
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

/** Blank-line separated blocks become paragraphs; single newlines become <br>. */
export function textToHtml(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .split(/\n{2,}/)
    .map((block) => block.trim())
    .filter(Boolean)
    .map((block) => `<p>${escapeHtml(block).replace(/\n/g, '<br>')}</p>`)
    .join('');
}

function titleFromFilename(filename: string): string {
  const base = path.basename(filename, path.extname(filename));
  const cleaned = base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  return (cleaned || 'Imported document').slice(0, 200);
}

/** Turns an uploaded file into sanitized editor HTML. Throws 415 for unsupported types. */
export async function convertUpload(filename: string, buffer: Buffer): Promise<ConvertedFile> {
  const ext = path.extname(filename).toLowerCase();
  if (!(SUPPORTED_EXTENSIONS as readonly string[]).includes(ext)) {
    throw new HttpError(
      415,
      `Unsupported file type "${ext || 'unknown'}". Supported: .txt, .md, .docx`,
      'unsupported_file_type',
    );
  }

  let html: string;
  if (ext === '.docx') {
    try {
      html = (await mammoth.convertToHtml({ buffer })).value;
    } catch {
      throw new HttpError(422, 'That .docx file could not be read. Is it a valid Word document?', 'unreadable_file');
    }
  } else {
    const text = buffer.toString('utf8');
    if (text.includes('\u0000')) {
      throw new HttpError(422, 'That file looks binary, not text.', 'unreadable_file');
    }
    html = ext === '.txt' ? textToHtml(text) : await marked.parse(text, { gfm: true, breaks: false });
  }

  const clean = sanitizeDocHtml(html).trim();
  return { title: titleFromFilename(filename), html: clean || '<p></p>' };
}
