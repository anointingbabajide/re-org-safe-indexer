import {
  Injectable,
  Logger,
  OnModuleInit,
  OnModuleDestroy,
} from "@nestjs/common";
import { ethers } from "ethers";
import { DbService, TransferRow } from "./db.service";

const TRANSFER_TOPIC =
  "0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef";

@Injectable()
export class IndexerService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(IndexerService.name);
  private provider!: ethers.JsonRpcProvider;
  private rpcUrls: string[] = [];
  private rpcIndex = 0;
  private currentRpcUrl = "";
  private db = new DbService(process.env.SQLITE_FILE || "data.sqlite");
  private running = false;
  private timer?: ReturnType<typeof setTimeout>;

  async onModuleInit() {
    const urls = (
      process.env.RPC_URLS ||
      process.env.RPC_URL ||
      "https://cloudflare-eth.com"
    )
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean);
    this.rpcUrls = urls;
    this.setProvider(0);
    this.running = true;
    // Kick off loop
    this.loop().catch((e) => this.logger.error("Loop error", e));
  }

  async onModuleDestroy() {
    this.running = false;
    if (this.timer) clearTimeout(this.timer);
  }

  private scheduleNext(ms = 3000) {
    if (!this.running) return;
    this.timer = setTimeout(
      () => this.loop().catch((e) => this.logger.error("Loop error", e)),
      ms
    );
  }

  private setProvider(indexDelta: number) {
    if (!this.rpcUrls.length) this.rpcUrls = ["https://cloudflare-eth.com"];
    this.rpcIndex =
      (this.rpcIndex + indexDelta + this.rpcUrls.length) % this.rpcUrls.length;
    const url = this.rpcUrls[this.rpcIndex];
    const chainId = Number(process.env.CHAIN_ID || 1);
    this.provider = new ethers.JsonRpcProvider(url, chainId);
    this.currentRpcUrl = url;
    this.logger.warn(`Using RPC[${this.rpcIndex}]: ${url}`);
  }

  private get tokenAddress(): string {
    const addr = process.env.TOKEN_ADDRESS;
    if (!addr) throw new Error("TOKEN_ADDRESS not set");
    return ethers.getAddress(addr);
  }

  private get confirmations(): number {
    return Number(process.env.CONFIRMATIONS || 6);
  }

  private get startBlock(): number | undefined {
    const n = process.env.START_BLOCK
      ? Number(process.env.START_BLOCK)
      : undefined;
    return n && n > 0 ? n : undefined;
  }

  private get reorgLookback(): number {
    const n = process.env.REORG_LOOKBACK
      ? Number(process.env.REORG_LOOKBACK)
      : this.confirmations;
    return n > 0 ? n : this.confirmations;
  }

  public getCurrentRpcUrl(): string {
    return this.currentRpcUrl || "Not initialized";
  }
  private async loop() {
    try {
      await this.syncOnce();
    } catch (e) {
      this.logger.error("syncOnce failed", e as any);
    } finally {
      this.scheduleNext();
    }
  }

  public getIndexerStatus() {
    return {
      isRunning: this.running,
      currentRpc: this.currentRpcUrl || "Not initialized",
      rpcIndex: this.rpcIndex,
      totalRpcs: this.rpcUrls.length,
      rpcUrls: this.rpcUrls,
    };
  }
  private async withRetry<T>(
    fn: () => Promise<T>,
    label = "rpc",
    attempts = 3,
    baseDelayMs = 800
  ): Promise<T> {
    let lastErr: any;
    for (let i = 0; i < attempts; i++) {
      try {
        return await fn();
      } catch (err) {
        lastErr = err;
        const delay = baseDelayMs * Math.pow(2, i);
        this.logger.warn(
          `${label} failed (attempt ${i + 1}/${attempts}): ${String(err)}`
        );
        await new Promise((res) => setTimeout(res, delay));
        // Rotate provider on subsequent attempts
        if (this.rpcUrls.length > 1) this.setProvider(1);
      }
    }
    throw lastErr;
  }

  private async syncOnce() {
    const latestNumber = await this.withRetry(
      () => this.provider.getBlockNumber(),
      "getBlockNumber"
    );
    const safe = latestNumber - this.confirmations;

    const last = this.db.getLastIndexedBlock();
    let from = last
      ? Math.max(this.startBlock ?? 0, last.number - this.reorgLookback + 1)
      : this.startBlock ?? safe - 1000; // default small backfill
    if (from < 0) from = 0;
    if (from > safe) return; // up-to-date

    const to = Math.min(from + 499, safe); // paginate by 500 blocks
    await this.processRange(from, to);
  }

  private async processRange(from: number, to: number) {
    this.logger.log(`Syncing ${from}-${to}`);
    const filter = {
      address: this.tokenAddress,
      topics: [TRANSFER_TOPIC],
      fromBlock: BigInt(from),
      toBlock: BigInt(to),
    } as ethers.Filter;

    const logs = await this.withRetry(
      () => this.provider.getLogs(filter),
      "getLogs"
    );
    // Group by blockNumber for reorg detection per block
    const byBlock = new Map<number, ethers.Log[]>();
    for (const log of logs) {
      const arr = byBlock.get(Number(log.blockNumber)) || [];
      arr.push(log);
      byBlock.set(Number(log.blockNumber), arr);
    }

    for (let bn = from; bn <= to; bn++) {
      const block = await this.withRetry(
        () => this.provider.getBlock(bn),
        `getBlock ${bn}`
      );
      if (!block) continue; // unlikely
      const hash = block.hash!;

      // Reorg check: verify stored hash for this block if exists
      const storedHash = this.db.getBlockHash(bn);
      if (storedHash && storedHash !== hash) {
        this.logger.warn(
          `Reorg detected at ${bn}: ${storedHash} -> ${hash}. Rolling back.`
        );
        this.db.deleteFromBlock(bn);
      }

      const tlogs = byBlock.get(bn) || [];
      const rows: TransferRow[] = tlogs.map((lg: ethers.Log) => ({
        blockNumber: Number(lg.blockNumber),
        blockHash: lg.blockHash!,
        txHash: lg.transactionHash,
        logIndex: lg.index,
        from: ethers.getAddress("0x" + lg.topics[1].slice(26)).toLowerCase(),
        to: ethers.getAddress("0x" + lg.topics[2].slice(26)).toLowerCase(),
        value: BigInt(lg.data).toString(),
      }));

      if (rows.length) this.db.insertTransfers(rows);
      this.db.upsertBlock(bn, hash);
    }
  }
}
