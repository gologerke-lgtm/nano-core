#!/usr/bin/env node
const { NanoCoreRuntime } = require("./index");

const port = Number(process.env.PORT || 4400);
const runtime = new NanoCoreRuntime({ secret: process.env.JWT_SECRET || "nano-core-secret-key" });

runtime.listen(port).then(() => {
  console.log(`NanoCore Unified Runtime listening on http://localhost:${port}`);
  console.log("Endpoints: GET /health | POST /auth/token | POST /tx/execute | GET /audit/proof?index=0");
});
