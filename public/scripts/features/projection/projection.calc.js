import { state, parsePeriodKey, sortPeriodKeys, canonicalizePlatformKey } from "../../core/state.js";
import { ALL_MONTHS } from "../../core/constants.js";
import { calcTotals, getLoggedDays, getMonthDays } from "../sales/sales.calc.js";

export const PROJECTION_HISTORY_LIMIT = 6;
const DAY_MS = 86400000;
const HISTORY_DECAY = 0.75;

function calendarDay(date) {
  // Datas de calendário, sem diferenças de duração causadas pelo horário de verão.
  return Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / DAY_MS;
}

function monthDates(month) {
  const period = parsePeriodKey(month);
  const index = ALL_MONTHS.indexOf(period.month);
  return { year: period.year, index, start: new Date(period.year, index, 1), next: new Date(period.year, index + 1, 1) };
}

function dateKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export function getProjectionHistoryPeriods(month, periods = Object.keys(state.db)) {
  const start = calendarDay(monthDates(month).start);
  return sortPeriodKeys([...new Set(periods)])
    .filter(key => calendarDay(monthDates(key).start) < start)
    .slice(-PROJECTION_HISTORY_LIMIT);
}

export function getReturnClosingDays(platform) {
  const keys = [platform.key, platform.name].map(canonicalizePlatformKey);
  return keys.some(key => ["mercado-livre", "shopee"].some(name => key === name || key.startsWith(`${name}-`))) ? 9 : 0;
}

function closingDates(month, graceDays) {
  const { year, index } = monthDates(month);
  return { closing: new Date(year, index + 1, graceDays), closedFrom: new Date(year, index + 1, graceDays + 1) };
}

function lastRecordedDay(month, stateData) {
  const length = getMonthDays(month);
  return (stateData.db[month]?.days || []).reduce((last, day) => {
    const number = Number(String(day.d || "").split("/")[0]);
    return Number.isInteger(number) && number > 0 && number <= length ? Math.max(last, number) : last;
  }, 0);
}

function weightedDailyAverage(history, key, field) {
  let total = 0;
  let weights = 0;
  history.forEach((item, index) => {
    const weight = HISTORY_DECAY ** index;
    total += Number(item.totals[field][key] || 0) / getMonthDays(item.month) * weight;
    weights += weight;
  });
  return weights ? total / weights : 0;
}

function weightedReturnRate(history, key) {
  let sales = 0;
  let returns = 0;
  history.forEach((item, index) => {
    const weight = HISTORY_DECAY ** index;
    sales += item.totals.sales[key] * weight;
    returns += Number(item.totals.ret[key] || 0) * weight;
  });
  return sales > 0 ? returns / sales : null;
}

/**
 * Estimativa, sem alterar os lançamentos. Os totais dos meses anteriores são
 * considerados completos após o fechamento de cada plataforma. Não há datas de
 * recebimento/snapshots de devoluções: a reserva restante usa uma distribuição
 * uniforme na janela, não uma curva de atraso aprendida ou reatribuição de datas.
 */
export function computeProjection(month, stateData = state, { now = new Date() } = {}) {
  const totals = calcTotals(month, {}, stateData) || { sales: {}, ret: {}, gross: 0, totalRet: 0, net: 0, orders: 0, ordersByPlatform: {} };
  const dates = monthDates(month);
  const today = calendarDay(now);
  const monthDays = getMonthDays(month);
  const salesClosed = today >= calendarDay(dates.next);
  const lastLoggedDay = lastRecordedDay(month, stateData);
  const elapsedDays = salesClosed ? monthDays : lastLoggedDay;
  const daysLeft = Math.max(0, monthDays - elapsedDays);
  const currentWeight = elapsedDays / monthDays;
  const history = getProjectionHistoryPeriods(month, Object.keys(stateData.db))
    .reverse()
    .filter(key => calendarDay(monthDates(key).next) <= today)
    .map(key => ({ month: key, totals: calcTotals(key, {}, stateData) }))
    .filter(item => item.totals);

  const platforms = stateData.platforms.map(platform => {
    const key = platform.key;
    const realizedGross = Number(totals.sales[key] || 0);
    const realizedOrders = Number(totals.ordersByPlatform[key] || 0);
    const realizedReturns = Number(totals.ret[key] || 0);
    const salesHistory = history.filter(item => item.totals.sales[key] > 0);
    const historicalDailyAverage = weightedDailyAverage(salesHistory, key, "sales");
    const historicalOrdersAverage = weightedDailyAverage(salesHistory, key, "ordersByPlatform");
    const dailyAverage = elapsedDays > 0 ? realizedGross / elapsedDays : 0;
    const ordersAverage = elapsedDays > 0 ? realizedOrders / elapsedDays : 0;
    const salesPace = salesHistory.length ? dailyAverage * currentWeight + historicalDailyAverage * (1 - currentWeight) : dailyAverage;
    const ordersPace = salesHistory.length ? ordersAverage * currentWeight + historicalOrdersAverage * (1 - currentWeight) : ordersAverage;
    // Arquivar um canal preserva seus valores, mas não prevê novas vendas nele.
    const projectedGross = realizedGross + (platform.archived ? 0 : salesPace * daysLeft);
    const projectedOrders = realizedOrders + (platform.archived ? 0 : ordersPace * daysLeft);

    const graceDays = getReturnClosingDays(platform);
    const { closing, closedFrom } = closingDates(month, graceDays);
    const returnsClosed = today >= calendarDay(closedFrom);
    const returnHistory = salesHistory.filter(item => today >= calendarDay(closingDates(item.month, graceDays).closedFrom));
    const historicalReturnRate = weightedReturnRate(returnHistory, key);
    const windowDays = monthDays + graceDays;
    // No mês seguinte, o dia atual ainda está aberto (inclusive o dia 9).
    // Dentro do mês, o último lançamento é o corte, não a quantidade de dias com vendas.
    const returnElapsedDays = salesClosed
      ? Math.min(windowDays, Math.max(0, today - calendarDay(dates.start)))
      : lastLoggedDay || (realizedReturns > 0 ? Math.min(monthDays, Math.max(0, today - calendarDay(dates.start) + 1)) : 0);
    const returnProgress = returnElapsedDays / windowDays;
    let projectedReturns = realizedReturns;
    if (!returnsClosed) {
      if (historicalReturnRate !== null) {
        // A taxa histórica já inclui o fechamento. Não multiplicar novamente por
        // (dias do mês + 9) / dias do mês: isso cobraria a janela duas vezes.
        projectedReturns += projectedGross * historicalReturnRate * (1 - returnProgress);
      } else if (returnProgress > 0) {
        projectedReturns = realizedReturns / returnProgress;
      }
    }
    const pendingReturns = Math.max(0, projectedReturns - realizedReturns);
    const remainingWindow = windowDays - returnElapsedDays;
    const lateWindowReturns = graceDays && remainingWindow > 0
      ? pendingReturns * Math.min(graceDays, remainingWindow) / remainingWindow : 0;

    return {
      key, realizedGross, realizedOrders, realizedReturns, dailyAverage,
      projectedGross, projectedOrders, projectedReturns,
      projectedNet: projectedGross - projectedReturns,
      pendingReturns, lateWindowReturns, historicalDailyAverage, historicalReturnRate,
      salesHistoryMonths: salesHistory.map(item => item.month),
      returnHistoryMonths: returnHistory.map(item => item.month),
      graceDays, closingDate: dateKey(closing), returnsClosed,
      returnDaysLeft: Math.max(0, calendarDay(closedFrom) - today)
    };
  });

  const sum = field => platforms.reduce((total, platform) => total + platform[field], 0);
  const projectedGross = sum("projectedGross");
  const projectedReturns = sum("projectedReturns");
  const relevant = platforms.filter(item => item.projectedGross > 0 || item.projectedReturns > 0);
  const graceDays = Math.max(0, ...relevant.map(item => item.graceDays));
  return {
    totals, platforms, monthDays, lastLoggedDay, elapsedDays, daysLeft, salesClosed,
    loggedDays: getLoggedDays(month, stateData),
    salesDailyAverage: elapsedDays > 0 ? totals.gross / elapsedDays : 0,
    ordersDailyAverage: elapsedDays > 0 ? totals.orders / elapsedDays : 0,
    projectedGross, projectedReturns, projectedOrders: sum("projectedOrders"),
    projectedNet: projectedGross - projectedReturns,
    projectedReturnRate: projectedGross > 0 ? projectedReturns / projectedGross * 100 : 0,
    pendingReturns: sum("pendingReturns"), lateWindowReturns: sum("lateWindowReturns"),
    historyMonths: sortPeriodKeys([...new Set(platforms.flatMap(item => item.salesHistoryMonths))]),
    graceDays, closingDate: dateKey(closingDates(month, graceDays).closing),
    chartAnchorDay: salesClosed ? monthDays + Math.min(graceDays, Math.max(0, today - calendarDay(dates.next))) : lastLoggedDay
  };
}
