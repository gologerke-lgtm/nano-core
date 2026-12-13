# nano-core

Unified, **zero-dependency Node.js microservice runtime and CLI** wiring together seven modular `nano-*` libraries into one self-contained framework:

- **nano-http** (`lib/http.js`): Raw TCP HTTP/1.1 server & router
- **nano-jwt** (`lib/jwt.js`): HMAC-SHA256 JSON Web Token signing & verification
- **nano-regex** (`lib/regex.js`): NFA-compiled regular expression validator
- **nano-state** (`lib/state.js`): Deterministic finite state machine (`IDLE -> PROCESSING -> SETTLED / ROLLED_BACK`)
- **nano-pool** (`lib/pool.js`): Async resource & worker pool manager
- **nano-saga** (`lib/saga.js`): Multi-step distributed transaction orchestrator with automatic rollback compensation
- **nano-merkle** (`lib/merkle.js`): SHA-256 Merkle tree & inclusion proof generator for tamper-evident audit logs

## Quick Start

```bash
npm start
```

## Built-in Endpoints

- `GET /health` - Returns current FSM state, worker pool stats, audit count, and current Merkle root
- `POST /auth/token` - Issues a signed Bearer JWT
- `POST /tx/execute` - Validates JWT & reference format (`TX[0-9]+`), executes a pooled saga transaction, and records a Merkle audit leaf
- `GET /audit/proof?index=0` - Returns the audit entry, Merkle root, and cryptographic inclusion proof

## Run Integration Tests

```bash
npm test
```
