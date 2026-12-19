import {describe, expect, it} from 'vitest';
import {MAX_FILE_BYTES, validateFile} from './file-rules';

describe('validateFile', () => {
  it('accepts supported types regardless of case', () => {
    for (const name of ['guide.pdf', 'Policy.DOCX', 'README.MD', 'notes.markdown', 'faq.txt']) {
      expect(validateFile({name, size: 10})).toBeNull();
    }
  });

  it('rejects other types', () => {
    expect(validateFile({name: 'report.doc', size: 10})).toMatch(/Unsupported file type/);
    expect(validateFile({name: 'pdf', size: 10})).toMatch(/Unsupported file type/);
  });

  it('rejects empty and oversized files', () => {
    expect(validateFile({name: 'a.txt', size: 0})).toBe('This file is empty.');
    expect(validateFile({name: 'a.txt', size: MAX_FILE_BYTES})).toBeNull();
    expect(validateFile({name: 'a.txt', size: MAX_FILE_BYTES + 1})).toMatch(/The limit is 2.0 MB/);
  });
});
