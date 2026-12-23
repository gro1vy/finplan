import {
  day,
  iso,
  add,
  diff,
  weekday,
  monday,
  total,
  forecast,
  forecastWithLimits,
  halfYear,
  freeExpenses,
  weekLimit,
  cashCalendar,
  nextOccurrence,
  calendarRows,
  restriction,
  payoutBasis,
  cycleStart,
  scheduled,
  nextPayment,
  accountOrder,
  canUndo,
  undoBalances,
  empty,
  apply,
  settle,
} from "./core.js";
const $ = (q) => document.querySelector(q),
  main = $("main"),
  modal = $("dialog");
const esc = (v) =>
  String(v)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll('"', "&quot;");
const rub = (n) =>
  (n / 100).toLocaleString("ru-RU", { maximumFractionDigits: 2 }) + " ₽";
const fmt = (d, options = { day: "numeric", month: "short" }) =>
  day(d)
    .toLocaleDateString("ru", { ...options, timeZone: "UTC" })
    .replace(" г.", "");
const full = (d) => fmt(d, { day: "numeric", month: "short", year: "numeric" });
const btn = (a, label, c = "", id = "") =>
  `<button type="button" class="${c}" data-a="${a}" data-id="${id}">${label}</button>`;
const pages = ["Обзор", "Счета", "Операции", "Планы"];
const kinds = {
  income: "Доход",
  expense: "Расход",
  transfer: "Перевод",
  loan: "Платёж по кредиту",
  editAccount: "Название и порядок",
  adjust: "Корректировка",
  goal: "Контрольная точка",
  account: "Новый счёт",
  rate: "Изменить ставку",
  schedule: "Условия выплаты",
  reschedule: "Изменить дату выплаты",
  limit: "Лимит на неделю",
};
let s,
  t,
  page = 0,
  start,
  count,
  unit = 0,
  week = 0,
  demo = false,
  busy = false,
  timer,
  online = false;
function toast(msg) {
  (modal.open ? modal : document.body).append($("#toast"));
  clearTimeout(timer);
  $("#toast").textContent = msg;
  $("#toast").hidden = false;
  timer = setTimeout(() => ($("#toast").hidden = true), 3600);
}
function current() {
  start = t.slice(0, 8) + "01";
  count = new Date(Date.UTC(+t.slice(0, 4), +t.slice(5, 7), 0)).getUTCDate();
  unit = 0;
}
function login() {
  main.innerHTML = `<article class="welcome"><small>ЛИЧНЫЕ ФИНАНСЫ</small><h1>Вход в Ровно</h1><p>Введите ключ, показанный в терминале при запуске сервера.</p><form id="login"><input type="password" name="key" placeholder="Ключ доступа" required><button class="primary">Войти</button></form>${btn("demo", "Посмотреть демо →", "link")}</article>`;
}
async function sync(x) {
  if (busy) return;
  busy = true;
  try {
    let next;
    if (demo) {
      next = structuredClone(s);
      apply(next, x, t);
      next.rev++;
    } else {
      const r = await fetch("/api", {
        method: x ? "POST" : "GET",
        headers: { "X-Finplan": "1" },
        body: x ? JSON.stringify({ ...x, rev: s?.rev }) : undefined,
        signal: AbortSignal.timeout(8000),
      });
      next = await r.json();
      if (r.status === 401) {
        login();
        if (x) toast(next.error);
        return;
      }
      if (!r.ok) {
        toast(next.error);
        return;
      }
    }
    if (!x && modal.open) return;
    online = true;
    if (x?.kind === "editPlan") {
      planMonth = x.date.slice(0, 8) + "01";
      if (selectedDay) selectedDay = x.date;
    }
    if (x) modal.close();
    if (!s || next.rev !== s.rev || t !== next.t || x) {
      s = next;
      t = s.t;
      if (!start) current();
      render();
    }
  } catch (e) {
    online = false;
    toast(
      demo
        ? e.message
        : "Нет связи с сервером. Проверьте данные после подключения.",
    );
    if (!s) login();
  } finally {
    busy = false;
    $("#status").textContent = demo
      ? "Выйти из демо"
      : online
        ? "● Синхронизировано"
        : "○ Нет связи";
  }
}
function sample() {
  demo = true;
  t = new Intl.DateTimeFormat("sv-SE", { timeZone: "Asia/Tomsk" }).format(
    new Date(),
  );
  s = { ...empty(), t, rev: 1, limit: 1600000 };
  const put = (kind, label, n, d, extra = {}) =>
    apply(
      s,
      { kind, label, amount: n * 100, id: 0, date: d, repeat: "no", ...extra },
      d > t ? t : d,
    );
  const first = add(t, -45);
  settle(s, first);
  put("account", "Основной", 48500, first, { type: "plain" });
  put("account", "Накопительный", 150000, first, {
    type: "flex",
    rate: 14,
    period: "daily",
  });
  put("account", "Вклад", 120000, first, {
    type: "locked",
    end: add(t, 135),
    rate: 17,
    period: "month",
    rule: "once",
  });
  for (let i = 44; i >= 0; i--) {
    const d = add(t, -i);
    settle(s, d);
    if (i === 12 || i === 30) put("income", "Зарплата", 62000, d);
    if (i === 6) put("expense", "Аренда", 31500, d);
    put(
      "expense",
      ["Продукты", "Кафе", "Транспорт", "Покупки"][i % 4],
      [1860, 550, 340, 2480][i % 4],
      d,
    );
  }
  put("expense", "Аренда", 31500, add(t, 4));
  put("income", "Зарплата", 62000, add(t, 9));
  put("loan", "Автомобиль", 14000, add(t, 7));
  put("goal", "Резерв", 390000, add(t, 30));
  current();
  render();
  $("#status").textContent = "Выйти из демо";
}
function account(a, i) {
  const type =
    a.type === "plain"
      ? "Обычный"
      : a.type === "flex"
        ? "Накопительный"
        : "Вклад до " + full(a.end);
  return `<button class="row account" data-a="details" data-id="${i}"><i class="tile c${i % 3}">${["▰", "◴", "▥"][i % 3]}</i><span>${esc(a.label)}<small>${type}${a.rate != null ? " · " + a.rate + "%" : ""}</small></span><strong>${rub(a.balance)}</strong></button>`;
}
const blank = (msg) => `<p class="empty">${msg}</p>`;
const accounts = () =>
  `<article><div class="head"><h2>Мои счета</h2>${btn("account", "＋", "square")}</div>${
    accountOrder(s)
      .map((i) => account(s.accounts[i], i))
      .join("") || blank("Добавьте первый счёт и укажите начальный остаток.")
  }${btn("account", "＋ Добавить счёт", "link")}</article>`;
let opsMonth, report;
function breakdown(items) {
  return items
    .map(
      ({ label, value, planned }) =>
        `<div class="breakdown"><span>${planned ? "План · " : ""}${esc(label)}</span><b>${value > 0 ? "+" : ""}${rub(value)}</b></div>`,
    )
    .join("");
}
function cashTotals(r) {
  return `<div class="cashTotals"><small></small><small>План</small><small>Факт</small>
 <span>Доходы</span><b class="green">${rub(r.planIn)}</b><b class="green">${rub(r.income)}</b>
 <span>Расходы</span><b>${rub(r.planOut + r.limit)}</b><b>${rub(r.expense)}</b>
 <small>В т. ч. лимит</small><small>${rub(r.limit)}</small><small></small></div>`;
}
function compactCash(n, sign) {
  if (!n) return "";
  const display = (n / 100)
    .toLocaleString("ru", { notation: "compact", maximumSignificantDigits: 2 })
    .replace(/\s/g, "")
    .replace("тыс.", "к")
    .replace("млн", "М");
  return `<em>${sign}${rub(n)}</em><em>${sign}${display}</em>`;
}
function operations() {
  const first = opsMonth ?? t.slice(0, 8) + "01";
  report = cashCalendar(s, first);
  const labels = daysShort.map((d) => `<small>${d}</small>`).join("");
  return `<article id="cash"><div class="head"><h2>Доходы и расходы</h2>
 <div class="monthNav">${btn("opsShift", "‹", "square", -1)} <b>${fmt(first, { month: "long", year: "numeric" })}</b> ${btn("opsShift", "›", "square", 1)} ${btn("opsShift", "Сегодня", "link", 0)}</div></div>
 <div class="cashWeek cashHead"><small>Итоги недели</small><div class="cashDays">${labels}</div></div>
 ${report.weeks
   .map(
     (
       r,
     ) => `<div class="cashWeek"><div><small>${fmt(r.days[0].d)} — ${fmt(r.days.at(-1).d)}</small>${cashTotals(r)}</div>
 <div class="cashDays">${labels}${r.days.map(({ d, income, expense, planIn, planOut }) => `<button data-a="cashDay" data-id="${d}" style="grid-column:${weekday(d)}" class="${d === t ? "current" : ""}"><b>${+d.slice(-2)}</b>${planIn || planOut ? '<i title="Есть план"></i>' : ""}<span class="green">${compactCash(income, "+")}</span><span>${compactCash(expense, "−")}</span></button>`).join("")}</div></div>`,
   )
   .join("")}
 <div class="cashFooter"><div><h2>Итого за месяц</h2><p>Запланированные траты ${rub(report.sum.planOut)} + лимиты ${rub(report.sum.limit)}</p></div>${cashTotals(report.sum)}</div>
 <small>В ячейках — факт, точка обозначает план. Нажмите на дату для подробностей. На границах месяца лимит делится по дням. В доходах учтены зачисленные проценты. Переводы и корректировки исключены.</small></article>`;
}
function eventMark(e, index, all) {
  if (!["expense", "income"].includes(e.kind)) return "";
  const label = e.inferred ? "По плану?" : e.planned ? "По плану" : "Вне плана";
  if (!all || e.planIndex != null) return e.planned ? " · " + label : "";
  return " " + btn("classify", label, "tag", index);
}

function history(all) {
  const events = s.events.slice().reverse();
  return `<article><div class="head"><h2>${all ? "Все операции" : "Последние операции"}</h2>${all ? "" : btn("page", "Все →", "link", 2)}</div>${
    events
      .slice(0, all ? undefined : 5)
      .map(
        (e, j) =>
          `<div class="row"><i class="tile ${e.kind === "transfer" ? "c2" : e.value > 0 ? "c0" : "c1"}">${e.kind === "transfer" ? "⇄" : e.value > 0 ? "↙" : "↗"}</i><span>${esc(e.label)}<small>${esc(s.accounts[e.id].label)}${e.to != null ? " → " + esc(s.accounts[e.to].label) : ""} · ${full(e.d)}${eventMark(e, events.length - 1 - j, all)}</small></span><div class="historyAmount"><strong class="${e.value > 0 ? "green" : ""}">${e.kind === "transfer" ? rub(-e.value) : (e.value > 0 ? "+" : "") + rub(e.value)}</strong>${canUndo(e) ? btn("reviewUndo", "Отменить", "undoLink", events.length - 1 - j) : ""}</div></div>`,
      )
      .join("") || blank("Здесь появятся проведённые операции.")
  }</article>`;
}
function weekly() {
  const d = add(monday(t), week * 7),
    end = add(d, 6);
  const values = freeExpenses(s, d);
  const spent = values.reduce((a, b) => a + b),
    limit = weekLimit(s, d);
  return `<article><div class="head"><h2>Вне плана за неделю</h2>${week === 0 ? btn("limit", limit ? "Изменить" : "Лимит", "link") : ""}</div>
 <div class="head"><small>${fmt(d)} — ${fmt(end)}</small><div>${btn("back", "‹", "square")}${week < 0 ? btn("next", "›", "square") : ""}</div></div>
 <h2>${rub(spent)} <small>из ${limit ? rub(limit) : "∞"}</small></h2>
 <div class="meter"><div style="width:${limit ? Math.min(100, (spent / limit) * 100) : 0}%;background:${limit && spent > limit ? "#e77e54" : "#237865"}"></div></div>
 <small>${limit ? (spent > limit ? "Превышение на " : "Осталось ") + rub(Math.abs(limit - spent)) : "Установите лимит на свободные траты"}</small>
 <div class="bars">${values.map((v, i) => `<div title="${rub(v)}"><div style="height:${(v / Math.max(1, ...values)) * 56 + 3}px"></div>${"Пн Вт Ср Чт Пт Сб Вс".split(" ")[i]}</div>`).join("")}</div></article>`;
}
function goals() {
  const list = s.goals.map(({ date, label, amount }, i) => {
    let details;
    if (date > t) {
      const left = forecast(s, t, date)[date] - amount;
      details =
        (left < 0
          ? "Не хватает " + rub(-left)
          : "Можно тратить " +
            rub(Math.floor(left / diff(date, t))) +
            " в день") + " сверх плана";
    } else
      details =
        "На дату цели " +
        rub(
          s.events.reduce(
            (a, e) => a + (e.d <= date && e.kind !== "transfer" ? e.value : 0),
            0,
          ),
        );
    return `<div class="row"><span>${esc(label)} · ${rub(amount)}<small>${full(date)} · ${details}</small></span>${btn("remove", "×", "square", i)}</div>`;
  });
  return `<article><div class="head"><h2>Контрольные точки</h2>${btn("goal", "＋", "square")}</div>${list.join("") || blank("Задайте дату и желаемый остаток, чтобы рассчитать бюджет на день.")}</article>`;
}
let planMonth, selectedDay;
const daysShort = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
function signed(p) {
  return `<strong class="${p.kind === "income" ? "green" : ""}">${p.kind === "income" ? "+" : "−"}${rub(p.amount)}</strong>`;
}
function seriesCard(p, i) {
  if (p.stop || p.repeat === "no" || p.until < t) return "";
  const next = nextOccurrence(p, t);
  const schedule =
    p.repeat === "month"
      ? "Ежемесячно · " + p.days.join(", ")
      : (p.interval === 2 ? "Раз в две недели" : "Каждую неделю") +
        " · " +
        p.days.map((n) => daysShort[n - 1]).join(", ");
  return `<section class="series"><div class="row"><span>${esc(p.label)}<small>${esc(s.accounts[p.id].label)} · ${schedule}</small></span>${signed(p)}</div>
 <small>${next ? "Ближайшая · " + full(next) : "Нет оставшихся дат"} · ${p.until ? "по " + full(p.until) : "Бессрочно"}</small>
 <div>${btn("editSeries", "Изменить", "link", i)}${btn("stop", "Остановить", "link", i)}</div></section>`;
}
function calendarEntry({ d, p, i, event }) {
  if (event)
    return `<section class="confirmed"><div class="row"><span>${p.kind === "loan" ? "Кредит · " : ""}${esc(p.label)}
  <small>${full(d)} · ${esc(s.accounts[p.id].label)}</small>
  <small>План ${rub(p.amount)} · Факт ${rub(Math.abs(event.value))}</small></span>
  ${signed({ ...p, amount: Math.abs(event.value) })}</div>
  <div class="confirmation"><span>✓ Подтверждено${event.d === d ? "" : " · " + full(event.d)}</span>${btn("undoConfirm", "Отменить", "link", i + "," + d)}</div></section>`;

  return `<section><div class="row"><span>${p.kind === "loan" ? "Кредит · " : ""}${esc(p.label)}<small>${full(d)} · ${esc(s.accounts[p.id].label)}${p.repeat === "no" ? "" : " · регулярно"}</small></span>${signed(p)}</div>
 ${d <= t ? btn("confirm", "Подтвердить", "primary", i + "," + d) : ""}${btn("editPlan", "Изменить", "link", i + "," + d)}${btn("skip", "Пропустить", "link", i + "," + d)}</section>`;
}
function plans() {
  const first = planMonth ?? t.slice(0, 8) + "01";
  const rows = calendarRows(s, first);
  const shown = selectedDay ? rows.filter((r) => r.d === selectedDay) : rows;
  const cells = daysShort.map((d) => `<small>${d}</small>`);
  cells.push("<span></span>".repeat(weekday(first) - 1));
  for (let d = first; d.slice(0, 7) === first.slice(0, 7); d = add(d, 1)) {
    const items = rows.filter((r) => r.d === d);
    const dots =
      (items.some((r) => r.p.kind === "income") ? '<i class="in"></i>' : "") +
      (items.some((r) => r.p.kind !== "income") ? '<i class="out"></i>' : "");
    cells.push(
      btn(
        "pickDay",
        +d.slice(-2) + "<span>" + dots + "</span>",
        d === selectedDay ? "picked" : d === t ? "now" : "",
        d,
      ),
    );
  }
  const earlier = s.plans
    .map((p, i) => ({ p, i, d: nextOccurrence(p, p.date) }))
    .filter((r) => r.d && r.d < first && r.d < t)
    .sort((a, b) => a.d.localeCompare(b.d));
  const series = s.plans.map(seriesCard).join("");
  return `<article><div class="head"><h2>Регулярные операции</h2></div>
 <div class="seriesActions">${btn("income", "＋ Доход", "primary", "regular")}${btn("expense", "＋ Расход", "", "regular")}</div>
 ${series || blank("Добавьте доход или расход с повторением.")}</article>
 <article id="calendar"><div class="head"><h2>Календарь операций</h2>${btn("loan", "＋ Кредит", "link")}</div>
 <div class="head monthNav">${btn("shiftMonth", "‹", "square", -1)}<b>${fmt(first, { month: "long", year: "numeric" })}</b>${btn("shiftMonth", "›", "square", 1)}</div>
 <div class="monthGrid">${cells.join("")}</div>
 <div class="head"><small><i class="in"></i> Доходы　<i class="out"></i> Расходы</small>${btn("shiftMonth", "Текущий месяц", "link", 0)}</div>
 ${earlier.length ? btn("earlier", "К просроченным · " + full(earlier[0].d), "notice", earlier[0].d) : ""}
 <p>Планы попадают в баланс после подтверждения. Подтверждение можно отменить, чтобы вернуть операцию в план.</p>
 ${selectedDay ? btn("pickDay", "Показать весь месяц", "link") : ""}
 ${shown.map(calendarEntry).join("") || blank("Нет планов " + (selectedDay ? "на " + full(selectedDay) : "на этот месяц"))}</article>`;
}
function render() {
  $("nav").innerHTML = pages
    .map((p, i) => btn("page", p, i === page ? "active" : "", i))
    .join("");
  const due = s.plans.some((p) => {
    const d = nextOccurrence(p, p.date);
    return d && d <= t;
  });
  main.innerHTML = `${demo ? "<p>Демонстрационные данные · изменения временные</p>" : ""}<div class="title"><div><small>${fmt(t, { weekday: "long", day: "numeric", month: "long" })}</small><h1>${page ? pages[page] : "Обзор финансов"}</h1></div><div class="actions">${s.accounts.length ? btn("expense", "− Расход", "primary") + btn("income", "＋ Доход") + btn("transfer", "⇄ Перевод") : btn("account", "＋ Новый счёт", "primary")}</div></div>
 ${due && page !== 3 ? btn("page", "Есть планы к подтверждению →", "notice", 3) : ""}
 ${page === 2 ? operations() : ""}<div class="grid"><div>${[() => '<article id="chart"></article>' + history(false), accounts, () => history(true), plans][page]()}</div><aside>${page === 0 ? accounts() : ""}${page === 3 ? "" : weekly()}${goals()}</aside></div>`;
  if (!page) chart();
}

function move(n) {
  start = add(start, n);
  if (start < add(t, -3650)) start = add(t, -3650);
  if (start > add(t, 3650)) start = add(t, 3650);
  chart();
}
function zoom(n) {
  const old = count;
  count = Math.max(7, Math.min(730, Math.round(count * n)));
  unit = count > 180 ? 2 : count > 45 ? 1 : 0;
  move(Math.round((old - count) / 2));
}
const visibleLines = { plan: true, limits: true };
function lineToggle(key, label) {
  return `<label class="${key}"><input type="checkbox" data-line="${key}" ${visibleLines[key] ? "checked" : ""}>${label}</label>`;
}
let chartCache,
  fitRange = false;
function chart(sliding = false) {
  const el = $("#chart"),
    end = add(start, count - 1),
    horizon = halfYear(t);
  const through = end > horizon ? end : horizon;
  if (chartCache?.book !== s || chartCache.end < through) {
    const details = {},
      data = forecast(s, t, through, details),
      limited = forecastWithLimits(s, t, through, data);
    const fixed = Object.entries(data)
      .filter(([d]) => d >= t && d <= horizon)
      .flatMap(([d, v]) => [v, limited[d]]);
    chartCache = {
      book: s,
      end: through,
      limited,
      data,
      details,
      lo: Math.min(0, ...fixed),
      hi: Math.max(0, ...fixed),
    };
  }
  const { data, details, limited } = chartCache;
  const w =
      el.clientWidth - parseFloat(getComputedStyle(el).paddingLeft) * 2 - 2,
    h = 218;
  const dates = Array.from({ length: count }, (_, i) => add(start, i));
  let last = 0;
  for (const d in data) if (d < start) last = data[d];
  const values = dates.map((d) => (last = data[d] ?? last));
  const budgetValues = dates.map((d, i) => limited[d] ?? values[i]);
  const visible = dates.flatMap((d, i) =>
    d <= t
      ? [values[i]]
      : [
          ...(visibleLines.plan ? [values[i]] : []),
          ...(visibleLines.limits ? [budgetValues[i]] : []),
        ],
  );
  const lo = fitRange && visible.length ? Math.min(...visible) : chartCache.lo,
    hi = fitRange && visible.length ? Math.max(...visible) : chartCache.hi,
    pad = Math.max(100, (hi - lo) * 0.05),
    below = lo === 0 ? 0 : lo - pad,
    above = hi + pad,
    overflow = visible.some((v) => v > above || v < below);
  const x = (i) => 54 + (i * (w - 70)) / (count - 1),
    y = (v) =>
      15 +
      ((above - Math.max(below, Math.min(above, v))) / (above - below)) *
        (h - 35);
  const now = diff(t, start),
    points = values.map((v, i) => x(i) + "," + y(v));
  const path = (a, b, future) =>
    a >= b
      ? ""
      : `<path fill="url(#${future ? "amber" : "mint"})" d="M${points.slice(a, b + 1).join(" L")} L${x(b)},${h - 14} H${x(a)}Z"/><polyline fill="none" stroke="${future ? "#d68c35" : "#19755f"}" stroke-width="2.8" stroke-linejoin="round" ${future ? 'stroke-dasharray="6 5"' : ""} points="${points.slice(a, b + 1).join(" ")}"/>`;
  const blue =
    visibleLines.limits && now < count - 1
      ? `<polyline class="budgetLine" fill="none" stroke="#326bc5" stroke-width="2.5" stroke-linejoin="round" stroke-dasharray="3 4" points="${budgetValues
          .map((v, i) => x(i) + "," + y(v))
          .slice(Math.max(0, now))
          .join(" ")}"/>`
      : "";
  let tick = -100;
  if (!el.querySelector(".graphBody"))
    el.innerHTML =
      '<div class="graphBody"></div><input class="timeline" type="range" aria-label="Прокрутка графика по датам"><div class="axisInfo"></div>';
  const slider = el.querySelector(".timeline");
  if (!sliding) {
    const offset = diff(start, t);
    slider.min = Math.max(-3650, Math.min(-183, offset - 90));
    slider.max = Math.min(3650, Math.max(diff(horizon, t), offset + 90));
    slider.value = offset;
  }
  slider.oninput = () => {
    start = add(t, +slider.value);
    chart(true);
  };
  slider.onchange = () => chart();
  el.querySelector(".axisInfo").innerHTML =
    `<small>${fitRange ? "Шкала по видимым датам" : "Шкала до " + full(horizon)}${overflow ? " · Часть значений за шкалой" : ""}</small>${btn("fit", fitRange ? "За полгода" : "Вписать", "link")}`;
  el.querySelector(".graphBody").innerHTML =
    `<div class="head"><div><small>Общий баланс</small><h1>${rub(total(s))}</h1></div><div class="switch">${["Дни", "Недели", "Месяцы"].map((l, i) => btn("unit", l, i === unit ? "on" : "", i)).join("")}</div></div>
 <div class="head tools"><div>${btn("prev", "‹", "square")} ${fmt(start)} — ${full(end)} ${btn("forward", "›", "square")}</div><div>${btn("today", "Сегодня", "link")}${btn("minus", "−", "square")}${btn("plus", "＋", "square")}</div></div>
 <div class="plot"><svg width="100%" height="${h + 20}" viewBox="0 0 ${w} ${h + 20}">
 <defs>${["mint", "amber"].map((id, i) => `<linearGradient id="${id}" x2="0" y2="1"><stop stop-color="${i ? "#efb958" : "#47ad8c"}" stop-opacity=".29"/><stop offset="100%" stop-color="white" stop-opacity=".05"/></linearGradient>`).join("")}</defs>
 ${Array.from({ length: 5 }, (_, i) => {
   const v = below + ((above - below) * i) / 4;
   return `<path d="M54 ${y(v)} H${w - 10}" stroke="#e6ebe7" stroke-dasharray="4 4"/><text x="0" y="${y(v) + 4}">${(v / 100).toLocaleString("ru", { notation: "compact", maximumFractionDigits: 1 }).replace("тыс.", "к")}</text>`;
 }).join("")}
 ${path(0, Math.min(now, count - 1), false) + (visibleLines.plan ? path(Math.max(0, now), count - 1, true) : "") + blue}
 ${unit === 0 ? dates.map((d, i) => (details[d]?.length && (d <= t || visibleLines.plan) ? `<circle cx="${x(i)}" cy="${y(values[i])}" r="3.3" fill="${d > t ? "#d68c35" : "#19755f"}" stroke="white"/>` : "")).join("") : ""}
 <line class="hoverLine" visibility="hidden" y1="8" y2="${h - 14}" stroke="#60837b" stroke-dasharray="3 3"/>
 ${dates
   .map((d, i) => {
     if (
       i &&
       ((unit === 1 && weekday(d) !== 1) ||
         (unit === 2 && !d.endsWith("01")) ||
         x(i) - tick < (unit === 0 ? 32 : 59))
     )
       return "";
     tick = x(i);
     return `<text x="${x(i)}" y="${h + 8}" text-anchor="middle">${unit === 0 ? +d.slice(-2) : unit === 1 ? fmt(d) : fmt(d, { month: "short" })}</text>`;
   })
   .join("")}
 ${now >= 0 && now < count ? `<path d="M${x(now)} 10 V${h - 14}" stroke="#7ea69b" stroke-dasharray="3 4"/><circle cx="${x(now)}" cy="${y(values[now])}" r="6" stroke="white" stroke-width="3" fill="#19755f"/>` : ""}</svg><output hidden></output></div>
 <div class="legend"><span>Факт</span>${lineToggle("plan", "По плану")}${lineToggle("limits", "С учётом лимитов")}</div>
 ${!s.limit && visibleLines.limits ? '<small class="noBudget">Без недельного лимита прогнозы совпадают.</small>' : ""}`;
  for (const toggle of el.querySelectorAll("[data-line]")) {
    toggle.onchange = () => {
      const key = toggle.dataset.line;
      visibleLines[key] = toggle.checked;
      chart();
      el.querySelector('[data-line="' + key + '"]').focus({
        preventScroll: true,
      });
    };
  }
  const plot = $(".plot"),
    tip = $("output");
  let pointer;
  plot.onpointerdown = (e) => {
    pointer = e.clientX;
    plot.setPointerCapture(e.pointerId);
  };
  plot.onpointerup = (e) => {
    if (Math.abs(e.clientX - pointer) > 24)
      move(Math.round(((pointer - e.clientX) * (count - 1)) / (w - 70)));
    pointer = null;
  };
  plot.onpointermove = plot.onclick = (e) => {
    const i = Math.max(
      0,
      Math.min(
        count - 1,
        Math.round(
          ((e.clientX - plot.getBoundingClientRect().left - 54) * (count - 1)) /
            (w - 70),
        ),
      ),
    );
    tip.hidden = false;
    const line = plot.querySelector(".hoverLine");
    line.setAttribute("visibility", "visible");
    line.setAttribute("x1", x(i));
    line.setAttribute("x2", x(i));
    const d = dates[i],
      future = d > t;
    const projected =
      future && visibleLines.limits ? budgetValues[i] : values[i];
    line.setAttribute(
      "visibility",
      future && !visibleLines.limits && !visibleLines.plan
        ? "hidden"
        : "visible",
    );
    if (future && !visibleLines.limits && !visibleLines.plan) {
      tip.hidden = true;
      return;
    }
    tip.innerHTML =
      `<b>${full(d)}${future ? "" : " · " + rub(values[i])}</b>` +
      (future && visibleLines.plan
        ? `<div class="breakdown planAmount">По плану <b>${rub(values[i])}</b></div>`
        : "") +
      (future && visibleLines.limits
        ? `<div class="breakdown limitAmount">С учётом лимитов <b>${rub(projected)}</b></div><div class="breakdown">Лимиты к дате <b>−${rub(values[i] - projected)}</b></div>`
        : "") +
      (unit === 0 ? breakdown(details[d] ?? []) : "");
    tip.style.left =
      Math.max(
        0,
        Math.min(
          w - tip.offsetWidth,
          x(i) + tip.offsetWidth + 10 > w
            ? x(i) - tip.offsetWidth - 10
            : x(i) + 10,
        ),
      ) + "px";
  };
  plot.onpointerleave = (e) => {
    if (e.pointerType === "mouse") {
      tip.hidden = true;
      plot.querySelector(".hoverLine").setAttribute("visibility", "hidden");
    }
  };
  plot.onwheel = (e) => {
    if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) {
      e.preventDefault();
      if (e.ctrlKey) zoom(e.deltaY > 0 ? 1.3 : 0.75);
      else move(Math.sign(e.deltaX) * Math.ceil(count / 25));
    }
  };
}
const input = (key, title, type = "text", value = "", extra = "") =>
  `<label>${title}<input required name="${key}" type="${type}" value="${value}" ${extra}></label>`;
const select = (key, title, opts, v) =>
  `<label>${title}<select name="${key}">${opts.map(([id, text]) => `<option value="${id}" ${id == v ? "selected" : ""}>${esc(text)}</option>`).join("")}</select></label>`;
function show(title, html) {
  document.body.append($("#toast"));
  modal.innerHTML =
    `<div class="head"><h2>${esc(title)}</h2>${btn("close", "×", "square")}</div>` +
    html;
  modal.showModal();
}
function form(k, id, editIndex, originalDate) {
  const editing = s.plans[editIndex];
  const a = s.accounts[id],
    order = accountOrder(s),
    choices = order.map((i) => [
      i,
      s.accounts[i].label + " · " + rub(s.accounts[i].balance),
    ]);
  const normal = order.find((i) => s.accounts[i].type === "plain") ?? order[0];
  const date = input(
    "date",
    "Дата",
    "date",
    k === "goal" ? add(t, 30) : t,
    'min="' + (k === "goal" ? add(t, 1) : t) + '"',
  );
  const amount = input(
    "amount",
    ({
      account: "Начальный остаток",
      adjust: "Новый остаток",
      goal: "Желаемый остаток",
    }[k] || "Сумма") + ", ₽",
    "number",
    k === "adjust" ? a.balance / 100 : k === "limit" ? s.limit / 100 : "",
    'step=".01" min="0" inputmode="decimal"',
  );
  const rate = input(
    "rate",
    "Ставка, % годовых",
    "number",
    a?.rate ?? 10,
    'step="0.001" min="0" max="1000"',
  );
  const label = input("label", "Название", "text", "", 'maxlength="60"');
  const categories = new Set([
    ...(k === "income"
      ? ["Зарплата", "Подарки", "Подработка"]
      : [
          "Продукты",
          "Кафе",
          "Транспорт",
          "Жильё",
          "Здоровье",
          "Покупки",
          "Развлечения",
        ]),
    ...[...s.events, ...s.plans]
      .filter((e) => e.kind === k)
      .map((e) => e.label),
  ]);
  const payout =
    input(
      "payDay",
      "День выплаты каждого месяца",
      "number",
      a?.payDay ?? 1,
      'min="1" max="31" step="1"',
    ) +
    "<small>Если такого числа нет, выплата в последний день месяца.</small>";
  const basis =
    select(
      "basis",
      "Расчёт процентов",
      [
        ["cycle", "Полный период по дням"],
        ["full", "Фиксированно 1/12 годовой ставки"],
        ["actual", "По дням с даты добавления"],
      ],
      a?.basis ?? "cycle",
    ) +
    "<small>Полный период учитывает дни между датами выплат. До добавления вклада используются начальные сумма и ставка. При закрытии между выплатами остаток процентов считается по дням.</small>";
  const funding =
    select(
      "rule",
      "Пополнение",
      [
        ["once", "Один раз в календарный месяц"],
        ["none", "Без пополнения"],
        ["days", "Первые N дней"],
        ["free", "Без ограничений"],
      ],
      a?.rule ?? "once",
    ) +
    `<div data-if="rule days">${input("days", "Количество дней с открытия", "number", a?.days ?? 30, 'min="1"')}</div>`;
  let html = "";
  if (k === "account")
    html =
      label +
      select("type", "Тип счёта", [
        ["plain", "Обычный"],
        ["flex", "Процентный со снятием"],
        ["locked", "Вклад без снятия"],
      ]) +
      amount +
      `<div data-if="type flex locked">${rate}${select(
        "period",
        "Зачислять проценты",
        [
          ["daily", "Каждый день"],
          ["month", "Ежемесячно"],
        ],
      )}<div data-if="period month">${payout}<div data-if="type locked">${basis}</div></div><div data-if="type locked">${
        input(
          "end",
          "Дата закрытия",
          "date",
          add(t, 180),
          'min="' + add(t, 1) + '"',
        ) + funding
      }</div></div>`;
  else if (k === "editAccount") {
    html =
      input("label", "Название счёта", "text", esc(a.label), 'maxlength="60"') +
      select(
        "position",
        "Место в списке",
        order.map((_, i) => [
          i + 1,
          i === 0 ? "1 · В самом верху" : String(i + 1),
        ]),
        order.indexOf(Number(id)) + 1,
      ) +
      "<small>Порядок применяется на главной, в списке счетов и в формах операций. Первым обычным счётом будут оплачиваться расходы по умолчанию.</small>";
  } else if (k === "reschedule") {
    const scopes = [
      ["once", "Только ближайшая выплата"],
      ["monthly", "Ближайшая и далее в это число"],
    ];
    if (a.nextDate) scopes.push(["reset", "Вернуться к обычному графику"]);
    html =
      select("scope", "Что изменить", scopes, "once") +
      `<div data-if="scope once monthly">${input("date", "Ближайшая выплата", "date", nextPayment(a, t).date, 'min="' + add(t, 1) + '" max="' + (a.end ?? add(t, 36525)) + '"')}</div>
      <small>Обычный график — ${a.payDay ?? 1}-го числа. После разового переноса следующая выплата состоится в ближайшую дату графика после выбранной даты. Прошлые начисления сохранятся.</small>`;
  } else if (k === "schedule")
    html = payout + (a.type === "locked" ? basis + funding : "");
  else if (k === "goal") html = label + date + amount;
  else if (k === "rate")
    html = rate + "<p>Новая ставка действует с сегодняшнего дня.</p>";
  else if (k === "limit")
    html =
      amount +
      "<p>Для трат вне плана с начала этой недели. Подтверждённые планы и кредитные платежи лимит не расходуют.</p>";
  else if (k === "adjust") html = amount;
  else {
    html =
      amount +
      select("id", k === "transfer" ? "Откуда" : "Счёт", choices, normal);
    if (k === "transfer")
      html += select(
        "to",
        "Куда",
        choices,
        order.find((i) => i !== normal),
      );
    else {
      html +=
        (k === "loan"
          ? label
          : input(
              "label",
              "Категория",
              "text",
              "",
              'list="cats" maxlength="60" placeholder="Выберите или введите свою"',
            ) +
            '<datalist id="cats">' +
            [...categories]
              .map((c) => `<option value="${esc(c)}"></option>`)
              .join("") +
            "</datalist>") + date;
      if (!originalDate && (k === "expense" || k === "income"))
        html +=
          select(
            "repeat",
            "Повторение",
            [
              ...(editing ? [] : [["no", "Без повтора"]]),
              ["week", "По дням недели"],
              ["month", "По числам месяца"],
            ],
            id === "regular" ? (k === "income" ? "month" : "week") : "no",
          ) +
          ["week", "month"]
            .map(
              (r, i) =>
                `<div data-if="repeat ${r}">${
                  i
                    ? ""
                    : select("interval", "Интервал", [
                        [1, "Каждую неделю"],
                        [2, "Раз в две недели"],
                      ])
                }<div class="checks">${Array.from({ length: i ? 31 : 7 }, (_, j) => `<label><input type="checkbox" name="check" value="${j + 1}">${i ? j + 1 : "Пн Вт Ср Чт Пт Сб Вс".split(" ")[j]}</label>`).join("")}</div></div>`,
            )
            .join("") +
          '<div data-if="repeat week month"><label>Дата окончания включительно<input type="date" name="until" min="' +
          t +
          '"></label><small>Оставьте пустой для бессрочного повтора. Если в месяце нет выбранного числа, оно пропускается.</small></div>';
      html +=
        "<p>Будущие даты, повторения и кредитные платежи появятся в планах. Подтверждайте их вручную.</p>";
    }
  }
  show(
    originalDate
      ? "Изменить · " + kinds[k]
      : editing
        ? "Изменить серию · " + kinds[k]
        : kinds[k],
    `<form data-kind="${k}" data-id="${id}">${html}<button class="primary">Сохранить</button></form>`,
  );
  const f = $("dialog form");
  if (originalDate) {
    f.dataset.originalDate = originalDate;
    f.dataset.index = editIndex;
    f.elements.id.value = editing.id;
    f.elements.label.value = editing.label;
    f.elements.amount.value = editing.amount / 100;
    f.elements.date.min = originalDate < t ? originalDate : t;
    f.elements.date.value = originalDate;
    f.querySelector("p").textContent =
      editing.repeat === "no"
        ? "Операция останется в плане до подтверждения."
        : "Изменится только этот платёж. Он станет отдельным планом, остальные даты серии сохранятся.";
  } else if (editing) {
    f.dataset.editIndex = editIndex;
    for (const key of ["id", "label", "repeat", "date", "until", "interval"])
      if (editing[key] != null) f.elements[key].value = editing[key];
    f.elements.amount.value = editing.amount / 100;
    f.elements.date.min = editing.date < t ? editing.date : t;
    for (const box of f.querySelectorAll(
      '[data-if="repeat ' + editing.repeat + '"] input[type=checkbox]',
    ))
      box.checked = editing.days.includes(+box.value);
    f.querySelector("p").textContent =
      "Изменения действуют с сегодняшнего дня. Проведённые операции и прошлые даты сохранятся.";
  }
  f.onchange = () => {
    for (const box of f.querySelectorAll("[data-if]")) {
      const [key, ...values] = box.dataset.if.split(" ");
      box.hidden = !values.includes(f.elements[key].value);
    }
    for (const field of f.querySelectorAll("input,select"))
      field.disabled = !!field.closest("[hidden]");
  };
  f.onchange();
}
document.onsubmit = (e) => {
  e.preventDefault();
  const f = e.target,
    data = new FormData(f),
    x = Object.fromEntries(data);
  if (f.id === "login") return sync({ key: x.key.trim() });
  if (f.dataset.kind === "confirm")
    return sync({
      kind: "confirm",
      index: +f.dataset.index,
      date: f.dataset.date,
      amount: Math.round(Number(x.amount) * 100),
    });
  x.kind = f.dataset.kind;
  if (f.dataset.originalDate) {
    x.kind = "editPlan";
    x.index = Number(f.dataset.index);
    x.originalDate = f.dataset.originalDate;
  }
  if (f.dataset.editIndex !== undefined)
    x.editIndex = Number(f.dataset.editIndex);
  x.id = Number(x.id ?? f.dataset.id);
  x.amount = Math.round(+x.amount * 100);
  for (const key of ["rate", "interval", "to", "days", "payDay", "position"])
    if (key in x) x[key] = Number(x[key]);
  x.repeat ||= "no";
  if (x.repeat !== "no") x.days = data.getAll("check").map(Number);
  sync(x);
};
document.onclick = (e) => {
  const b = e.target.closest("[data-a]");
  if (!b) return;
  const { a: k, id } = b.dataset,
    i = Number(id);
  if (k === "demo") return sample();
  if (k === "info") {
    if (demo) return location.reload();
    return show(
      "Ровно",
      "<p>Откройте тот же HTTPS-адрес на телефоне и введите ключ сервера. В меню браузера выберите «На экран Домой» или «Установить приложение».</p><p>Для чтения и записи нужна связь с сервером.</p>",
    );
  }
  if (k === "close") return modal.close();
  if (!s) return;
  if (k === "opsShift") {
    const d = day(opsMonth ?? t.slice(0, 8) + "01");
    d.setUTCMonth(d.getUTCMonth() + i);
    opsMonth = i ? iso(d) : null;
    return render();
  }
  if (k === "cashDay") {
    const r = report.days[id];
    return show(
      full(id),
      cashTotals(r) +
        "<p>Доля недельного лимита · " +
        rub(r.limit) +
        "</p>" +
        (breakdown(r.items) || blank("Нет операций")),
    );
  }
  if (k === "reviewUndo") {
    const e = s.events[i],
      changes = undoBalances(s, e);
    const blocked = changes.some((c) => c.balance < 0);
    const note =
      e.planIndex != null
        ? "Вернётся в план на " + full(e.planDate) + "."
        : e.planned
          ? "У этой записи нет ссылки на расписание. План автоматически не восстановится."
          : "";
    return show(
      "Отменить операцию?",
      `<p>${full(e.d)} · ${esc(e.label)} · ${rub(Math.abs(e.value))}</p>
      ${changes.map(({ id, balance }) => `<div class="undoBalance"><b>${esc(s.accounts[id].label)}</b><div>${rub(s.accounts[id].balance)} → ${rub(balance)}</div></div>`).join("")}
      ${blocked ? "<p>Недостаточно денег для отмены. Баланс не может стать отрицательным.</p>" : `<p>Запись исчезнет из истории. ${note} ${changes.some((c) => s.accounts[c.id].type !== "plain") ? "Ранее начисленные проценты сохранятся." : ""}</p>`}
      <div class="actions">${btn("close", "Оставить")}${blocked ? "" : btn("undoEvent", "Отменить операцию", "primary", i)}</div>`,
    );
  }
  if (k === "undoEvent") return sync({ kind: k, index: i });
  if (k === "classify") {
    const e = s.events[i];
    return show(
      e.label,
      `<p>${full(e.d)} · ${rub(e.value)}</p>
      ${e.inferred ? "<p>Совпадает с прежним планом по дате, счёту, категории и сумме. Проверьте, верно ли определена операция.</p>" : ""}
      <p>Меняется только учёт в отчёте и лимите. Баланс и расписание сохранятся.</p>${e.inferred ? btn("acceptClass", "Да, по плану", "", i) : ""} ${btn("setClass", e.planned ? "Считать вне плана" : "Считать плановой", "primary", i)}`,
    );
  }
  if (k === "setClass" || k === "acceptClass")
    return sync({
      kind: "classify",
      index: i,
      planned: k === "acceptClass" || !s.events[i].planned,
    });
  if (k === "editPlan") {
    const [index, d] = id.split(",");
    return form(s.plans[index].kind, "single", Number(index), d);
  }
  if (k === "editSeries") return form(s.plans[i].kind, "regular", i);
  if (["shiftMonth", "pickDay", "earlier"].includes(k)) {
    if (k === "pickDay") selectedDay = selectedDay === id ? null : id;
    else {
      selectedDay = null;
      const d = day(planMonth ?? t.slice(0, 8) + "01");
      if (k === "shiftMonth") d.setUTCMonth(d.getUTCMonth() + i);
      planMonth = k === "earlier" ? id.slice(0, 8) + "01" : i ? iso(d) : null;
    }
    const offset = $("#calendar").getBoundingClientRect().top;
    render();
    window.scrollBy(0, $("#calendar").getBoundingClientRect().top - offset);
    return;
  }
  if (k === "page") {
    opsMonth = null;
    planMonth = selectedDay = null;
    page = i;
    render();
    return window.scrollTo(0, 0);
  }
  if (k === "details") {
    const a = s.accounts[i];
    const payment = nextPayment(a, t);
    const periodInfo =
      payment && payoutBasis(a) === "cycle" && scheduled(a, payment.date)
        ? "<br>Расчётный период · " +
          diff(payment.date, cycleStart(a, payment.date)) +
          " дн."
        : "";
    return show(
      a.label,
      `<h1>${rub(a.balance)}</h1><p>${a.type === "plain" ? "Обычный счёт" : a.rate + "% годовых · выплата " + (a.period === "daily" ? "ежедневно" : (a.payDay ?? 1) + "-го числа · " + (payoutBasis(a) === "full" ? "1/12 годовой ставки" : payoutBasis(a) === "cycle" ? "полный период по дням" : "по дням")) + (payment ? "<br>Ближайшая выплата при текущем остатке<br>" + full(payment.date) + " · <strong>" + rub(payment.value) + "</strong>" + periodInfo : "<br>Вклад завершён")}</p>
 ${a.end ? `<p>Снятие с ${full(a.end)}. ${a.rule === "none" ? "Без пополнения" : "Пополнение " + (a.rule === "once" ? "раз в месяц" : a.rule === "days" ? "первые " + a.days + " дн." : "без ограничений") + ". " + restriction(a, t)}</p>` : ""}
 ${btn("editAccount", "Название и порядок", "", i)} ${payment && a.period === "month" ? btn("reschedule", "Изменить дату выплаты", "primary", i) + " " + btn("schedule", "Условия выплаты", "", i) : ""} ${btn("adjust", "Скорректировать", a.period === "month" ? "" : "primary", i)} ${a.rate != null ? btn("rate", "Изменить ставку", "", i) : ""}`,
    );
  }
  if (k in kinds) {
    if (!s.accounts.length && ["income", "expense", "loan"].includes(k))
      return toast("Сначала добавьте счёт");
    if (k === "transfer" && s.accounts.length < 2)
      return toast("Добавьте второй счёт");
    return form(k, id);
  }
  if (k === "confirm" || k === "undoConfirm") {
    const [index, date] = id.split(",");
    const p = s.plans[+index];
    if (k === "undoConfirm") {
      const event = s.events.find(
        (e) => e.planIndex === +index && e.planDate === date,
      );
      if (
        event &&
        confirm(
          "Отменить подтверждение «" +
            p.label +
            "»? " +
            (event.value > 0
              ? "Баланс уменьшится на "
              : "Баланс увеличится на ") +
            rub(Math.abs(event.value)) +
            ". Операция вернётся в план на " +
            full(date) +
            ".",
        )
      )
        sync({ kind: k, index: +index, date });
      return;
    }
    show(
      p.kind === "income"
        ? "Подтвердить доход"
        : p.kind === "loan"
          ? "Подтвердить платёж"
          : "Подтвердить расход",
      `<p>${esc(p.label)} · ${esc(s.accounts[p.id].label)}<br>План на ${full(date)} · ${rub(p.amount)}</p>
      <form data-kind="confirm" data-index="${index}" data-date="${date}">
      ${input("amount", "Фактическая сумма, ₽", "number", (p.amount / 100).toFixed(2), 'min="0.01" step="0.01" inputmode="decimal"')}
      <small>Дата проведения · ${full(t)}. Сумма в плане сохранится.</small>
      <button class="primary">Провести сегодня</button></form>`,
    );
    $("dialog input").select();
    return;
  }
  if (["skip", "stop", "remove"].includes(k)) {
    const [index, date] = id.split(",");
    if (
      confirm(
        k === "remove"
          ? "Удалить цель?"
          : k === "stop"
            ? "Остановить серию?"
            : "Пропустить операцию?",
      )
    )
      sync({ kind: k, index: +index, date });
    return;
  }
  if (k === "back" || k === "next") {
    week += k === "back" ? -1 : 1;
    return render();
  }
  if (k === "fit") fitRange = !fitRange;
  if (k === "today") fitRange = false;
  if (k === "unit") {
    unit = i;
    count = [30, 84, 365][i];
    start = add(t, -Math.floor(count / 2));
  }
  if (k === "today") current();
  if (k === "prev" || k === "forward")
    return move((k === "prev" ? -1 : 1) * count);
  if (k === "minus" || k === "plus") return zoom(k === "minus" ? 1.5 : 2 / 3);
  chart();
};
window.onresize = () => {
  if ($("#chart")) chart();
};
sync();
setInterval(() => {
  if (!demo && s && !document.hidden && !modal.open) sync();
}, 15000);
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js");
