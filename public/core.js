export const day = (d) => new Date(d + "T00:00:00Z"),
  iso = (d) => d.toISOString().slice(0, 10),
  add = (d, n) => iso(new Date(+day(d) + 86400000 * n)),
  diff = (a, b) => (day(a) - day(b)) / 86400000,
  weekday = (d) => day(d).getUTCDay() || 7,
  monday = (d) => add(d, 1 - weekday(d));
// Keep account IDs stable for events and plans. Legacy books use creation order.
export function accountOrder(s) {
  return s.accountOrder ?? s.accounts.map((_, id) => id);
}
export function empty() {
  return { accounts: [], events: [], plans: [], goals: [], limit: 0 };
}
function check(ok, msg = "Проверьте поля формы") {
  if (!ok) throw Error(msg);
}
export function restriction(a, d, out = false) {
  if (a.type !== "locked" || d >= a.end) return "";
  if (out) return "Снятие доступно с " + a.end;
  if (a.rule === "none") return "Вклад без пополнения";
  if (a.rule === "once" && a.last === d.slice(0, 7))
    return "В этом месяце уже было пополнение";
  if (a.rule === "days" && diff(d, a.start) >= a.days)
    return "Период пополнения завершён";
  return "";
}
function record(s, d, id, value, kind, label, to) {
  const a = s.accounts[id];
  check(Number.isSafeInteger(a.balance + value));
  a.balance += value;
  s.events.push({ d, id, value, kind, label, to });
}
export function payoutBasis(a) {
  return a.type === "locked" && a.period === "month"
    ? (a.basis ?? "cycle")
    : "actual";
}
function dailyInterest(balance, rate, d) {
  const year = +d.slice(0, 4);
  return (
    (Math.max(0, balance) * rate) /
    100 /
    diff(year + 1 + "-01-01", year + "-01-01")
  );
}
export function cycleStart(a, payment) {
  if (a.lastPayment) return a.lastPayment;
  // Before the first recorded payout, reconstruct the regular period containing entry.
  let d = a.nextDate ? a.start : add(payment, -1);
  while (!regularDay(a, d)) d = add(d, -1);
  return d;
}
// A pre-existing deposit was entered partway through its first recorded cycle.
function initialInterest(a, payment) {
  const start = cycleStart(a, payment);
  let interest = 0;
  for (let d = start; d < a.start; d = add(d, 1))
    interest += dailyInterest(
      a.openingBalance ?? a.balance,
      a.openingRate ?? a.rate,
      d,
    );
  return interest;
}
export function scheduled(a, date) {
  return a.nextDate ? date === a.nextDate : regularDay(a, date);
}
function regularDay(a, date) {
  const n = +date.slice(-2),
    target = a.payDay ?? 1;
  return n === target || (n < target && add(date, 1).endsWith("-01"));
}
function monthlySettings(a, x) {
  const payDay = x.payDay === undefined ? 1 : x.payDay;
  check(
    Number.isInteger(payDay) && payDay >= 1 && payDay <= 31,
    "Укажите день выплаты от 1 до 31",
  );
  if (a.type === "locked") {
    const basis = x.basis === undefined ? payoutBasis(a) : x.basis;
    check(["cycle", "full", "actual"].includes(basis));
    a.basis = basis;
  }
  a.payDay = payDay;
}
function funding(a, x) {
  check(["once", "days", "free", "none"].includes(x.rule));
  if (x.rule === "days") check(Number.isInteger(x.days) && x.days > 0);
  a.rule = x.rule;
  a.days = x.rule === "days" ? x.days : undefined;
}
export function nextPayment(a, t) {
  if (a.type === "plain" || t >= a.end) return null;
  const b = { accounts: [{ ...a }], events: [] };
  for (let d = t; ; d = add(d, 1)) {
    accrue(b, d);
    const date = add(d, 1);
    if (a.period === "daily" || scheduled(a, date) || date === a.end)
      return { date, value: b.events[0]?.value ?? 0 };
  }
}
// Keep the daily accrual for off-cycle maturity and actual-day accounts.
export function accrue(s, d) {
  const next = add(d, 1);
  for (const [id, a] of s.accounts.entries()) {
    if (a.type === "plain" || d < a.start || d >= a.end) continue;
    if (d === a.start && a.type === "locked" && a.period === "month") {
      a.openingBalance ??= a.balance;
      a.openingRate ??= a.rate;
    }
    a.pending += dailyInterest(a.balance, a.rate, d);
    const due = a.period === "month" && scheduled(a, next);
    if (a.period === "daily" || due || next === a.end) {
      const interest =
        due && payoutBasis(a) === "full"
          ? (Math.max(0, a.balance) * a.rate) / 1200
          : a.pending +
            (due && payoutBasis(a) === "cycle" ? initialInterest(a, next) : 0);
      const sum = Math.round(interest + 1e-8);
      if (a.period === "month") {
        a.lastPayment = next;
        delete a.nextDate;
      }
      a.pending = 0;
      if (sum) record(s, next, id, sum, "interest", "Проценты");
    }
  }
}
export function settle(s, today) {
  for (let d = s.cursor; d && d < today; d = add(d, 1)) accrue(s, d);
  s.cursor = today;
}
export function occurs(p, d) {
  if (
    d < p.date ||
    d < p.effective ||
    d > p.until ||
    (p.stop && d >= p.stop) ||
    p.done.includes(d)
  )
    return false;
  if (p.repeat === "week")
    return (
      p.days.includes(weekday(d)) &&
      diff(monday(d), monday(p.date)) % (7 * p.interval) === 0
    );
  if (p.repeat === "month") return p.days.includes(+d.slice(-2));
  return d === p.date;
}
export function nextOccurrence(p, from) {
  let d = [from, p.date, p.effective ?? ""].sort().at(-1);
  if (p.repeat === "no") return occurs(p, d) ? d : null;
  // Each validated schedule has at least one valid day per two months.
  while (!(p.stop && d >= p.stop) && !(p.until && d > p.until)) {
    if (occurs(p, d)) return d;
    d = add(d, 1);
  }
  return null;
}
export function monthRows(plans, first) {
  const rows = [];
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = add(d, 1)) {
    plans.forEach((p, i) => {
      if (occurs(p, d)) rows.push({ p, i, d });
    });
  }
  return rows;
}
export function apply(s, x, t) {
  const {
    kind,
    id,
    to,
    date,
    amount,
    rate,
    type,
    period,
    rule,
    days,
    repeat,
    interval,
    end,
    index,
  } = x;
  const name = (v) => {
    check(
      typeof v === "string" && v.trim() && v.length <= 60,
      "Укажите название",
    );
    return v.trim();
  };
  const money = (m, min = 1) =>
    check(Number.isSafeInteger(m) && m >= min && m <= 1e14, "Проверьте сумму");
  const valid = (d) =>
    check(
      typeof d === "string" &&
        /^\d{4}-\d\d-\d\d$/.test(d) &&
        iso(day(d)) === d &&
        d <= add(t, 36525),
      "Проверьте дату",
    );
  const percent = () =>
    check(
      Number.isFinite(rate) && rate >= 0 && rate <= 1000,
      "Проверьте ставку",
    );
  const a = s.accounts[id];
  if (kind === "limit") {
    money(amount, 0);
    s.limit = amount;
    return;
  }
  if (kind === "goal") {
    valid(date);
    check(date > t, "Выберите будущую дату");
    money(amount, 0);
    s.goals.push({ date, amount, label: name(x.label) });
    return;
  }
  if (kind === "remove") {
    check(Number.isInteger(index) && s.goals[index]);
    s.goals.splice(index, 1);
    return;
  }
  if (kind === "account") {
    const label = name(x.label);
    check(!s.accounts.some((b) => b.label === label), "Такой счёт уже есть");
    money(amount, 0);
    check(["plain", "flex", "locked"].includes(type));
    const b = { label, type, balance: 0, start: t, pending: 0 };
    if (type !== "plain") {
      percent();
      check(["daily", "month"].includes(period));
      Object.assign(b, { rate, period });
      if (period === "month") monthlySettings(b, x);
      if (type === "locked") {
        valid(end);
        check(end > t);
        if (period === "month") b.openingBalance = amount;
        b.end = end;
        funding(b, x);
      }
    }
    s.accountOrder?.push(s.accounts.length);
    s.accounts.push(b);
    record(s, t, s.accounts.length - 1, amount, "open", "Открытие счёта");
    return;
  }
  if (["confirm", "skip", "stop"].includes(kind)) {
    const p = s.plans[index];
    check(Number.isInteger(index) && p);
    if (kind === "stop") {
      p.stop = t;
      return;
    }
    valid(date);
    check(occurs(p, date));
    if (kind === "confirm") {
      check(date <= t);
      apply(
        s,
        {
          ...p,
          kind: p.kind === "income" ? "income" : "expense",
          date: t,
          repeat: "no",
          label: p.kind === "loan" ? "Кредит · " + p.label : p.label,
        },
        t,
      );
    }
    p.done.push(date);
    return;
  }
  check(Number.isInteger(id) && a, "Сначала добавьте счёт");
  if (kind === "editAccount") {
    const label = name(x.label);
    check(
      !s.accounts.some((b, i) => i !== id && b.label === label),
      "Такой счёт уже есть",
    );
    check(
      Number.isInteger(x.position) &&
        x.position >= 1 &&
        x.position <= s.accounts.length,
      "Выберите место в списке",
    );
    const order = accountOrder(s).filter((i) => i !== id);
    order.splice(x.position - 1, 0, id);
    a.label = label;
    s.accountOrder = order;
    return;
  }
  if (kind === "reschedule") {
    check(a.period === "month" && !(t >= a.end));
    check(["once", "monthly", "reset"].includes(x.scope));
    if (x.scope === "reset") {
      delete a.nextDate;
      return;
    }
    valid(date);
    check(date > t, "Выберите дату после сегодняшнего дня");
    check(!a.end || date <= a.end, "Дата выплаты позже закрытия вклада");
    if (x.scope === "monthly") a.payDay = +date.slice(-2);
    a.nextDate = date;
    return;
  }
  if (kind === "schedule") {
    check(a.period === "month" && !(t >= a.end));
    const updated = { ...a };
    monthlySettings(updated, x);
    if (a.type === "locked" && x.rule !== undefined) funding(updated, x);
    if (updated.payDay !== (a.payDay ?? 1)) delete a.nextDate;
    Object.assign(a, updated);
    return;
  }
  if (kind === "rate") {
    percent();
    check(a.type !== "plain");
    a.rate = rate;
    return;
  }
  if (kind === "adjust") {
    money(amount, 0);
    check(amount !== a.balance, "Баланс не изменился");
    record(s, t, id, amount - a.balance, kind, "Корректировка");
    return;
  }
  money(amount);
  if (kind === "transfer") {
    check(
      Number.isInteger(to) && s.accounts[to] && to !== id,
      "Выберите другой счёт",
    );
    const b = s.accounts[to],
      error = restriction(a, t, true) || restriction(b, t);
    check(!error, error);
    check(a.balance >= amount, "Недостаточно денег");
    b.last = t.slice(0, 7);
    b.balance += amount;
    record(s, t, id, -amount, kind, "Перевод", to);
    return;
  }
  check(["expense", "income", "loan"].includes(kind));
  valid(date);
  const editing = x.editIndex !== undefined;
  const previous = editing ? s.plans[x.editIndex] : null;
  if (editing) {
    check(
      Number.isInteger(x.editIndex) &&
        previous &&
        !previous.stop &&
        previous.kind === kind &&
        ["week", "month"].includes(previous.repeat) &&
        ["week", "month"].includes(repeat),
      "Серия недоступна",
    );
  }
  check(
    date >= t || date === previous?.date,
    "Новая дата начала должна быть сегодня или позже",
  );
  const label = name(x.label);
  if (date > t || kind === "loan" || (repeat && repeat !== "no")) {
    check(["week", "month", "no"].includes(repeat));
    if (repeat !== "no") {
      check(
        ["expense", "income"].includes(kind) &&
          Array.isArray(days) &&
          days.length &&
          days.every(
            (n) =>
              Number.isInteger(n) &&
              n >= 1 &&
              n <= (repeat === "week" ? 7 : 31),
          ),
        "Выберите дни повторения",
      );
      if (repeat === "week") check([1, 2].includes(interval));
    }
    const plan = {
      kind,
      id,
      date,
      amount,
      label,
      repeat,
      days,
      interval,
      done: previous ? previous.done.filter((d) => d >= t) : [],
    };
    if (repeat !== "no") {
      if (x.until) {
        valid(x.until);
        check(
          x.until >= date && x.until >= t,
          "Проверьте дату окончания серии",
        );
        plan.until = x.until;
      }
      if (previous) plan.effective = t;
      check(
        nextOccurrence({ ...plan, done: [] }, t),
        "В выбранном периоде нет повторений",
      );
    }
    // Preserve earlier unconfirmed dates with their original amounts and accounts.
    if (previous) {
      previous.stop = t;
    }
    s.plans.push(plan);
    return;
  }
  const out = kind === "expense",
    error = restriction(a, t, out);
  check(!error, error);
  check(!out || amount <= a.balance, "Недостаточно денег");
  if (!out) a.last = t.slice(0, 7);
  record(s, t, id, out ? -amount : amount, kind, label);
}
export const total = (s) => s.accounts.reduce((v, a) => v + a.balance, 0);
export function forecast(s, t, end) {
  const b = { accounts: structuredClone(s.accounts), events: [] },
    values = {};
  let value = 0;
  for (const e of s.events) {
    if (e.kind !== "transfer") value += e.value;
    values[e.d] = value;
  }
  values[t] = total(s);
  for (let d = t; d <= end; d = add(d, 1)) {
    for (const p of s.plans)
      if (occurs(p, d))
        b.accounts[p.id].balance += (p.kind === "income" ? 1 : -1) * p.amount;
    if (d !== t) values[d] = total(b);
    accrue(b, d);
  }
  return values;
}
