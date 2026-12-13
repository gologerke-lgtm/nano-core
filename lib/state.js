class NanoStateMachine {
  constructor({ id = "fsm", initial, context = {}, states = {} }) {
    if (!initial || !states[initial]) {
      throw new Error(`Invalid initial state: "${initial}"`);
    }
    this.id = id;
    this.current = initial;
    this.context = { ...context };
    this.states = states;
    this.history = [{ state: initial, event: "@@INIT", timestamp: Date.now() }];
  }

  can(event, payload = {}) {
    const stateDef = this.states[this.current];
    const transition = stateDef?.on?.[event];
    if (!transition) return false;
    const spec = typeof transition === "string" ? { target: transition } : transition;
    if (spec.guard && !spec.guard(this.context, payload)) return false;
    return Boolean(this.states[spec.target]);
  }

  send(event, payload = {}) {
    const stateDef = this.states[this.current];
    const transition = stateDef?.on?.[event];
    if (!transition) {
      throw new Error(`No transition for event "${event}" in state "${this.current}"`);
    }

    const spec = typeof transition === "string" ? { target: transition } : transition;
    if (spec.guard && !spec.guard(this.context, payload)) {
      throw new Error(`Guard rejected event "${event}" in state "${this.current}"`);
    }

    const nextStateDef = this.states[spec.target];
    if (!nextStateDef) {
      throw new Error(`Target state "${spec.target}" does not exist`);
    }

    if (stateDef.onExit) stateDef.onExit(this.context, payload);
    if (spec.action) spec.action(this.context, payload);

    this.current = spec.target;
    if (nextStateDef.onEntry) nextStateDef.onEntry(this.context, payload);

    this.history.push({ state: this.current, event, timestamp: Date.now() });
    return { state: this.current, context: { ...this.context } };
  }
}

if (require.main === module) {
  const paymentFsm = new NanoStateMachine({
    id: "payment-lifecycle",
    initial: "PENDING",
    context: { retries: 0, amount: 2500, receiptId: null },
    states: {
      PENDING: {
        on: {
          AUTHORIZE: {
            target: "AUTHORIZED",
            guard: (ctx) => ctx.amount > 0,
          },
          CANCEL: "CANCELLED",
        },
      },
      AUTHORIZED: {
        on: {
          CAPTURE: {
            target: "SETTLED",
            action: (ctx, payload) => {
              ctx.receiptId = payload.receiptId;
            },
          },
          FAIL: {
            target: "FAILED",
            action: (ctx) => {
              ctx.retries += 1;
            },
          },
        },
      },
      FAILED: {
        on: {
          RETRY: {
            target: "PENDING",
            guard: (ctx) => ctx.retries < 3,
          },
        },
      },
      SETTLED: {},
      CANCELLED: {},
    },
  });

  console.log("Initial:", paymentFsm.current);
  console.log("After AUTHORIZE:", paymentFsm.send("AUTHORIZE"));
  console.log("After FAIL:", paymentFsm.send("FAIL"));
  console.log("After RETRY:", paymentFsm.send("RETRY"));
  console.log("After AUTHORIZE:", paymentFsm.send("AUTHORIZE"));
  console.log("After CAPTURE:", paymentFsm.send("CAPTURE", { receiptId: "RCP-8841" }));
  console.log("Transition History:", paymentFsm.history.map((h) => `${h.event} -> ${h.state}`));
}

module.exports = { NanoStateMachine };
