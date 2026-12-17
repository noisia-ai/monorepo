export function limit(text) {
  if (!/^(?:0|[1-9]\d{0,8})(?:\.\d{1,6})?$/u.test(text)) throw Error("invalid_limit");
  const [integer, part = ""] = text.split(".");
  const micro = Number(integer + part.padEnd(6, "0"));
  if (!Number.isSafeInteger(micro) || micro <= 0) throw Error("invalid_limit");
  return micro;
}

export function ledger(max, real, persist = () => {}) {
  const entries = [];
  let exposure = 0,
    blocked;
  function reserve(row, kind, amount) {
    if (!Number.isSafeInteger(amount) || amount <= 0) throw Error("invalid_reservation");
    if (blocked || exposure + amount > max) {
      blocked ??= "tope";
      throw Error(blocked);
    }
    const receipt = { id: row.id, profile: row.profile, kind, reserved: amount, actual: null };
    exposure += amount;
    entries.push(receipt);
    persist();
    return (actual) => {
      if (receipt.actual !== null || !Number.isSafeInteger(actual) || actual < 0 || actual > amount) {
        blocked = "recibo_incierto";
        throw Error(blocked);
      }
      receipt.actual = actual;
      exposure -= amount - actual;
      persist();
    };
  }
  return {
    reserve,
    entries,
    max,
    real,
    get exposure() {
      return exposure;
    },
    get stopped() {
      return blocked;
    },
    stop(reason) {
      blocked ??= reason;
    },
    summary(profile) {
      const rows = entries.filter((x) => !profile || x.profile === profile);
      const sum = (kind) => rows.filter((x) => !kind || x.kind === kind).reduce((v, x) => v + (x.actual ?? 0), 0);
      const total = sum();
      return {
        actualMicroUSD: real ? total : 0,
        simulatedMicroUSD: real ? 0 : total,
        uncertainMicroUSD: rows.filter((x) => x.actual === null).reduce((v, x) => v + x.reserved, 0),
        byKind: Object.fromEntries(["sesion", "autoridad", "A", "B"].map((key) => [key, sum(key)])),
      };
    },
  };
}
