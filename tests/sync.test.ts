import { describe, expect, it } from 'vitest';
import { describeSyncError, isTransientSyncError, runSyncQueue } from '../src/lib/sync';
import type { SyncQueueItem } from '../src/lib/storage';
import { translateAuthError } from '../src/components/AuthModal';

const item = (id: string): SyncQueueItem => ({
  id,
  op: 'update_shoot',
  payload: { id: `shoot-${id}`, patch: { status: 'shot' } },
  createdAt: '2026-12-02T10:00:00Z',
});

describe('sync error classification', () => {
  it('treats network failures as transient', () => {
    expect(isTransientSyncError(new TypeError('Failed to fetch'))).toBe(true);
    expect(isTransientSyncError({ message: 'NetworkError when attempting to fetch resource.' })).toBe(true);
    expect(isTransientSyncError({ status: 503, code: '' })).toBe(true);
  });

  it('treats PostgREST / RLS errors as permanent', () => {
    expect(isTransientSyncError({ code: '42501', message: 'new row violates row-level security policy' })).toBe(false);
    expect(isTransientSyncError({ code: '23505', message: 'duplicate key value' })).toBe(false);
  });

  it('describes RLS errors in Russian', () => {
    expect(describeSyncError({ code: '42501', message: 'x' })).toMatch(/Недостаточно прав/);
  });
});

describe('runSyncQueue', () => {
  it('drops a rejected item and keeps syncing the rest (queue never gets stuck)', async () => {
    const done: string[] = [];
    const res = await runSyncQueue([item('a'), item('b'), item('c')], async (it) => {
      if (it.id === 'b') throw { code: '42501', message: 'row-level security' };
      done.push(it.id);
    });
    expect(done).toEqual(['a', 'c']);
    expect(res.remaining).toEqual([]);
    expect(res.rejected.map((r) => r.item.id)).toEqual(['b']);
  });

  it('stops on a network error and keeps the order of the remaining items', async () => {
    const res = await runSyncQueue([item('a'), item('b'), item('c')], async (it) => {
      if (it.id === 'b') throw new TypeError('Failed to fetch');
    });
    expect(res.remaining.map((r) => r.id)).toEqual(['b', 'c']);
    expect(res.rejected).toEqual([]);
  });
});

describe('translateAuthError', () => {
  it('translates common Supabase auth messages', () => {
    expect(translateAuthError('Invalid login credentials')).toBe('Неверный email или пароль.');
    expect(translateAuthError('Signups not allowed for otp')).toMatch(/пригласить/);
  });
});
