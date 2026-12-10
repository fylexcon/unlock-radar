# Unlock Radar

Unlock Radar watches a small set of Solana Streamflow cliffs. It gives advance warnings based on CoinGecko market data and adds confirmed withdrawal and token-account movement receipts as they appear. The historical NEET replay starts with the scheduled cliff and ends with an observed deposit into a new escrow.

## Run the demo

Use Node.js 24 and npm.

```sh
npm ci
npm run dev
```

Open http://localhost:3000 and choose **Replay**. The replay requires no credentials. **Live** includes a dated doge-head-coin snapshot when no fresh run is available.

```sh
npm test
npm run build
```
