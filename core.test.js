import test from "node:test";
import assert from "node:assert/strict";
import {
  empty,
  accountOrder,
  cashCalendar,
  freeExpenses,
  weekLimit,
  halfYear,
  classifyLegacy,
  monday,
  monthRows,
  calendarRows,
  nextOccurrence,
  nextPayment,
  settle,
  apply,
  total,
  forecast,
  forecastWithLimits,
  occurs,
  add,
} from "./public/core.js";
const t = "2026-01-30";
function setup(extra = {}) {
  const s = empty();
  settle(s, t);
  apply(
    s,
    {
      kind: "account",
      type: "flex",
      rate: 36.5,
      period: "daily",
      label: "Вклад",
      amount: 100000,
      ...extra,
    },
    t,
  );
  apply(
    s,
    { kind: "account", type: "plain", label: "Карта", amount: 10000 },
    t,
  );
  return s;
}
test("Дневная капитализация и повторный запрос", () => {
  const s = setup();
  settle(s, add(t, 10));
  assert.equal(s.accounts[0].balance, 101005);
  settle(s, add(t, 10));
  assert.equal(s.events.length, 12);
});
test("Изменение ставки сохраняет накопленное за предыдущие дни", () => {
  const s = setup({ period: "month" });
  settle(s, "2026-01-31");
  apply(s, { kind: "rate", id: 0, rate: 73 }, "2026-01-31");
  assert.equal(total(s), 110000);
  settle(s, "2026-02-01");
  assert.equal(total(s), 110300);
});
test("Пополнение раз в месяц, блокировка снятия и выплата при закрытии", () => {
  const s = setup({
    type: "locked",
    end: "2026-02-02",
    basis: "actual",
    rule: "once",
    period: "month",
  });
  const x = { kind: "transfer", id: 1, to: 0, amount: 1000 };
  apply(s, x, t);
  assert.throws(() => apply(s, x, t));
  assert.equal(total(s), 110000);
  const reverse = { ...x, id: 0, to: 1 };
  assert.throws(() => apply(s, reverse, t));
  settle(s, "2026-02-01");
  apply(s, x, "2026-02-01");
  settle(s, "2026-02-02");
  apply(s, reverse, "2026-02-02");
  assert.equal(total(s), 110304);
  settle(s, "2026-02-10");
  assert.equal(total(s), 110304);
});
test("Первые N дней с открытия", () => {
  const s = setup({ type: "locked", end: "2026-02-10", rule: "days", days: 2 });
  const income = (date) =>
    apply(s, { date, kind: "income", label: "Тест", id: 0, amount: 100 }, date);
  income(add(t, 1));
  assert.throws(() => income(add(t, 2)));
});
test("Два дня каждые две недели, прогноз не меняет остатки", () => {
  const s = setup({ rate: 0 });
  apply(
    s,
    {
      kind: "expense",
      date: t,
      label: "Спорт",
      amount: 500,
      id: 1,
      repeat: "week",
      days: [5, 6],
      interval: 2,
    },
    t,
  );
  const p = s.plans[0];
  assert.ok(occurs(p, t) && occurs(p, add(t, 1)) && !occurs(p, add(t, 7)));
  assert.equal(forecast(s, t, add(t, 14))[add(t, 14)], 108500);
  assert.equal(total(s), 110000);
  const x = { kind: "confirm", index: 0, date: t };
  apply(s, x, t);
  assert.throws(() => apply(s, x, t));
  assert.equal(total(s), 109500);
});
test("Отдельный кредит, доход, корректировка и конец месяца", () => {
  const s = setup({ rate: 0 });
  for (const [kind, amount] of [
    ["loan", 500],
    ["income", 1200],
    ["expense", 300],
  ])
    apply(
      s,
      {
        kind,
        amount,
        id: 1,
        date: add(t, 1),
        label: kind,
        repeat: kind === "expense" ? "month" : "no",
        days: [31],
        interval: 1,
      },
      t,
    );
  apply(s, { kind: "adjust", amount: 5000, id: 1 }, t);
  assert.equal(s.events.at(-1).value, -5000);
  assert.equal(forecast(s, t, "2026-02-28")["2026-02-28"], 105400);
});
test("Существующий вклад: полная первая выплата и новый день", () => {
  const s = setup({
    type: "locked",
    period: "month",
    end: "2026-06-30",
    rate: 12,
    rule: "once",
  });
  const a = s.accounts[0];
  delete a.payDay;
  delete a.basis;
  assert.deepEqual(nextPayment(a, t), { date: "2026-02-01", value: 1019 });
  apply(
    s,
    { kind: "schedule", id: 0, payDay: 31, rule: "none", basis: "full" },
    t,
  );
  assert.throws(() =>
    apply(s, { kind: "transfer", id: 1, to: 0, amount: 1 }, t),
  );
  assert.throws(() =>
    apply(s, { kind: "income", id: 0, date: t, amount: 1, label: "Тест" }, t),
  );
  const f = forecast(s, t, "2026-03-31");
  assert.equal(f["2026-01-31"], 111000);
  assert.equal(f["2026-02-27"], 111000);
  assert.equal(f["2026-02-28"], 112010);
  settle(s, "2026-03-31");
  assert.equal(total(s), f["2026-03-31"]);
  assert.equal(s.events.filter((e) => e.kind === "interest").length, 3);
});
test("День выплаты накопительного счёта, проверка границ", () => {
  const s = setup({ period: "month", payDay: 5 });
  for (const payDay of [0, 32, 1.5])
    assert.throws(() => apply(s, { kind: "schedule", id: 0, payDay }, t));
  settle(s, "2026-02-04");
  assert.equal(total(s), 110000);
  settle(s, "2026-02-05");
  assert.equal(total(s), 110600);
});
test("Закрытие между выплатами и смена ставки", () => {
  const s = setup({
    type: "locked",
    basis: "full",
    period: "month",
    rate: 12,
    payDay: 31,
    end: "2026-03-01",
    rule: "none",
  });
  settle(s, "2026-02-05");
  apply(s, { kind: "rate", id: 0, rate: 24 }, "2026-02-05");
  settle(s, "2026-03-02");
  assert.deepEqual(
    s.events.slice(2).map((e) => e.value),
    [1000, 2020, 68],
  );
});
test("Полный период до добавления вклада, капитализация и февраль", () => {
  const s = setup({
    type: "locked",
    period: "month",
    payDay: 1,
    end: "2026-04-15",
    rate: 12,
    rule: "none",
    amount: 36500000,
  });
  const f = forecast(s, t, "2026-03-01");
  assert.equal(nextPayment(s.accounts[0], t).value, 372000);
  settle(s, "2026-02-01");
  assert.equal(total(s), f["2026-02-01"]);
  const feb = Math.round((36872000 * 0.12 * 28) / 365);
  assert.equal(nextPayment(s.accounts[0], "2026-02-01").value, feb);
  settle(s, "2026-03-01");
  assert.equal(total(s), f["2026-03-01"]);
  assert.equal(s.accounts[0].balance, 36872000 + feb);
});
test("Перенос одной выплаты и возврат к графику без повторного начисления", () => {
  const s = setup({
    type: "locked",
    period: "month",
    end: "2026-04-15",
    rate: 36.5,
    rule: "none",
  });
  const a = s.accounts[0];
  const change = {
    kind: "reschedule",
    scope: "once",
    id: 0,
    date: "2026-02-04",
  };
  for (const date of [t, "2026-04-16"])
    assert.throws(() => apply(s, { ...change, date }, t));
  apply(s, change, t);
  assert.deepEqual(nextPayment(a, t), { date: change.date, value: 3400 });
  const f = forecast(s, t, "2026-03-01");
  settle(s, "2026-02-03");
  assert.equal(total(s), 110000);
  settle(s, change.date);
  assert.equal(total(s), f[change.date]);
  assert.deepEqual(nextPayment(a, change.date), {
    date: "2026-03-01",
    value: 2585,
  });
  settle(s, "2026-03-01");
  assert.equal(total(s), f["2026-03-01"]);
});
test("Изменить число на 31-е, отменить разовый перенос и сохранить историю", () => {
  const s = setup({ period: "month" });
  const change = {
    kind: "reschedule",
    scope: "monthly",
    id: 0,
    date: "2026-01-31",
  };
  apply(s, change, t);
  settle(s, change.date);
  const history = structuredClone(s.events);
  apply(s, { ...change, scope: "once", date: "2026-02-10" }, change.date);
  assert.equal(nextPayment(s.accounts[0], change.date).date, "2026-02-10");
  apply(s, { ...change, scope: "reset" }, change.date);
  assert.equal(nextPayment(s.accounts[0], change.date).date, "2026-02-28");
  assert.deepEqual(s.events, history);
});
test("Переименование и перемещение сохраняют историю, планы и привязки", () => {
  const s = setup();
  apply(s, { kind: "transfer", id: 1, to: 0, amount: 500 }, t);
  apply(
    s,
    {
      kind: "income",
      id: 1,
      label: "Зарплата",
      amount: 600,
      date: add(t, 1),
      repeat: "no",
    },
    t,
  );
  const snapshot = structuredClone([s.events, s.plans, total(s)]);
  const edit = { kind: "editAccount", id: 1, label: " Основной ", position: 1 };
  assert.deepEqual(accountOrder(s), [0, 1]);
  apply(s, edit, t);
  assert.equal(s.accounts[1].label, "Основной");
  assert.deepEqual(accountOrder(s), [1, 0]);
  assert.deepEqual([s.events, s.plans, total(s)], snapshot);
  for (const x of [
    { label: "Вклад" },
    { label: " " },
    { position: 0 },
    { position: 3 },
  ])
    assert.throws(() => apply(s, { ...edit, ...x }, t));
  apply(s, { kind: "account", type: "plain", amount: 0, label: "Запас" }, t);
  assert.deepEqual(accountOrder(s), [1, 0, 2]);
  apply(s, { ...edit, position: 3 }, t);
  assert.deepEqual(accountOrder(s), [0, 2, 1]);
});
test("Доход дважды в месяц без недельного интервала, подтверждение и пропуск", () => {
  const s = setup({ rate: 0 }),
    date = "2026-02-05";
  apply(
    s,
    {
      kind: "income",
      id: 1,
      label: "Зарплата",
      amount: 500,
      date,
      repeat: "month",
      days: [5, 20],
    },
    t,
  );
  assert.equal(forecast(s, t, "2026-02-20")["2026-02-20"], 111000);
  assert.equal(total(s), 110000);
  apply(s, { kind: "confirm", index: 0, date }, date);
  assert.equal(s.accounts[1].balance, 10500);
  assert.equal(s.events.at(-1).kind, "income");
  assert.throws(() => apply(s, { kind: "confirm", index: 0, date }, date));
  apply(s, { kind: "skip", index: 0, date: "2026-02-20" }, date);
  assert.equal(forecast(s, date, "2026-02-20")["2026-02-20"], 110500);
});
test("Доход через неделю и остановка серии", () => {
  const s = setup({ rate: 0 });
  apply(
    s,
    {
      kind: "income",
      id: 1,
      label: "Подработка",
      amount: 700,
      date: t,
      repeat: "week",
      days: [5],
      interval: 2,
    },
    t,
  );
  assert.equal(forecast(s, t, add(t, 14))[add(t, 14)], 111400);
  apply(s, { kind: "stop", index: 0 }, t);
  assert.equal(forecast(s, t, add(t, 14))[add(t, 14)], 110000);
});
test("Календарь без лимита повторений, дата окончания включительно", () => {
  const s = setup({ rate: 0 });
  const x = {
    kind: "income",
    id: 1,
    label: "Смена",
    amount: 100,
    date: "2026-02-01",
    repeat: "week",
    interval: 1,
    days: [1, 2, 3, 4, 5, 6, 7],
    until: "2026-05-10",
  };
  apply(s, x, t);
  assert.equal(monthRows(s.plans, "2026-03-01").length, 31);
  assert.equal(monthRows(s.plans, "2026-05-01").length, 10);
  assert.equal(nextOccurrence(s.plans[0], "2026-05-11"), null);
  assert.equal(forecast(s, t, "2026-06-01")["2026-06-01"], 119900);
  assert.throws(() => apply(s, { ...x, until: t }, t));
});
test("Изменения серии сохраняют пропуски, подтверждения и старые задолженности", () => {
  const s = setup({ rate: 0 });
  const x = {
    kind: "expense",
    id: 1,
    label: "Спорт",
    amount: 100,
    date: t,
    repeat: "month",
    days: [1, 2, 3, 4, 30],
  };
  apply(s, x, t);
  const now = "2026-02-01";
  apply(s, { kind: "confirm", index: 0, date: now }, now);
  apply(s, { kind: "skip", index: 0, date: "2026-02-02" }, now);
  const edit = { ...x, editIndex: 0, id: 0, amount: 250, until: "2026-02-03" };
  assert.throws(() => apply(s, { ...edit, until: t }, now));
  assert.equal(s.plans[0].stop, undefined);
  apply(s, edit, now);
  assert.equal(s.events.at(-1).value, -100);
  assert.equal(monthRows(s.plans, "2026-01-01")[0].p.id, 1);
  assert.deepEqual(
    monthRows(s.plans, now).map((r) => [r.d, r.p.amount]),
    [["2026-02-03", 250]],
  );
  assert.equal(forecast(s, now, "2026-03-01")["2026-03-01"], 109650);
  assert.throws(() => apply(s, edit, now));
});
test("Проведение плана и кредита не расходует недельный лимит, факт включает обе траты", () => {
  const s = setup({ rate: 0 });
  apply(s, { kind: "limit", amount: 210000 }, t);
  apply(s, { kind: "expense", id: 1, label: "Хлеб", amount: 500, date: t }, t);
  apply(
    s,
    {
      kind: "expense",
      id: 1,
      label: "Спорт",
      amount: 1000,
      date: t,
      repeat: "week",
      interval: 1,
      days: [5],
    },
    t,
  );
  apply(
    s,
    { kind: "loan", id: 1, label: "Авто", amount: 2000, date: t, repeat: "no" },
    t,
  );
  for (const index of [0, 1]) apply(s, { kind: "confirm", index, date: t }, t);
  const { sum, days } = cashCalendar(s, "2026-01-01");
  assert.equal(days[t].limit, 30000);
  assert.equal(sum.planOut, 3000);
  assert.equal(sum.expense, 3500);
  assert.equal(freeExpenses(s, monday(t))[4], 500);
  assert.equal(sum.limit, 180000);
  assert.equal(cashCalendar(s, "2026-02-01").days["2026-02-01"].limit, 30000);
  apply(s, { kind: "limit", amount: 33333 }, "2026-02-02");
  assert.equal(weekLimit(s, t), 210000);
  assert.equal(weekLimit(s, "2026-02-03"), 33333);
});
test("Позднее подтверждение учитывается в разных месяцах по плану и факту", () => {
  const s = setup({ rate: 0 });
  apply(
    s,
    {
      kind: "income",
      id: 1,
      label: "Зарплата",
      amount: 555,
      date: "2026-01-31",
      repeat: "no",
    },
    t,
  );
  apply(s, { kind: "confirm", date: "2026-01-31", index: 0 }, "2026-02-01");
  assert.equal(cashCalendar(s, "2026-01-01").sum.planIn, 555);
  const { sum } = cashCalendar(s, "2026-02-01");
  assert.equal(sum.planIn, 0);
  assert.equal(sum.income, 555);
});
test("Старое совпадение можно исправить, неоднозначное не угадываем", () => {
  const s = setup();
  const e = { kind: "expense", d: t, id: 1, label: "Кафе", value: -555 };
  s.plans.push({
    kind: "expense",
    id: 1,
    label: "Кафе",
    amount: 555,
    done: [t],
  });
  s.events.push({ ...e }, { ...e });
  classifyLegacy(s);
  assert.equal(s.events.at(-1).planned, undefined);
  s.events.pop();
  classifyLegacy(s);
  assert.equal(s.events.at(-1).inferred, true);
  apply(s, { kind: "classify", index: s.events.length - 1 }, t);
  assert.equal(freeExpenses(s, monday(t))[4], 555);
});
test("График показывает доходы, расходы и прогноз процентов, исключает перевод", () => {
  const s = setup(),
    details = {};
  apply(s, { kind: "transfer", id: 1, to: 0, amount: 500 }, t);
  apply(s, { kind: "income", id: 1, label: "Доход", amount: 500, date: t }, t);
  apply(
    s,
    {
      kind: "expense",
      id: 1,
      label: "Кафе",
      amount: 500,
      date: add(t, 1),
      repeat: "no",
    },
    t,
  );
  forecast(s, t, halfYear(t), details);
  assert.equal(details[t].length, 3);
  assert.deepEqual(
    details[add(t, 1)].map((i) => i.value),
    [-500, 101],
  );
  assert.equal(halfYear("2027-08-31"), "2028-02-29");
});
test("План и факт раздельны, отмена и повторная оплата не меняют серию", () => {
  const s = setup({ rate: 0 }),
    first = "2026-01-01";
  apply(
    s,
    {
      kind: "expense",
      date: t,
      amount: 2000,
      label: "Спорт",
      id: 1,
      repeat: "week",
      interval: 1,
      days: [5],
    },
    t,
  );
  const confirm = { kind: "confirm", index: 0, date: t, amount: 1234 };
  const undo = { ...confirm, kind: "undoConfirm" };
  for (const amount of [0, null, -1, 2.1, 10001])
    assert.throws(() => apply(s, { ...confirm, amount }, t));
  apply(s, confirm, t);
  const rows = calendarRows(s, first);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].event.value, -1234);
  assert.equal(rows[0].p.amount, 2000);
  assert.equal(cashCalendar(s, first).sum.planOut, 2000);
  assert.equal(cashCalendar(s, first).sum.expense, 1234);
  assert.equal(forecast(s, t, add(t, 7))[add(t, 7)], 106766);
  assert.deepEqual(freeExpenses(s, monday(t)), Array(7).fill(0));
  apply(s, undo, t);
  assert.throws(() => apply(s, undo, t));
  assert.equal(total(s), 110000);
  assert.ok(occurs(s.plans[0], t));
  assert.equal(cashCalendar(s, first).sum.expense, 0);
  assert.equal(cashCalendar(s, first).sum.planOut, 2000);
  apply(s, { ...confirm, amount: 3000 }, t);
  assert.equal(total(s), 107000);
  assert.equal(s.plans[0].amount, 2000);
});
test("Поздняя оплата кредита видна в исходном месяце и отменяется", () => {
  const s = setup(),
    date = "2026-01-31",
    now = "2026-02-01";
  apply(
    s,
    { kind: "loan", label: "Авто", id: 1, date, amount: 5000, repeat: "no" },
    t,
  );
  apply(s, { kind: "confirm", index: 0, date, amount: 4500 }, now);
  assert.equal(calendarRows(s, "2026-01-01")[0].event.d, now);
  assert.equal(cashCalendar(s, "2026-01-01").sum.planOut, 5000);
  assert.equal(cashCalendar(s, now).sum.expense, 4500);
  apply(s, { kind: "undoConfirm", index: 0, date }, now);
  assert.equal(s.accounts[1].balance, 10000);
  assert.equal(nextOccurrence(s.plans[0], date), date);
  assert.equal(cashCalendar(s, now).sum.expense, 0);
});
test("Отмена дохода возвращает возможность пополнить вклад", () => {
  const s = setup({ type: "locked", end: "2026-03-01", rule: "once" });
  apply(
    s,
    {
      kind: "income",
      label: "Бонус",
      id: 0,
      date: t,
      amount: 4000,
      repeat: "month",
      days: [30],
    },
    t,
  );
  const x = { index: 0, date: t };
  apply(s, { ...x, kind: "confirm", amount: 5555 }, t);
  assert.equal(cashCalendar(s, "2026-01-01").sum.income, 5555);
  assert.equal(cashCalendar(s, "2026-01-01").sum.planIn, 4000);
  apply(s, { ...x, kind: "undoConfirm" }, t);
  apply(s, { ...x, kind: "confirm", amount: 5000 }, t);
  assert.equal(s.accounts[0].balance, 105000);
});
test("Отмена подтверждения после остановки серии возвращает только одну дату", () => {
  const s = setup();
  apply(
    s,
    {
      kind: "expense",
      label: "Кафе",
      id: 1,
      date: t,
      amount: 400,
      repeat: "month",
      days: [30],
    },
    t,
  );
  for (const kind of ["confirm", "stop", "undoConfirm"])
    apply(s, { kind, index: 0, date: t }, t);
  assert.equal(monthRows(s.plans, "2026-01-01").length, 1);
  assert.equal(monthRows(s.plans, "2026-03-01").length, 0);
});
test("Отмена расхода, дохода и корректировки обновляет отчёт и лимит", () => {
  const s = setup();
  for (const kind of ["income", "expense", "adjust"]) {
    apply(s, { kind, id: 1, label: "Тест", amount: 1234, date: t }, t);
    apply(s, { kind: "undoEvent", index: 2 }, t);
    assert.equal(s.accounts[1].balance, 10000);
    assert.equal(cashCalendar(s, "2026-01-01").sum.expense, 0);
    assert.deepEqual(freeExpenses(s, monday(t)), Array(7).fill(0));
  }
  assert.throws(() => apply(s, { kind: "undoEvent", index: 1 }, t));
  settle(s, add(t, 1));
  assert.throws(() => apply(s, { kind: "undoEvent", index: 2 }, add(t, 1)));
});
test("Отмена перевода восстанавливает оба остатка и возможность пополнения", () => {
  const s = setup({ type: "locked", end: "2026-03-01", rule: "once" });
  const op = { kind: "transfer", id: 1, to: 0, amount: 555 };
  apply(s, op, t);
  assert.throws(() => apply(s, op, t));
  apply(s, { kind: "undoEvent", index: 2 }, t);
  assert.deepEqual(
    s.accounts.map((a) => a.balance),
    [100000, 10000],
  );
  apply(s, op, t);
});
test("Нельзя частично отменить перевод, если деньги потрачены", () => {
  const s = setup();
  apply(s, { kind: "transfer", id: 0, to: 1, amount: 5000 }, t);
  apply(
    s,
    { kind: "expense", id: 1, label: "Покупка", amount: 14000, date: t },
    t,
  );
  const snapshot = structuredClone(s);
  assert.throws(() => apply(s, { kind: "undoEvent", index: 2 }, t));
  assert.deepEqual(s, snapshot);
});
test("Отмена из истории возвращает в план исходную сумму", () => {
  const s = setup();
  apply(
    s,
    {
      kind: "loan",
      id: 1,
      label: "Кредит",
      date: t,
      amount: 1500,
      repeat: "no",
    },
    t,
  );
  apply(s, { kind: "confirm", index: 0, date: t, amount: 1234 }, t);
  apply(s, { kind: "undoEvent", index: 2 }, t);
  assert.ok(occurs(s.plans[0], t));
  assert.equal(s.accounts[1].balance, 10000);
  assert.equal(cashCalendar(s, "2026-01-01").sum.planOut, 1500);
});
test("Редактирование кредита переносит план и меняет счёт без списания", () => {
  const s = setup({ rate: 0 }),
    date = add(t, 2);
  apply(
    s,
    { kind: "loan", label: "Авто", id: 0, date: t, amount: 4000, repeat: "no" },
    t,
  );
  const edit = {
    kind: "editPlan",
    index: 0,
    originalDate: t,
    date,
    id: 1,
    label: "Автомобиль",
    amount: 5555,
  };
  apply(s, edit, t);
  assert.equal(total(s), 110000);
  assert.equal(s.plans[0].kind, "loan");
  assert.equal(cashCalendar(s, "2026-01-01").sum.planOut, 0);
  assert.equal(cashCalendar(s, "2026-02-01").sum.planOut, 5555);
  assert.equal(forecast(s, t, date)[date], 104445);
  apply(s, { kind: "confirm", index: 0, date }, date);
  assert.equal(s.accounts[1].balance, 4445);
  assert.equal(s.events.at(-1).label, "Кредит · Автомобиль");
  assert.throws(() => apply(s, { ...edit, originalDate: date }, date));
});
test("Изменение только одного повтора не дублирует траты и сохраняет серию", () => {
  const s = setup({ rate: 0 });
  apply(
    s,
    {
      kind: "expense",
      label: "Спорт",
      id: 1,
      date: t,
      amount: 1000,
      repeat: "week",
      days: [5],
      interval: 1,
    },
    t,
  );
  const edit = {
    kind: "editPlan",
    index: 0,
    originalDate: t,
    date: add(t, 1),
    id: 1,
    label: "Тренировка",
    amount: 1200,
  };
  for (const bad of [
    { amount: 0 },
    { id: 9 },
    { label: " " },
    { date: add(t, -2) },
  ])
    assert.throws(() => apply(s, { ...edit, ...bad }, t));
  apply(s, edit, t);
  assert.equal(occurs(s.plans[0], t), false);
  assert.equal(occurs(s.plans[0], add(t, 7)), true);
  assert.equal(forecast(s, t, add(t, 7))[add(t, 7)], 107800);
  assert.equal(s.plans[0].amount, 1000);
  assert.throws(() => apply(s, edit, t));
});
test("Перенос разовой траты на сегодня требует подтверждения", () => {
  const s = setup(),
    date = add(t, 1);
  apply(
    s,
    { kind: "expense", date, id: 1, label: "Кафе", amount: 1000, repeat: "no" },
    t,
  );
  apply(
    s,
    {
      kind: "editPlan",
      index: 0,
      originalDate: date,
      date: t,
      id: 1,
      label: "Обед",
      amount: 800,
    },
    t,
  );
  assert.equal(total(s), 110000);
  assert.equal(nextOccurrence(s.plans[0], t), t);
  assert.equal(s.plans.length, 1);
});
test("Остаток лимита распределяется до воскресенья, следующая неделя получает полный лимит", () => {
  const s = setup({ rate: 0 });
  apply(s, { kind: "limit", amount: 210000 }, t);
  apply(
    s,
    { kind: "expense", id: 0, date: t, amount: 30000, label: "Покупка" },
    t,
  );
  apply(
    s,
    { kind: "loan", id: 1, date: t, amount: 1000, label: "Авто", repeat: "no" },
    t,
  );
  apply(s, { kind: "confirm", index: 0, date: t }, t);
  const snapshot = structuredClone(s),
    end = add(t, 9);
  const plan = forecast(s, t, end),
    limited = forecastWithLimits(s, t, end, plan);
  assert.equal(limited[t], total(s));
  for (const [offset, cost] of [
    [1, 90000],
    [2, 180000],
    [3, 210000],
    [9, 390000],
  ]) {
    const d = add(t, offset);
    assert.equal(plan[d] - limited[d], cost);
  }
  assert.deepEqual(s, snapshot);
});
test("Перерасход не переносится и неполная неделя не теряет копейки", () => {
  const s = setup({ rate: 0 });
  const end = add(t, 9);
  assert.deepEqual(forecastWithLimits(s, t, end), forecast(s, t, end));
  apply(s, { kind: "limit", amount: 1001 }, t);
  const f = forecastWithLimits(s, t, end);
  assert.equal(f[t] - f[add(t, 2)], 1001);
  assert.equal(f[t] - f[end], 2002);
  apply(
    s,
    { kind: "expense", id: 1, date: t, amount: 2000, label: "Такси" },
    t,
  );
  const g = forecastWithLimits(s, t, end);
  assert.equal(g[t], g[add(t, 2)]);
  assert.equal(g[t] - g[end], 1001);
});
test("В воскресенье следующий день начинает новый недельный бюджет", () => {
  const s = setup({ rate: 0 }),
    sun = add(t, 2);
  apply(s, { kind: "limit", amount: 210000 }, sun);
  const plan = forecastWithLimits(s, sun, add(sun, 7));
  assert.equal(plan[sun] - plan[add(sun, 1)], 30000);
  assert.equal(plan[sun] - plan[add(sun, 7)], 210000);
});
