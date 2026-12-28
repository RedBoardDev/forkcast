import type { SKaupatStore, StoreChain, StorePrice } from "@forkcast/core/contracts";

interface StoreSearch {
  readonly items: StorePrice[];
  readonly partial: boolean;
}

export interface StorePort {
  lookup(productId: string, storeId?: string): Promise<StorePrice | null>;
  search(
    query: string,
    storeId?: string,
    options?: { limit?: number; refresh?: boolean },
  ): Promise<StoreSearch>;
}

export interface SKaupatDirectory {
  find(query: string, chain?: StoreChain): Promise<{ items: SKaupatStore[]; total: number }>;
  locate(id: string, slug: string): Promise<SKaupatStore>;
}
