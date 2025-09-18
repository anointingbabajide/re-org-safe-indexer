import { Controller, Get, Param } from '@nestjs/common';
import { DbService } from './db.service';
import { IndexerService } from './indexer.service';

@Controller()
export class AppController {
  private db = new DbService(process.env.SQLITE_FILE || 'data.sqlite');
  constructor(private readonly indexer: IndexerService) {}

  @Get('health')
  health() {
  const last = this.db.getLastIndexedBlock();
  return { ok: true, lastIndexed: last, rpc: this.indexer.getCurrentRpcUrl() };
  }

  @Get('balance/:address')
  balance(@Param('address') address: string) {
    const bal = this.db.getBalance(address);
    return { address, balance: bal.toString() };
  }
}
