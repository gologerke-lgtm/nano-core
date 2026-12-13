const crypto = require("node:crypto");

function sha256(data) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

class MerkleTree {
  constructor(items = []) {
    if (items.length === 0) throw new Error("MerkleTree requires at least one item");
    this.leaves = items.map((item) => sha256(typeof item === "string" ? item : JSON.stringify(item)));
    this.layers = [this.leaves];
    this._build();
  }

  _build() {
    let current = this.leaves;
    while (current.length > 1) {
      const next = [];
      for (let i = 0; i < current.length; i += 2) {
        const left = current[i];
        const right = current[i + 1] ?? left; // Duplicate trailing odd node
        next.push(sha256(left + right));
      }
      this.layers.push(next);
      current = next;
    }
  }

  getRoot() {
    return this.layers[this.layers.length - 1][0];
  }

  getProof(index) {
    if (index < 0 || index >= this.leaves.length) {
      throw new Error(`Leaf index ${index} out of bounds`);
    }
    const proof = [];
    let idx = index;

    for (let level = 0; level < this.layers.length - 1; level++) {
      const layer = this.layers[level];
      const isRightNode = idx % 2 === 1;
      const siblingIdx = isRightNode ? idx - 1 : idx + 1;
      const siblingHash = layer[siblingIdx] ?? layer[idx];
      proof.push({
        position: isRightNode ? "left" : "right",
        hash: siblingHash,
      });
      idx = Math.floor(idx / 2);
    }
    return proof;
  }

  static verify(item, proof, expectedRoot) {
    let hash = sha256(typeof item === "string" ? item : JSON.stringify(item));
    for (const step of proof) {
      hash = step.position === "left" ? sha256(step.hash + hash) : sha256(hash + step.hash);
    }
    return hash === expectedRoot;
  }
}

if (require.main === module) {
  const txs = [
    { id: "TX-101", from: "alice", to: "bob", amount: 250 },
    { id: "TX-102", from: "bob", to: "charlie", amount: 100 },
    { id: "TX-103", from: "charlie", to: "diana", amount: 75 },
    { id: "TX-104", from: "diana", to: "alice", amount: 30 },
    { id: "TX-105", from: "alice", to: "eve", amount: 500 },
  ];

  const tree = new MerkleTree(txs);
  const root = tree.getRoot();
  const proof = tree.getProof(2);

  console.log("Merkle Root:", root);
  console.log("Inclusion Proof for TX-103 (O(log N) steps):", proof.length);
  console.log("Valid Proof Check:", MerkleTree.verify(txs[2], proof, root));
  console.log("Tampered Payload Check:", MerkleTree.verify({ ...txs[2], amount: 9999 }, proof, root));
}

module.exports = { MerkleTree, sha256 };
