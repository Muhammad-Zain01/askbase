import {describe, expect, it} from 'vitest';
import {fileFormat, MAX_FILE_BYTES, validateFile} from './file-rules';

describe('validateFile', () => {
  it('accepts supported types regardless of case', () => {
    for (const name of ['guide.pdf', 'README.MD', 'notes.markdown', 'faq.txt', 'Plan.DOCX', 'prices.xlsx', 'deck.pptx', 'list.csv']) {
      expect(validateFile({name, size: 10})).toBeNull();
    }
  });

  it('rejects other types', () => {
    for (const name of ['old.doc', 'old.xls', 'old.ppt', 'photo.png']) {
      expect(validateFile({name, size: 10})).toMatch(/Unsupported file type/);
    }
    expect(validateFile({name: 'pdf', size: 10})).toMatch(/Unsupported file type/);
  });

  it('names the format', () => {
    expect(['Plan.DOCX', 'prices.xlsx', 'deck.pptx', 'list.csv', 'a.pdf', 'a.md', 'a.txt'].map(fileFormat))
      .toEqual(['Word', 'Excel', 'PowerPoint', 'CSV', 'PDF', 'Markdown', 'Text']);
  });

  it('rejects empty and oversized files', () => {
    expect(validateFile({name: 'a.txt', size: 0})).toBe('This file is empty.');
    expect(validateFile({name: 'a.txt', size: MAX_FILE_BYTES})).toBeNull();
    expect(validateFile({name: 'a.txt', size: MAX_FILE_BYTES + 1})).toMatch(/The limit is 2.0 MB/);
  });
});
