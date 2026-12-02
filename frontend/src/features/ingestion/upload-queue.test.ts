import {describe, expect, it} from 'vitest';
import {nextToUpload, summarize, uploadQueueReducer, type UploadItem} from './upload-queue';

const file = (name: string) => new File(['x'], name);

function added(...names: (string | [string, string])[]): UploadItem[] {
  return uploadQueueReducer([], {
    type: 'added',
    items: names.map((entry, index) => (Array.isArray(entry) ? {id: `${index}`, file: file(entry[0]), error: entry[1]} : {id: `${index}`, file: file(entry), error: null})),
  });
}

describe('uploadQueueReducer', () => {
  it('queues valid files and rejects invalid ones on arrival', () => {
    const items = added('a.md', ['b.docx', 'Unsupported']);
    expect(items.map((item) => item.status)).toEqual(['queued', 'rejected']);
    expect(items[1]?.error).toBe('Unsupported');
  });

  it('moves a file through uploading to submitted', () => {
    let items = added('a.md');
    items = uploadQueueReducer(items, {type: 'started', id: '0'});
    expect(items[0]?.status).toBe('uploading');
    items = uploadQueueReducer(items, {type: 'submitted', id: '0'});
    expect(items[0]).toMatchObject({status: 'submitted'});
  });

  it('requeues only failed files on retry', () => {
    let items = added('a.md', ['b.docx', 'Unsupported']);
    items = uploadQueueReducer(items, {type: 'failed', id: '0', error: 'Qdrant is unavailable.'});
    items = uploadQueueReducer(items, {type: 'retried', id: '0'});
    items = uploadQueueReducer(items, {type: 'retried', id: '1'});
    expect(items.map((item) => item.status)).toEqual(['queued', 'rejected']);
    expect(items[0]?.error).toBeUndefined();
  });

  it('never removes the file being submitted', () => {
    let items = uploadQueueReducer(added('a.md', 'b.md'), {type: 'started', id: '0'});
    items = uploadQueueReducer(items, {type: 'removed', id: '0'});
    items = uploadQueueReducer(items, {type: 'removed', id: '1'});
    expect(items.map((item) => item.id)).toEqual(['0']);
  });

  it('clears finished files and keeps work in progress', () => {
    let items = added('a.md', 'b.md', 'c.md', ['d.exe', 'Unsupported']);
    items = uploadQueueReducer(items, {type: 'submitted', id: '0'});
    items = uploadQueueReducer(items, {type: 'started', id: '1'});
    items = uploadQueueReducer(items, {type: 'cleared-finished'});
    expect(items.map((item) => item.id)).toEqual(['1', '2']);
  });
});

describe('nextToUpload', () => {
  it('waits while a file is uploading, then takes the oldest queued file', () => {
    let items = added('a.md', 'b.md');
    expect(nextToUpload(items)?.id).toBe('0');
    items = uploadQueueReducer(items, {type: 'started', id: '0'});
    expect(nextToUpload(items)).toBeNull();
    items = uploadQueueReducer(items, {type: 'submitted', id: '0'});
    expect(nextToUpload(items)?.id).toBe('1');
  });
});

describe('summarize', () => {
  it('counts submitted files, pending work and problems', () => {
    let items = added('a.md', 'b.md', 'c.md', ['d.exe', 'Unsupported']);
    items = uploadQueueReducer(items, {type: 'submitted', id: '0'});
    items = uploadQueueReducer(items, {type: 'failed', id: '1', error: 'x'});
    expect(summarize(items)).toEqual({submitted: 1, pending: 1, problems: 2});
  });
});
