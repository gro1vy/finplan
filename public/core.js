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
  if (!s.tracksPlans) {
    classifyLegacy(s);
    s.tracksPlans = true;
  }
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
// Keep confirmed entries visible only in the calendar, never in the forecast.
export function calendarRows(s, first) {
  const rows = monthRows(s.plans, first);
  for (const event of s.events) {
    if (
      event.planIndex == null ||
      event.planDate.slice(0, 7) !== first.slice(0, 7)
    )
      continue;
    const i = event.planIndex;
    rows.push({ p: s.plans[i], i, d: event.planDate, event });
  }
  return rows.sort((a, b) => a.d.localeCompare(b.d) || a.i - b.i);
}

export function canUndo(e) {
  return ["income", "expense", "transfer", "adjust"].includes(e?.kind);
}
export function undoBalances(s, e) {
  const balances = [{ id: e.id, balance: s.accounts[e.id].balance - e.value }];
  if (e.kind === "transfer")
    balances.push({ id: e.to, balance: s.accounts[e.to].balance + e.value });
  return balances;
}
function undoEvent(s, pos) {
  const e = s.events[pos];
  check(Number.isInteger(pos) && canUndo(e), "Операцию нельзя отменить");
  const balances = undoBalances(s, e);
  // Check both sides of a transfer before changing either account.
  for (const { balance } of balances) {
    check(balance >= 0, "Для отмены на счёте недостаточно денег");
    check(Number.isSafeInteger(balance));
  }
  for (const { id, balance } of balances) s.accounts[id].balance = balance;
  s.events.splice(pos, 1);
  const target =
    e.kind === "transfer" ? e.to : e.kind === "income" ? e.id : null;
  if (target != null) {
    const last = s.events.findLast(
      (r) =>
        (r.kind === "income" && r.id === target) ||
        (r.kind === "transfer" && r.to === target),
    );
    if (last) s.accounts[target].last = last.d.slice(0, 7);
    else delete s.accounts[target].last;
  }
}
function undoConfirmation(s, p, index, date) {
  const pos = s.events.findIndex(
    (e) => e.planIndex === index && e.planDate === date,
  );
  check(pos >= 0 && p.done.includes(date), "Подтверждение уже отменено");
  undoEvent(s, pos);
  p.done = p.done.filter((d) => d !== date);
  // An edited or stopped series may no longer cover the original occurrence.
  if (!occurs(p, date)) {
    s.plans.push({
      kind: p.kind,
      id: p.id,
      label: p.label,
      amount: p.amount,
      date,
      repeat: "no",
      done: [],
    });
  }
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
    s.limits ??= [{ from: "0001-01-01", amount: s.limit }];
    const from = monday(t);
    if (s.limits.at(-1).from === from) s.limits.pop();
    s.limits.push({ from, amount });
    s.limit = amount;
    return;
  }
  if (kind === "undoEvent") {
    const e = s.events[index];
    check(Number.isInteger(index) && canUndo(e), "Операцию нельзя отменить");
    if (e.planIndex != null)
      return undoConfirmation(s, s.plans[e.planIndex], e.planIndex, e.planDate);
    return undoEvent(s, index);
  }
  if (kind === "classify") {
    const e = s.events[index];
    check(
      Number.isInteger(index) &&
        e &&
        ["expense", "income"].includes(e.kind) &&
        e.planIndex == null,
    );
    e.planned = typeof x.planned === "boolean" ? x.planned : !e.planned;
    delete e.inferred;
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
  if (["confirm", "undoConfirm", "skip", "stop"].includes(kind)) {
    const p = s.plans[index];
    check(Number.isInteger(index) && p);
    if (kind === "stop") {
      p.stop = t;
      return;
    }
    valid(date);
    if (kind === "undoConfirm") return undoConfirmation(s, p, index, date);
    check(occurs(p, date));
    if (kind === "confirm") {
      check(date <= t);
      apply(
        s,
        {
          ...p,
          amount: amount === undefined ? p.amount : amount,
          kind: p.kind === "income" ? "income" : "expense",
          date: t,
          repeat: "no",
          label: p.kind === "loan" ? "Кредит · " + p.label : p.label,
        },
        t,
      );
      Object.assign(s.events.at(-1), {
        planned: true,
        planIndex: index,
        planDate: date,
      });
    } else (p.skipped ??= []).push(date);
    p.done.push(date);
    return;
  }
  check(Number.isInteger(id) && a, "Сначала добавьте счёт");
  if (kind === "editPlan") {
    const p = s.plans[index];
    check(Number.isInteger(index) && p, "План не найден");
    valid(x.originalDate);
    check(
      occurs(p, x.originalDate),
      "Эта операция уже проведена, пропущена или изменена",
    );
    valid(date);
    check(
      date >= t || date === x.originalDate,
      "Выберите сегодняшнюю или будущую дату",
    );
    money(amount);
    const changes = { id, date, amount, label: name(x.label) };
    if (p.repeat === "no") Object.assign(p, changes);
    else {
      // Detach just this occurrence, leaving the rest of the schedule intact.
      p.done.push(x.originalDate);
      (p.skipped ??= []).push(x.originalDate);
      s.plans.push({ ...changes, kind: p.kind, repeat: "no", done: [] });
    }
    return;
  }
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
export function forecast(s, t, end, details) {
  function item(d, label, value, planned) {
    if (details && value) (details[d] ??= []).push({ label, value, planned });
  }
  const b = { accounts: structuredClone(s.accounts), events: [] },
    values = {};
  let value = 0;
  for (const e of s.events) {
    if (e.kind !== "transfer") {
      value += e.value;
      item(e.d, e.label + " · " + s.accounts[e.id].label, e.value, false);
    }
    values[e.d] = value;
  }
  values[t] = total(s);
  for (let d = t; d <= end; d = add(d, 1)) {
    for (const p of s.plans)
      if (occurs(p, d)) {
        const delta = (p.kind === "income" ? 1 : -1) * p.amount;
        b.accounts[p.id].balance += delta;
        item(d, p.label + " · " + s.accounts[p.id].label, delta, true);
      }
    if (d !== t) values[d] = total(b);
    accrue(b, d);
  }
  if (details)
    for (const e of b.events)
      item(e.d, e.label + " · " + b.accounts[e.id].label, e.value, true);
  return values;
}

// Old releases stored both skipped and confirmed dates in "done".
// Only infer unambiguous matches, and let the owner correct the classification.
export function classifyLegacy(s) {
  const key = (d, id, label, value) => JSON.stringify([d, id, label, value]);
  const slots = new Map(),
    candidates = new Map();
  for (const [index, p] of s.plans.entries()) {
    for (const d of p.done) {
      if (d < p.effective || d >= p.stop || p.skipped?.includes(d)) continue;
      const k = key(
        d,
        p.id,
        p.kind === "loan" ? "Кредит · " + p.label : p.label,
        p.kind === "income" ? p.amount : -p.amount,
      );
      slots.set(k, slots.has(k) ? null : index);
    }
  }
  for (const e of s.events) {
    if (!["expense", "income"].includes(e.kind)) continue;
    if (e.planIndex != null) {
      const p = s.plans[e.planIndex];
      if (p) slots.delete(key(e.planDate, e.id, e.label, e.value));
    } else if (e.planned === undefined) {
      const k = key(e.d, e.id, e.label, e.value);
      candidates.set(k, candidates.has(k) ? null : e);
    }
  }
  for (const [k, e] of candidates) {
    if (e && slots.get(k) != null) {
      e.planned = true;
      e.inferred = true;
    }
  }
}
export function weekLimit(s, d) {
  return s.limits?.findLast((item) => item.from <= d)?.amount ?? s.limit;
}
export function freeExpenses(s, first) {
  const values = Array(7).fill(0);
  const last = add(first, 6);
  for (const e of s.events)
    if (e.kind === "expense" && !e.planned && e.d >= first && e.d <= last)
      values[diff(e.d, first)] -= e.value;
  return values;
}
// Today's point is the actual balance. Allocate the unspent budget only
// to future dates and round cumulative shares so no kopecks go missing.
export function forecastWithLimits(s, t, end, base = forecast(s, t, end)) {
  const values = { [t]: base[t] };
  const spent = freeExpenses(s, monday(t)).reduce((sum, n) => sum + n, 0);
  let allocated = 0;
  for (let first = add(t, 1); first <= end; ) {
    const length = 8 - weekday(first);
    const budget = Math.max(
      0,
      weekLimit(s, first) - (length === 7 ? 0 : spent),
    );
    for (let i = 1; i <= length; i++) {
      const d = add(first, i - 1);
      if (d > end) break;
      values[d] = base[d] - allocated - Math.round((budget * i) / length);
    }
    allocated += budget;
    first = add(first, length);
  }
  return values;
}
export function cashCalendar(s, first) {
  const days = {};
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = add(d, 1)) {
    const n = weekday(d),
      limit = weekLimit(s, d);
    // Split cross-month weeks to the kopeck without counting a week twice.
    const share =
      Math.round((limit * n) / 7) - Math.round((limit * (n - 1)) / 7);
    days[d] = {
      d,
      limit: share,
      income: 0,
      expense: 0,
      planIn: 0,
      planOut: 0,
      items: [],
    };
  }
  function plan(d, label, value) {
    const row = days[d];
    if (!row) return;
    if (value > 0) row.planIn += value;
    else row.planOut -= value;
    row.items.push({ label, value, planned: true });
  }
  for (const { p, d } of monthRows(s.plans, first))
    plan(d, p.label, p.kind === "income" ? p.amount : -p.amount);
  for (const e of s.events) {
    if (e.planned) {
      const original = s.plans[e.planIndex];
      plan(
        e.planDate ?? e.d,
        e.label,
        original ? Math.sign(e.value) * original.amount : e.value,
      );
    }
    const row = days[e.d];
    if (!row || !["income", "interest", "expense"].includes(e.kind)) continue;
    if (e.kind === "expense") row.expense -= e.value;
    else row.income += e.value;
    row.items.push({ label: e.label, value: e.value });
  }
  const weeks = [],
    sum = { income: 0, expense: 0, planIn: 0, planOut: 0, limit: 0 };
  for (const row of Object.values(days)) {
    if (!weeks.length || weekday(row.d) === 1)
      weeks.push({
        ...Object.fromEntries(Object.keys(sum).map((k) => [k, 0])),
        days: [],
      });
    const week = weeks.at(-1);
    week.days.push(row);
    for (const k in sum) {
      week[k] += row[k];
      sum[k] += row[k];
    }
  }
  return { weeks, sum, days };
}
export function halfYear(t) {
  const m = day(t);
  m.setUTCMonth(m.getUTCMonth() + 7, 0);
  return add(
    iso(m),
    Math.min(day(t).getUTCDate(), m.getUTCDate()) - m.getUTCDate(),
  );
}
