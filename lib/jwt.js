const crypto = require("node:crypto");

function base64UrlEncode(input) {
  const buf = Buffer.isBuffer(input) ? input : Buffer.from(JSON.stringify(input), "utf8");
  return buf.toString("base64url");
}

function base64UrlDecode(str) {
  return JSON.parse(Buffer.from(str, "base64url").toString("utf8"));
}

function signHMAC(data, secret) {
  return crypto.createHmac("sha256", secret).update(data).digest("base64url");
}

function signJWT(payload, secret, { expiresInSec = 3600, nowSec = () => Math.floor(Date.now() / 1000) } = {}) {
  if (!secret) throw new Error("Secret key is required");
  const header = { alg: "HS256", typ: "JWT" };
  const iat = nowSec();
  const claims = { ...payload, iat };
  if (expiresInSec !== null && expiresInSec !== undefined) {
    claims.exp = iat + expiresInSec;
  }

  const encodedHeader = base64UrlEncode(header);
  const encodedPayload = base64UrlEncode(claims);
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = signHMAC(signingInput, secret);
  return `${signingInput}.${signature}`;
}

function verifyJWT(token, secret, { clockToleranceSec = 0, nowSec = () => Math.floor(Date.now() / 1000) } = {}) {
  if (!secret) throw new Error("Secret key is required");
  const parts = String(token).split(".");
  if (parts.length !== 3) throw new Error("Malformed JWT structure");

  const [encodedHeader, encodedPayload, signature] = parts;
  const header = base64UrlDecode(encodedHeader);
  if (header.alg !== "HS256" || header.typ !== "JWT") {
    throw new Error(`Unsupported JWT header: ${JSON.stringify(header)}`);
  }

  const expectedSig = signHMAC(`${encodedHeader}.${encodedPayload}`, secret);
  const sigBuf = Buffer.from(signature, "utf8");
  const expBuf = Buffer.from(expectedSig, "utf8");
  if (sigBuf.length !== expBuf.length || !crypto.timingSafeEqual(sigBuf, expBuf)) {
    throw new Error("Invalid JWT signature");
  }

  const payload = base64UrlDecode(encodedPayload);
  const current = nowSec();

  if (typeof payload.nbf === "number" && current + clockToleranceSec < payload.nbf) {
    throw new Error("JWT not yet valid (nbf)");
  }
  if (typeof payload.exp === "number" && current - clockToleranceSec >= payload.exp) {
    throw new Error("JWT has expired (exp)");
  }

  return payload;
}

if (require.main === module) {
  const secret = "super-secret-signing-key-2026";
  const token = signJWT({ sub: "user:njeri", role: "admin", scope: ["ledger:write"] }, secret, { expiresInSec: 900 });
  console.log("Signed HS256 JWT:", token);
  console.log("Verified Claims:", verifyJWT(token, secret));
}

module.exports = { signJWT, verifyJWT, base64UrlEncode, base64UrlDecode };
