import Database from "better-sqlite3";
import { Injectable } from "@nestjs/common";

export type TransferRow = {
  blockNumber: number;
  blockHash: string;
  txHash: string;
  logIndex: number;
  from: string;
  to: string;
  value: string; // bigint as decimal string
};

@Injectable()
export class DbService {
  private db: Database.Database;

  constructor(filename = "data.sqlite") {
    this.db = new Database(filename);
    this.db.pragma("journal_mode = WAL");
    this.db.pragma("synchronous = NORMAL");
    this.migrate();
  }

  private migrate() {
    const createBlocks = `
      CREATE TABLE IF NOT EXISTS blocks (
        number INTEGER PRIMARY KEY,
        hash TEXT NOT NULL
      );`;
    const createTransfers = `
      CREATE TABLE IF NOT EXISTS transfers (
        blockNumber INTEGER NOT NULL,
        blockHash TEXT NOT NULL,
        txHash TEXT NOT NULL,
        logIndex INTEGER NOT NULL,
        fromAddr TEXT NOT NULL,
        toAddr TEXT NOT NULL,
        value TEXT NOT NULL,
        PRIMARY KEY (blockNumber, txHash, logIndex)
      );`;
    this.db.exec(createBlocks);
    this.db.exec(createTransfers);
  }

  getLastIndexedBlock(): any {
    const row = this.db
      .prepare("SELECT number, hash FROM blocks ORDER BY number DESC LIMIT 1")
      .get();
    return row ?? null;
  }

  getBlockHash(number: number): string | null {
    const row = this.db
      .prepare("SELECT hash FROM blocks WHERE number = ?")
      .get(number) as { hash: string } | undefined;
    return row?.hash ?? null;
  }

  upsertBlock(number: number, hash: string) {
    const stmt = this.db.prepare(
      "INSERT INTO blocks (number, hash) VALUES (?, ?) ON CONFLICT(number) DO UPDATE SET hash=excluded.hash"
    );
    stmt.run(number, hash);
  }

  insertTransfers(transfers: TransferRow[]) {
    const insert = this.db.prepare(
      "INSERT OR IGNORE INTO transfers (blockNumber, blockHash, txHash, logIndex, fromAddr, toAddr, value) VALUES (?, ?, ?, ?, ?, ?, ?)"
    );
    const txn = this.db.transaction((rows: TransferRow[]) => {
      for (const r of rows) {
        insert.run(
          r.blockNumber,
          r.blockHash,
          r.txHash,
          r.logIndex,
          r.from,
          r.to,
          r.value
        );
      }
    });
    txn(transfers);
  }

  deleteFromBlock(number: number) {
    const txn = this.db.transaction((n: number) => {
      this.db.prepare("DELETE FROM transfers WHERE blockNumber >= ?").run(n);
      this.db.prepare("DELETE FROM blocks WHERE number >= ?").run(n);
    });
    txn(number);
  }

  getBalance(address: string): bigint {
    const lower = address.toLowerCase();
    const sentStmt = this.db.prepare(
      "SELECT value FROM transfers WHERE fromAddr = ?"
    );
    const recvStmt = this.db.prepare(
      "SELECT value FROM transfers WHERE toAddr = ?"
    );
    let balance = 0n;
    for (const row of sentStmt.iterate(lower) as any) {
      balance -= BigInt(row.value);
    }
    for (const row of recvStmt.iterate(lower) as any) {
      balance += BigInt(row.value);
    }
    return balance;
  }
}
