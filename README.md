# Reorg-Safe ERC-20 Transfer Indexer (NestJS)

Minimal indexer that ingests ERC-20 Transfer logs, handles reorgs, and exposes balance endpoint.

## Setup

1. Copy .env:

```
cp .env.example .env
```

2. Install and run:

```
npm install
npm run dev
```

Server on http://localhost:3000.

## Env
- RPC_URL: JSON-RPC endpoint (default Cloudflare mainnet)
- RPC_URLS: optional comma-separated list for failover
- TOKEN_ADDRESS: ERC-20 contract (default DAI)
- START_BLOCK: first block to index (suggest recent)
- CONFIRMATIONS: min confirmations for safety (default 6)
- REORG_LOOKBACK: extra lookback blocks to rescan each loop (default = CONFIRMATIONS)
- CHAIN_ID: network id for provider (default 1 mainnet)
- PORT: server port

## Endpoints
- GET /health
- GET /balance/:address -> { address, balance }

## Notes
- Idempotency via (blockNumber, txHash, logIndex) primary key.
- Reorg handling by storing block hash and rolling back on mismatch.
- SQLite WAL mode for simple persistence.
- If you see Unauthorized or BAD_DATA from a public RPC, either remove that URL from RPC_URLS or add a provider that doesn’t require keys. Set CHAIN_ID to avoid network auto-detection flakiness.
