/**
 * Навык Алисы «Котёл на стройке» — serverless-функция для Vercel.
 *
 * Развёртывание: файл кладётся в репозиторий как api/webhook.js, проект
 * импортируется в Vercel из GitHub. Адрес навыка:
 *   https://<проект>.vercel.app/api/webhook
 *
 * Данные берутся из heater-state.json, который бот публикует каждые 10 минут
 * (тот же источник, что у навыка для Яндекс.Облака).
 */

const STATE_URL =
  'https://raw.githubusercontent.com/gregs51680-glitch/ap-storozh-updates/main/heater-state.json';

let cache = { at: 0, state: null };

async function fetchState() {
  const now = Date.now();
  if (cache.state && now - cache.at < 240000) return cache.state;
  const resp = await fetch(STATE_URL, { headers: { 'User-Agent': 'alice-boiler' } });
  if (!resp.ok) throw new Error('state ' + resp.status);
  const state = await resp.json();
  cache = { at: now, state };
  return state;
}

function plural(n, one, two, five) {
  n = Math.abs(Math.trunc(n));
  const n10 = n % 10;
  const n100 = n % 100;
  if (n100 >= 11 && n100 <= 14) return five;
  if (n10 === 1) return one;
  if (n10 >= 2 && n10 <= 4) return two;
  return five;
}

function fmtMinutes(mins, acc) {
  mins = Math.trunc(mins || 0);
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const parts = [];
  if (h) parts.push(h + ' ' + plural(h, 'час', 'часа', 'часов'));
  // после слова «работал» — винительный падеж: «1 минуту», но «1 час»
  if (m) parts.push(m + ' ' + plural(m, acc ? 'минуту' : 'минута', 'минуты', 'минут'));
  return parts.length ? parts.join(', ') : 'меньше минуты';
}

function fmtM3(v) {
  if (v === null || v === undefined) return null;
  if (Math.abs(v - Math.round(v)) < 1e-9) {
    const n = Math.round(v);
    return n + ' ' + plural(n, 'кубометр', 'кубометра', 'кубометров');
  }
  return (Math.round(v * 10) / 10).toFixed(1) + ' кубометров';
}

function fmtMoney(v) {
  if (v === null || v === undefined) return null;
  if (v < 1) return Math.round(v * 100) + ' копеек';
  const n = Math.round(v);
  return n + ' ' + plural(n, 'рубль', 'рубля', 'рублей');
}

/** Родительный падеж для «около …»: «около 3 рублей», «около 21 рубля». */
function fmtMoneyGen(v) {
  if (v === null || v === undefined) return null;
  if (v < 1) return Math.round(v * 100) + ' копеек';
  const n = Math.round(v);
  return n + ' ' + plural(n, 'рубля', 'рублей', 'рублей');
}

/** Тариф с правильным словом: «6 рублей», «0.602 рубля», «1 рубль». */
function fmtTariff(v) {
  if (v === null || v === undefined || v === '') return 'неизвестен';
  const whole = Math.round(v) === v;
  const s = whole ? String(Math.round(v)) : String(Math.round(v * 1000) / 1000);
  if (!whole) return s + ' рубля';
  return s + ' ' + plural(Math.round(v), 'рубль', 'рубля', 'рублей');
}

function fmtTemp(v) {
  if (v === null || v === undefined) return 'нет данных';
  return (Math.round(v * 10) / 10).toFixed(1) + ' градуса';
}

function boilerState(boiler) {
  if (!boiler || !boiler.name) return 'Данных по котлу нет.';
  return boiler.burning
    ? 'Сейчас котёл в работе, просит тепла'
    : 'Сейчас котёл не работает, тепло не просит';
}

function gasText(gas, which) {
  const d = (gas || {})[which] || {};
  if (d.m3 === null || d.m3 === undefined) return null;
  let text = fmtM3(d.m3);
  const money = fmtMoneyGen(d.rub);
  if (money) text += ', около ' + money;
  return text;
}

function build(state, command) {
  const boiler = state.boiler || {};
  const gas = state.gas || {};
  const temp = state.temperature || {};
  const heater = state.heater || {};
  const priceGas = gas.price_per_m3;
  const tariffEl = heater.tariff;

  if (/обогревател|розетк|электро/.test(command)) {
    const day = heater.today || {};
    const modes = { auto: 'авто', on: 'включён вручную', off: 'выключен вручную' };
    const autos = { full: 'круглосуточно', night: 'только ночью', off: 'выключен' };
    let mode = modes[heater.mode] || 'авто';
    if (heater.mode === 'auto' && autos[heater.auto_mode]) mode = 'авто, ' + autos[heater.auto_mode];
    return 'Обогреватель: ' + mode + ', розетка ' + (heater.socket_on ? 'включена' : 'выключена') +
      '. Сегодня работал ' + fmtMinutes(day.minutes || 0, true) + ', это примерно ' + (day.kwh || 0) +
      ' киловатт-часа и ' + fmtMoney(day.cost_rub) + ' по тарифу ' + fmtTariff(tariffEl) + ' за киловатт-час.';
  }

  if (/газ|куб|топлив|счётчик|счетчик/.test(command)) {
    const today = gasText(gas, 'today');
    const yesterday = gasText(gas, 'yesterday');
    const parts = [];
    if (today) parts.push('Сегодня газа: ' + today + '.');
    if (yesterday) parts.push('Вчера — ' + yesterday + '.');
    if (!parts.length) {
      return 'Показаний газового счётчика за эти сутки нет, посчитать не могу. Пришлите фото счётчика боту.';
    }
    if (priceGas) parts.push('Тариф газа ' + fmtTariff(priceGas) + ' за кубометр.');
    return parts.join(' ');
  }

  if (/сколько работал|время работы|наработал|работал|горел|топил/.test(command)) {
    const m = boiler.minutes_today || 0;
    const today = m ? 'Сегодня котёл работал ' + fmtMinutes(m, true) : 'Сегодня котёл ещё не работал';
    return boilerState(boiler) + '. ' + today + '. Вчера — ' + fmtMinutes(boiler.minutes_yesterday || 0, true) + '.';
  }

  if (/температура|градус|тепло|холодно/.test(command)) {
    return 'На стройке ' + fmtTemp(temp.room) + ', на улице ' + fmtTemp(temp.outdoor) + '.';
  }

  if (/тариф|цена|ставка/.test(command)) {
    const parts = [];
    if (priceGas) parts.push('Газ: ' + fmtTariff(priceGas) + ' за кубометр');
    parts.push('электричество: ' + fmtTariff(tariffEl) + ' за киловатт-час');
    return parts.join(', ') + '.';
  }

  if (/помощь|справка|что умеешь|команды/.test(command)) {
    return 'Спросите: как котёл, сколько газа, сколько работал, температура, обогреватель или тариф.';
  }

  let text = boilerState(boiler) + '.';
  const m = boiler.minutes_today || 0;
  text += m ? ' Сегодня работал ' + fmtMinutes(m, true) + '.' : ' Сегодня ещё не работал.';
  const gasToday = gasText(gas, 'today');
  if (gasToday) text += ' За сегодня газа: ' + gasToday + '.';
  return text;
}

module.exports = async (req, res) => {
  if (req.method === 'GET') {
    res.status(200).json({ status: 'ok' });
    return;
  }
  let event = req.body;
  if (typeof event === 'string') {
    try { event = JSON.parse(event); } catch (e) { event = {}; }
  }
  event = event || {};
  const request = event.request || {};
  const session = event.session || {};
  const command = String(request.command || request.original_utterance || '').trim().toLowerCase();

  // Служебный пинг платформы: ответ сразу, без обращений к данным.
  if (String(request.original_utterance || '').trim().toLowerCase() === 'ping') {
    res.status(200).json({
      version: event.version || '1.0',
      session,
      response: { text: '1', tts: '', end_session: false },
    });
    return;
  }

  let text;
  try {
    if (!command) {
      text = 'Привет! Это навык «Котёл на стройке». Спросите: как котёл, сколько газа, ' +
        'сколько работал или температура.';
    } else {
      text = build(await fetchState(), command);
    }
  } catch (err) {
    text = 'Не получилось получить данные с площадки. Попробуйте ещё раз через пару минут.';
  }

  res.status(200).json({
    version: event.version || '1.0',
    session,
    response: { text, tts: text, end_session: false },
  });
};
