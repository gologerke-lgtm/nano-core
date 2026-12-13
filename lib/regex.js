const EPSILON = null;

class State {
  constructor(isAccept = false) {
    this.isAccept = isAccept;
    this.transitions = []; // [{ symbol, to }]
  }

  addTransition(symbol, to) {
    this.transitions.push({ symbol, to });
  }
}

function toPostfix(pattern) {
  // Insert explicit concatenation operator '.'
  let explicit = "";
  const isLiteral = (c) => c && !["|", "*", "+", "?", "(", ")"].includes(c);

  for (let i = 0; i < pattern.length; i++) {
    const c1 = pattern[i];
    explicit += c1;
    if (c1 === "(" || c1 === "|") continue;
    const c2 = pattern[i + 1];
    if (c2 && (isLiteral(c2) || c2 === "(")) {
      explicit += ".";
    }
  }

  const precedence = { "|": 1, ".": 2, "*": 3, "+": 3, "?": 3 };
  const output = [];
  const ops = [];

  for (const ch of explicit) {
    if (ch === "(") {
      ops.push(ch);
    } else if (ch === ")") {
      while (ops.length && ops[ops.length - 1] !== "(") output.push(ops.pop());
      if (!ops.length) throw new Error("Unbalanced parentheses in pattern");
      ops.pop();
    } else if (precedence[ch]) {
      while (
        ops.length &&
        ops[ops.length - 1] !== "(" &&
        precedence[ops[ops.length - 1]] >= precedence[ch]
      ) {
        output.push(ops.pop());
      }
      ops.push(ch);
    } else {
      output.push(ch);
    }
  }

  while (ops.length) {
    const op = ops.pop();
    if (op === "(") throw new Error("Unbalanced parentheses in pattern");
    output.push(op);
  }
  return output;
}

function compileNFA(pattern) {
  const postfix = toPostfix(pattern);
  const stack = [];

  for (const tok of postfix) {
    if (tok === ".") {
      const b = stack.pop();
      const a = stack.pop();
      a.end.isAccept = false;
      a.end.addTransition(EPSILON, b.start);
      stack.push({ start: a.start, end: b.end });
    } else if (tok === "|") {
      const b = stack.pop();
      const a = stack.pop();
      const start = new State();
      const end = new State(true);
      start.addTransition(EPSILON, a.start);
      start.addTransition(EPSILON, b.start);
      a.end.isAccept = false;
      b.end.isAccept = false;
      a.end.addTransition(EPSILON, end);
      b.end.addTransition(EPSILON, end);
      stack.push({ start, end });
    } else if (tok === "*") {
      const a = stack.pop();
      const start = new State();
      const end = new State(true);
      start.addTransition(EPSILON, a.start);
      start.addTransition(EPSILON, end);
      a.end.isAccept = false;
      a.end.addTransition(EPSILON, a.start);
      a.end.addTransition(EPSILON, end);
      stack.push({ start, end });
    } else if (tok === "+") {
      const a = stack.pop();
      const start = new State();
      const end = new State(true);
      start.addTransition(EPSILON, a.start);
      a.end.isAccept = false;
      a.end.addTransition(EPSILON, a.start);
      a.end.addTransition(EPSILON, end);
      stack.push({ start, end });
    } else if (tok === "?") {
      const a = stack.pop();
      const start = new State();
      const end = new State(true);
      start.addTransition(EPSILON, a.start);
      start.addTransition(EPSILON, end);
      a.end.isAccept = false;
      a.end.addTransition(EPSILON, end);
      stack.push({ start, end });
    } else {
      const start = new State();
      const end = new State(true);
      start.addTransition(tok, end);
      stack.push({ start, end });
    }
  }

  if (stack.length !== 1) {
    if (pattern === "") {
      const s = new State(true);
      return { start: s, end: s };
    }
    throw new Error(`Invalid regex pattern: "${pattern}"`);
  }
  return stack[0];
}

function epsilonClosure(states) {
  const closure = new Set(states);
  const stack = [...states];
  while (stack.length > 0) {
    const curr = stack.pop();
    for (const { symbol, to } of curr.transitions) {
      if (symbol === EPSILON && !closure.has(to)) {
        closure.add(to);
        stack.push(to);
      }
    }
  }
  return closure;
}

class NanoRegex {
  constructor(pattern) {
    this.pattern = pattern;
    this.nfa = compileNFA(pattern);
  }

  test(input) {
    let current = epsilonClosure([this.nfa.start]);
    for (const ch of input) {
      const nextStates = [];
      for (const state of current) {
        for (const { symbol, to } of state.transitions) {
          if (symbol === ch || symbol === "_") {
            nextStates.push(to);
          }
        }
      }
      current = epsilonClosure(nextStates);
      if (current.size === 0) return false;
    }
    for (const state of current) {
      if (state.isAccept) return true;
    }
    return false;
  }
}

if (require.main === module) {
  const re = new NanoRegex("(a|b)+c?d*");
  for (const sample of ["a", "abbc", "bacddd", "c", "abcc"]) {
    console.log(`Pattern "${re.pattern}" vs "${sample}":`, re.test(sample));
  }

  // Immune to catastrophic backtracking on pathological (a+)+b input
  const evil = new NanoRegex("(a+)+b");
  const t0 = performance.now();
  const res = evil.test("a".repeat(28) + "c");
  console.log(`Pathological input test result=${res} in ${(performance.now() - t0).toFixed(2)}ms`);
}

module.exports = { NanoRegex, compileNFA };
