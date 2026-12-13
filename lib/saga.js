class SagaOrchestrator {
  constructor() {
    this.steps = [];
    this.completedKeys = new Map(); // idempotencyKey -> result
  }

  addStep(name, action, compensate = null) {
    this.steps.push({ name, action, compensate });
    return this;
  }

  async execute(initialContext = {}, { idempotencyKey = null } = {}) {
    if (idempotencyKey && this.completedKeys.has(idempotencyKey)) {
      return { ...this.completedKeys.get(idempotencyKey), deduplicated: true };
    }

    const context = { ...initialContext };
    const completed = [];
    const trace = [];

    for (const step of this.steps) {
      try {
        const output = await step.action(context);
        if (output && typeof output === "object") {
          Object.assign(context, output);
        }
        completed.push({ step, output });
        trace.push({ step: step.name, status: "COMPLETED" });
      } catch (err) {
        trace.push({ step: step.name, status: "FAILED", error: err.message });

        // Roll back previously completed steps in reverse (LIFO) order
        const compensations = [];
        for (let i = completed.length - 1; i >= 0; i--) {
          const { step: prevStep, output: prevOutput } = completed[i];
          if (!prevStep.compensate) continue;
          try {
            await prevStep.compensate(context, prevOutput);
            compensations.push({ step: prevStep.name, status: "COMPENSATED" });
          } catch (compErr) {
            compensations.push({ step: prevStep.name, status: "COMPENSATION_FAILED", error: compErr.message });
          }
        }

        return {
          status: "ROLLED_BACK",
          failedStep: step.name,
          error: err.message,
          trace,
          compensations,
        };
      }
    }

    const outcome = { status: "COMMITTED", context, trace, deduplicated: false };
    if (idempotencyKey) {
      this.completedKeys.set(idempotencyKey, outcome);
    }
    return outcome;
  }
}

if (require.main === module) {
  (async () => {
    const state = { balance: 1000, stock: 5, shipmentCreated: false };

    const checkoutSaga = new SagaOrchestrator()
      .addStep(
        "debit-wallet",
        async (ctx) => {
          state.balance -= ctx.amount;
          return { debited: ctx.amount };
        },
        async (ctx) => {
          state.balance += ctx.amount;
        }
      )
      .addStep(
        "reserve-inventory",
        async (ctx) => {
          state.stock -= ctx.qty;
          return { reserved: ctx.qty };
        },
        async (ctx) => {
          state.stock += ctx.qty;
        }
      )
      .addStep("dispatch-courier", async (ctx) => {
        if (ctx.simulateCourierOutage) {
          throw new Error("Courier API 504 Gateway Timeout");
        }
        state.shipmentCreated = true;
        return { trackingId: "TRK-771" };
      });

    const failedRun = await checkoutSaga.execute({ amount: 400, qty: 2, simulateCourierOutage: true });
    console.log("Failed Saga Outcome:", failedRun);
    console.log("State After LIFO Compensation:", state);

    const okRun = await checkoutSaga.execute(
      { amount: 400, qty: 2, simulateCourierOutage: false },
      { idempotencyKey: "order-901" }
    );
    console.log("\nCommitted Saga Status:", okRun.status, "| Final State:", state);
  })();
}

module.exports = { SagaOrchestrator };
