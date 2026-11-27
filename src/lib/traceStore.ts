import type { RunTrace } from '../types';
import { modernizeNode } from '../config/starterGraph';

const DB_NAME = 'star-atlas.run-traces';
const DB_VERSION = 1;
const STORE_NAME = 'runs';

/** 本地最多保留的运行记录数量，内存历史与 IndexedDB 保持一致 */
export const RUN_HISTORY_LIMIT = 8;

let dbPromise: Promise<IDBDatabase> | null = null;

function openDb(): Promise<IDBDatabase> {
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('当前环境不支持 IndexedDB'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME, { keyPath: 'id' });
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      db.onversionchange = () => {
        db.close();
        dbPromise = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      dbPromise = null;
      reject(request.error ?? new Error('无法打开运行记录数据库'));
    };
  });
  return dbPromise;
}

function isRunTrace(value: unknown): value is RunTrace {
  if (!value || typeof value !== 'object') return false;
  const trace = value as Partial<RunTrace>;
  return (
    typeof trace.id === 'string' &&
    typeof trace.task === 'string' &&
    typeof trace.startedAt === 'number' &&
    typeof trace.durationMs === 'number' &&
    typeof trace.providerLabel === 'string' &&
    (trace.status === 'success' || trace.status === 'error' || trace.status === 'canceled') &&
    Array.isArray(trace.nodes) &&
    Array.isArray(trace.edges) &&
    Array.isArray(trace.events)
  );
}

async function readAll(): Promise<RunTrace[]> {
  const db = await openDb();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readonly');
    const request = tx.objectStore(STORE_NAME).getAll();
    request.onsuccess = () => {
      const traces = Array.isArray(request.result)
        ? request.result.filter(isRunTrace)
        : [];
      resolve(traces.sort((a, b) => b.startedAt - a.startedAt));
    };
    request.onerror = () => reject(request.error ?? new Error('读取运行记录失败'));
  });
}

async function removeStale(db: IDBDatabase, staleIds: string[]): Promise<void> {
  if (staleIds.length === 0) return;
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    const store = tx.objectStore(STORE_NAME);
    for (const id of staleIds) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error ?? new Error('清理运行记录失败'));
    tx.onabort = () => reject(tx.error ?? new Error('清理运行记录被中断'));
  });
}

/** 读取最近的运行记录；存储不可用时返回空数组，不影响实时运行。 */
export async function listTraces(): Promise<RunTrace[]> {
  try {
    const traces = await readAll();
    return traces
      .slice(0, RUN_HISTORY_LIMIT)
      .map((trace) => ({ ...trace, nodes: trace.nodes.map(modernizeNode) }));
  } catch {
    return [];
  }
}

/** 保存一次运行轨迹，并淘汰超过上限的旧记录。 */
export async function saveTrace(trace: RunTrace): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).put(trace);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('保存运行记录失败'));
      tx.onabort = () => reject(tx.error ?? new Error('保存运行记录被中断'));
    });
    const all = await readAll();
    await removeStale(db, all.slice(RUN_HISTORY_LIMIT).map((item) => item.id));
  } catch {
    // IndexedDB 不可用（隐私模式等）时，历史仍保留在当前内存中
  }
}

export async function removeTrace(id: string): Promise<void> {
  try {
    const db = await openDb();
    await removeStale(db, [id]);
  } catch {
    // ignore
  }
}

export async function clearTraces(): Promise<void> {
  try {
    const db = await openDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error ?? new Error('清空运行记录失败'));
      tx.onabort = () => reject(tx.error ?? new Error('清空运行记录被中断'));
    });
  } catch {
    // ignore
  }
}