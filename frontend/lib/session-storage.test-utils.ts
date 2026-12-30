import { afterEach, beforeEach } from "bun:test";

class MemoryStorage implements Storage {
  private entries = new Map<string, string>();
  get length(): number {
    return this.entries.size;
  }
  key(index: number): string | null {
    return Array.from(this.entries.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.entries.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    this.entries.set(key, value);
  }
  removeItem(key: string): void {
    this.entries.delete(key);
  }
  clear(): void {
    this.entries.clear();
  }
}

/** BunにはsessionStorageが無いので、このファイルのテストの間だけ、テストごとに空のものを用意する */
export function provideSessionStorage(): void {
  beforeEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- 本物を偽物に替えるのではなく、Bunに無いブラウザの機能を補う
    globalThis.sessionStorage = new MemoryStorage();
  });

  afterEach(() => {
    // oxlint-disable-next-line landmines/no-test-doubles -- 上で補ったものを、ほかのテストファイルに残さない
    delete (globalThis as { sessionStorage?: Storage }).sessionStorage;
  });
}
