import { Injectable } from '@angular/core';

@Injectable({ providedIn: 'root' })
export class HistoryImages {
  private database?: Promise<IDBDatabase>;
  private writes = Promise.resolve();
  private open() {
    return this.database ??= new Promise<IDBDatabase>((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('Image storage unavailable')); return; }
      const request = indexedDB.open('snapcompare-history-images', 1);
      request.onupgradeneeded = () => request.result.createObjectStore('images');
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('Image storage blocked'));
    });
  }
  private async transaction(mode: IDBTransactionMode, action: (store: IDBObjectStore) => void) {
    const database = await this.open();
    await new Promise<void>((resolve, reject) => {
      const transaction = database.transaction('images', mode);
      transaction.oncomplete = () => resolve();
      transaction.onerror = transaction.onabort = () => reject(transaction.error);
      action(transaction.objectStore('images'));
    });
  }
  put(key: string, image: string) {
    const write = this.writes.then(() => this.transaction('readwrite', (store) => { store.put(image, key); }));
    this.writes = write.catch(() => {});
    return write;
  }
  remove(key: string) {
    const write = this.writes.then(() => this.transaction('readwrite', (store) => { store.delete(key); }));
    this.writes = write.catch(() => {});
    return write;
  }
  async get(key: string): Promise<string | undefined> {
    await this.writes;
    let image: unknown;
    await this.transaction('readonly', (store) => { const request = store.get(key); request.onsuccess = () => { image = request.result; }; });
    return typeof image === 'string' && /^data:image\/(jpeg|png|webp);base64,/.test(image) ? image : undefined;
  }
}
