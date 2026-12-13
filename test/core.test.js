const test = require("node:test");
const assert = require("node:assert/strict");
const { NanoCoreRuntime } = require("../src/index");

test("NanoCoreRuntime wires JWT, Regex, StateMachine, Pool, Saga, and MerkleTree", async () => {
  const core = new NanoCoreRuntime({ secret: "integration-secret" });

  // 1. Regex validation rejects malformed reference IDs
  await assert.rejects(
    () => core.executeTransaction({ ref: "BAD_REF", amount: 100, steps: [] }),
    /Invalid transaction reference/
  );

  // 2. Successful transaction executes pooled saga and records Merkle root
  const okTx = await core.executeTransaction({
    ref: "TX2026",
    amount: 2500,
    steps: [
      { name: "debit", execute: async () => "debited", compensate: async () => {} },
      { name: "credit", execute: async () => "credited", compensate: async () => {} }
    ]
  });
  assert.equal(okTx.ok, true);
  assert.equal(typeof okTx.audit.root, "string");
  assert.equal(core.fsm.current, "IDLE");

  // 3. Failing saga triggers rollback compensation and still logs tamper-evident audit entry
  let compensated = false;
  const failTx = await core.executeTransaction({
    ref: "TX2027",
    amount: 500,
    steps: [
      { name: "step1", execute: async () => "ok", compensate: async () => { compensated = true; } },
      { name: "step2", execute: async () => { throw new Error("Downstream timeout"); }, compensate: async () => {} }
    ]
  });
  assert.equal(failTx.ok, false);
  assert.equal(compensated, true);
  assert.equal(core.auditLog.length, 2);
  assert.equal(core.merkle.getProof(0).length > 0, true);
});

test("NanoCoreRuntime HTTP server enforces JWT auth and serves Merkle proofs", async () => {
  const core = new NanoCoreRuntime({ secret: "http-secret" });
  const port = 4489;
  await core.listen(port);
  const base = `http://127.0.0.1:${port}`;

  try {
    const unauth = await fetch(`${base}/tx/execute`, { method: "POST", body: "{}" });
    assert.equal(unauth.status, 401);

    const authRes = await fetch(`${base}/auth/token`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ user: "gologer" })
    });
    const { token } = await authRes.json();
    assert.ok(token);

    const txRes = await fetch(`${base}/tx/execute`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({ ref: "TX9001", amount: 1200 })
    });
    const txJson = await txRes.json();
    assert.equal(txRes.status, 200);
    assert.equal(txJson.ok, true);

    const proofRes = await fetch(`${base}/audit/proof?index=0`);
    const proofJson = await proofRes.json();
    assert.equal(proofRes.status, 200);
    assert.equal(proofJson.entry.ref, "TX9001");
  } finally {
    core.close();
  }
});
