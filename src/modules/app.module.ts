import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { IndexerService } from './indexer.service';

@Module({
  imports: [],
  controllers: [AppController],
  providers: [IndexerService],
})
export class AppModule {}
