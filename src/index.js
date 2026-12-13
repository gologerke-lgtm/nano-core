const { NanoRawHttpServer } = require("../lib/http");
const { signJWT, verifyJWT } = require("../lib/jwt");
const { NanoStateMachine } = require("../lib/state");
const { ResourcePool } = require("../lib/pool");
const { SagaOrchestrator } = require("../lib/saga");
const { MerkleTree, sha256 } = require("../lib/merkle");
const { NanoRegex } = require("../lib/regex");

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
