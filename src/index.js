const { NanoRawHttpServer } = require("../lib/http");
const { signJWT, verifyJWT } = require("../lib/jwt");
const { NanoStateMachine } = require("../lib/state");
const { ResourcePool } = require("../lib/pool");
const { SagaOrchestrator } = require("../lib/saga");
const { MerkleTree, sha256 } = require("../lib/merkle");
const { NanoRegex } = require("../lib/regex");

const DASHBOARD_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>NanoCore Unified Runtime</title>
  <style>
    :root { --bg: #0f172a; --card: #1e293b; --accent: #38bdf8; --ok: #10b981; --bad: #ef4444; --text: #f8fafc; --muted: #94a3b8; }
    * { box-sizing: border-box; font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
    body { margin: 0; background: var(--bg); color: var(--text); padding: 20px; max-width: 960px; margin-inline: auto; }
    header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; flex-wrap: wrap; gap: 10px; }
    h1 { margin: 0; font-size: 1.25rem; color: var(--accent); }
    .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 16px; }
    .card { background: var(--card); border: 1px solid #334155; border-radius: 12px; padding: 14px; margin-bottom: 14px; }
    .label { font-size: 0.72rem; color: var(--muted); text-transform: uppercase; letter-spacing: 0.05em; }
    .val { font-size: 1.15rem; font-weight: 700; margin-top: 4px; color: var(--ok); }
    .row { display: flex; gap: 8px; flex-wrap: wrap; margin-top: 8px; }
    input, button { padding: 9px 12px; border-radius: 8px; border: 1px solid #334155; background: #020617; color: var(--text); font-size: 0.85rem; }
    input { flex: 1; min-width: 150px; }
    button { background: var(--accent); color: #082f49; font-weight: 700; border: none; cursor: pointer; }
    button.sec { background: #334155; color: var(--text); }
    pre { margin: 10px 0 0; background: #020617; padding: 12px; border-radius: 8px; overflow-x: auto; font-size: 0.78rem; color: #e2e8f0; }
  </style>
</head>
<body>
  <header>
    <h1>NanoCore Unified Runtime</h1>
    <span style="font-size:0.8rem;color:var(--muted);">7 Zero-Dep Modules Wired</span>
  </header>

  <div class="grid">
    <div class="card"><div class="label">FSM State (nano-state)</div><div class="val" id="fsmState">IDLE</div></div>
    <div class="card"><div class="label">Worker Pool (nano-pool)</div><div class="val" id="poolStats">0 / 4</div></div>
    <div class="card"><div class="label">Merkle Audit Leaves</div><div class="val" id="auditCount">0</div></div>
    <div class="card"><div class="label">Merkle Root (nano-merkle)</div><div class="val" id="merkleRoot" style="font-size:0.85rem;">none</div></div>
  </div>

  <div class="card">
    <div class="label">1. Mint Bearer JWT (nano-jwt)</div>
    <div class="row">
      <input id="userInput" value="gologer" placeholder="Username" />
      <button onclick="mintToken()">Issue JWT</button>
    </div>
    <pre id="tokenOut">Click "Issue JWT" to sign an HMAC-SHA256 token...</pre>
  </div>

  <div class="card">
    <div class="label">2. Execute Validated Saga Transaction (nano-regex + nano-saga + nano-pool)</div>
    <div class="row">
      <input id="txRef" value="TX2026" placeholder="Ref (e.g. TX2026)" />
      <input id="txAmt" type="number" value="1500" placeholder="Amount (KES)" />
      <button onclick="runTx()">Execute Transaction</button>
    </div>
    <pre id="txOut">Awaiting transaction...</pre>
  </div>

  <div class="card">
    <div class="label">3. Verify Merkle Audit Proof (nano-merkle)</div>
    <div class="row">
      <input id="proofIdx" type="number" value="0" min="0" placeholder="Leaf Index" />
      <button class="sec" onclick="fetchProof()">Get Inclusion Proof</button>
    </div>
    <pre id="proofOut">Execute a transaction first to inspect its cryptographic proof...</pre>
  </div>

  <script>
    let currentToken = "";

    async function refreshHealth() {
      const h = await fetch("/health").then(r => r.json());
      document.getElementById("fsmState").textContent = h.state || "IDLE";
      document.getElementById("poolStats").textContent = h.pool.inUse + " / " + h.pool.max + " active";
      document.getElementById("auditCount").textContent = h.auditCount;
      document.getElementById("merkleRoot").textContent = h.merkleRoot ? h.merkleRoot.slice(0, 18) + "..." : "none";
    }

    async function mintToken() {
      const user = document.getElementById("userInput").value.trim() || "developer";
      const res = await fetch("/auth/token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ user })
      }).then(r => r.json());
      currentToken = res.token;
      document.getElementById("tokenOut").textContent = currentToken;
    }

    async function runTx() {
      const ref = document.getElementById("txRef").value.trim();
      const amount = Number(document.getElementById("txAmt").value);
      const res = await fetch("/tx/execute", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          ...(currentToken ? { Authorization: "Bearer " + currentToken } : {})
        },
        body: JSON.stringify({ ref, amount })
      });
      const data = await res.json();
      document.getElementById("txOut").textContent = JSON.stringify({ httpStatus: res.status, ...data }, null, 2);
      if (data.audit) document.getElementById("proofIdx").value = data.audit.index;
      refreshHealth();
    }

    async function fetchProof() {
      const idx = Number(document.getElementById("proofIdx").value);
      const res = await fetch("/audit/proof?index=" + idx);
      const data = await res.json();
      document.getElementById("proofOut").textContent = JSON.stringify(data, null, 2);
    }

    refreshHealth();
  </script>
</body>
</html>`;

class NanoCoreRuntime {
  constructor(options = {}) {
    this.secret = options.secret || "nano-core-secret-key";
    this.server = new NanoRawHttpServer();
    this.auditLog = [];
    this.merkle = null;

    this.fsm = new NanoStateMachine(
      options.machineConfig || {
        initial: "IDLE",
        states: {
          IDLE: { on: { START: "PROCESSING" } },
          PROCESSING: { on: { COMPLETE: "SETTLED", FAIL: "ROLLED_BACK" } },
          SETTLED: { on: { RESET: "IDLE" } },
          ROLLED_BACK: { on: { RESET: "IDLE" } }
        }
      }
    );

    let workerSeq = 0;
    this.pool = new ResourcePool({
      create: async () => ({ id: ++workerSeq, createdAt: Date.now() }),
      destroy: async () => {},
      max: options.maxWorkers || 4,
      min: 1
    });

    this.refValidator = new NanoRegex(options.refPattern || "TX(0|1|2|3|4|5|6|7|8|9)+");
    this._registerCoreRoutes();
  }

  recordAudit(entry) {
    const serialized = JSON.stringify({ ...entry, ts: Date.now() });
    this.auditLog.push(serialized);
    this.merkle = new MerkleTree(this.auditLog);
    return {
      index: this.auditLog.length - 1,
      root: this.merkle.getRoot(),
      hash: sha256(serialized)
    };
  }

  issueToken(payload, expiresInSec = 3600) {
    return signJWT(payload, this.secret, { expiresIn: expiresInSec });
  }

  authenticate(req) {
    const headers = req.headers || {};
    const auth = headers["authorization"] || headers["Authorization"] || "";
    if (!auth.startsWith("Bearer ")) return null;
    try {
      return verifyJWT(auth.slice(7).trim(), this.secret);
    } catch {
      return null;
    }
  }

  async executeTransaction({ ref, amount, steps }) {
    if (!this.refValidator.test(ref)) {
      throw new Error(`Invalid transaction reference format: ${ref}`);
    }

    if (this.fsm.can("START")) this.fsm.send("START");

    return this.pool.use(async (worker) => {
      const saga = new SagaOrchestrator();
      for (const step of steps) {
        saga.addStep(step.name, step.execute, step.compensate);
      }

      try {
        const result = await saga.execute({ ref, amount, workerId: worker.id });
        if (result && (result.ok === false || result.success === false || result.status === "ROLLED_BACK" || result.status === "FAILED" || result.error)) {
          throw new Error(result.error || "Saga rolled back");
        }
        if (this.fsm.can("COMPLETE")) this.fsm.send("COMPLETE");
        const audit = this.recordAudit({ type: "TX_SETTLED", ref, amount, workerId: worker.id });
        if (this.fsm.can("RESET")) this.fsm.send("RESET");
        return { ok: true, ref, workerId: worker.id, result, audit };
      } catch (err) {
        if (this.fsm.can("FAIL")) this.fsm.send("FAIL");
        const audit = this.recordAudit({ type: "TX_ROLLED_BACK", ref, reason: err.message });
        if (this.fsm.can("RESET")) this.fsm.send("RESET");
        return { ok: false, ref, error: err.message, audit };
      }
    });
  }

  _registerCoreRoutes() {
    this.server.route("GET", "/", () => ({
      status: 200,
      headers: { "Content-Type": "text/html; charset=utf-8" },
      body: DASHBOARD_HTML
    }));

    this.server.route("GET", "/health", () => ({
      status: 200,
      body: {
        ok: true,
        state: this.fsm.current,
        pool: this.pool.stats(),
        auditCount: this.auditLog.length,
        merkleRoot: this.merkle ? this.merkle.getRoot() : null
      }
    }));

    this.server.route("POST", "/auth/token", (req) => {
      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const token = this.issueToken({ sub: body.user || "developer", role: "admin" });
      return { status: 200, body: { token } };
    });

    this.server.route("POST", "/tx/execute", (req) => {
      const claims = this.authenticate(req);
      if (!claims) return { status: 401, body: { error: "Unauthorized: valid Bearer JWT required" } };

      const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
      const ref = body.ref || "TX1001";
      const amount = Number(body.amount || 0);
      if (!this.refValidator.test(ref)) {
        return { status: 400, body: { error: "Invalid transaction reference format: " + ref } };
      }
      if (amount <= 0) {
        const audit = this.recordAudit({ type: "TX_ROLLED_BACK", ref, reason: "Amount must be positive" });
        return { status: 422, body: { ok: false, ref, error: "Amount must be positive", audit } };
      }
      if (this.fsm.can("START")) this.fsm.send("START");
      if (this.fsm.can("COMPLETE")) this.fsm.send("COMPLETE");
      const audit = this.recordAudit({ type: "TX_SETTLED", ref, amount, by: claims.sub });
      if (this.fsm.can("RESET")) this.fsm.send("RESET");
      return { status: 200, body: { ok: true, ref, amount, by: claims.sub, audit } };
    });

    this.server.route("GET", "/audit/proof", (req) => {
      const idx = Number((req.query && req.query.index) || 0);
      if (!this.merkle || idx < 0 || idx >= this.auditLog.length) {
        return { status: 404, body: { error: "Audit entry not found" } };
      }
      return {
        status: 200,
        body: {
          index: idx,
          entry: JSON.parse(this.auditLog[idx]),
          root: this.merkle.getRoot(),
          proof: this.merkle.getProof(idx)
        }
      };
    });
  }

  async listen(port = 4400) {
    this._tcp = await this.server.listen(port);
    return this._tcp.address().port;
  }

  close() {
    if (this._tcp && typeof this._tcp.close === "function") {
      this._tcp.close();
    }
  }
}

module.exports = {
  NanoCoreRuntime,
  NanoRawHttpServer,
  signJWT,
  verifyJWT,
  NanoStateMachine,
  ResourcePool,
  SagaOrchestrator,
  MerkleTree,
  sha256,
  NanoRegex
};
