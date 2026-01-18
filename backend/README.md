# CWPI Backend (NestJS + TypeORM)

## Run

```bash
cd backend
npm i
npm run start:dev
```

Server listens on `http://localhost:3001`.

## Auth (stub)

All routes require `Authorization: Bearer <token>` header. Token is not verified yet.

## Endpoints

### POST /metrics/ingest

Accepts payload from extension.

```json
{
  "timestamp": 1711111111111,
  "tabId": 123,
  "pcId": "pc-1",
  "metrics": [
    { "timestamp": 1711111111111, "type": "jitterMs", "value": 5.23 },
    { "timestamp": 1711111111111, "type": "cwpiBase", "value": 0.82 }
  ],
  "meta": {
    "icePath": "p2p",
    "localCandidateType": "host",
    "remoteCandidateType": "srflx"
  }
}
```

### POST /metrics/aggregate

Aggregates stored metrics by type (or any requested group).

```json
{
  "from": 1711111110000,
  "to": 1711111120000,
  "types": ["rttMs", "jitterMs", "lossRate", "bitrateBps"],
  "groupBy": ["type", "pcId"]
}
```

Response contains `avg`, `min`, `max`, `count` per group.
