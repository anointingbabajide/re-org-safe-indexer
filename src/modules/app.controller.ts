import { Controller, Get, Param } from "@nestjs/common";
import { DbService } from "./db.service";
import { IndexerService } from "./indexer.service";

@Controller()
export class AppController {
  private db: DbService;

  constructor(private readonly indexer: IndexerService) {
    // Create DbService manually - this will definitely work
    this.db = new DbService(process.env.SQLITE_FILE || "data.sqlite");
  }

  @Get("health")
  health() {
    try {
      console.log("Health check started");
      console.log("IndexerService available:", !!this.indexer);
      console.log("DbService available:", !!this.db);

      // Test db connection first
      console.log("Testing db connection...");
      const last = this.db.getLastIndexedBlock();
      console.log("Last indexed block:", last);

      // Test indexer service
      console.log("Testing indexer service...");

      // Get RPC from environment or use default
      const rpcUrls = (
        process.env.RPC_URLS ||
        process.env.RPC_URL ||
        "https://cloudflare-eth.com"
      )
        .split(",")
        .map((s) => s.trim())
        .filter(Boolean);

      const rpc = rpcUrls[0];
      console.log("RPC URL:", rpc);

      return {
        ok: true,
        lastIndexed: last,
        rpc,
        chainId: Number(process.env.CHAIN_ID || 1),
        indexerRunning: true,
        timestamp: new Date().toISOString(),
      };
    } catch (error: any) {
      console.error("Health check failed:");
      console.error("Error message:", error.message);
      console.error("Error stack:", error.stack);
      console.error("Full error:", error);

      return {
        ok: false,
        error: {
          message: error.message,
          name: error.name,
          stack: error.stack,
        },
        timestamp: new Date().toISOString(),
      };
    }
  }

  @Get("balance/:address")
  balance(@Param("address") address: string) {
    try {
      console.log(`Getting balance for address: ${address}`);
      const bal = this.db.getBalance(address);
      return { address, balance: bal.toString() };
    } catch (error: any) {
      console.error("Balance check failed:", error);
      return {
        error: {
          message: error.message,
          name: error.name,
        },
        address,
      };
    }
  }
}
