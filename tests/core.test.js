'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

globalThis.GM_getValue = (_key, defaultValue) => defaultValue
globalThis.GM_setValue = () => {}

const notifications = []
globalThis.GM_notification = (options) => notifications.push(options)

const {
  CONFIG,
  STATE,
  calcPortfolio,
  checkPriceAlerts,
  clampNumber,
  finiteOrNull,
  isValidPrice,
  loadHoldings,
  loadAlerts,
  fetchBasePrice,
  isToggleShortcut,
  clampToViewport,
  getChangeColor,
  parseCmbQuote,
  parseJdQuote,
  parseHuimiaoQuote,
  formatUpdateTime,
  latestQuoteTime,
} = require('../GoldAccumulationRealTimeMonitor.js')

test('Alt+G 快捷键大小写兼容并排除组合键', () => {
  assert.equal(isToggleShortcut({ altKey: true, key: 'g' }), true)
  assert.equal(isToggleShortcut({ altKey: true, key: 'G' }), true)
  assert.equal(isToggleShortcut({ altKey: true, ctrlKey: true, key: 'g' }), false)
  assert.equal(isToggleShortcut({ altKey: true, metaKey: true, key: 'G' }), false)
})

test('拖拽位置被限制在视口内', () => {
  assert.equal(clampToViewport(-20, 100, 500), 0)
  assert.equal(clampToViewport(450, 100, 500), 400)
  assert.equal(clampToViewport(200, 100, 500), 200)
  assert.equal(clampToViewport(999, 600, 500), 0)
})

test('涨跌颜色统一使用 CSS 变量', () => {
  assert.equal(getChangeColor(1), 'var(--gm-up)')
  assert.equal(getChangeColor(-1), 'var(--gm-down)')
  assert.equal(getChangeColor(0), 'var(--gm-text-3)')
  assert.equal(getChangeColor(null), 'var(--gm-text-3)')
})

test('招商报价拒绝异常价格与涨跌值', () => {
  const quote = parseCmbQuote({
    body: {
      time: '2026-12-18 15:30:00',
      data: [{ variety: 'Au99.99', curPrice: '780.5', upDown: '5.2' }],
    },
  })
  assert.equal(quote.price, 780.5)
  assert.equal(quote.change, 5.2)
  assert.equal(quote.update_time, '2026-12-18 15:30:00')
  assert.equal(quote.change_pct, 0.67)

  assert.throws(
    () => parseCmbQuote({ body: { data: [{ variety: 'Au99.99', curPrice: 'abc', upDown: '1' }] } }),
    /招商价格异常/
  )
  assert.throws(
    () => parseCmbQuote({ body: { data: [{ variety: 'Au99.99', curPrice: '780.5', upDown: 'NaN' }] } }),
    /招商涨跌数据异常/
  )
  assert.throws(
    () => parseCmbQuote({ body: { data: [{ variety: 'Au99.99', curPrice: '780.5', upDown: '900' }] } }),
    /招商涨跌数据异常/
  )
  assert.throws(
    () => parseCmbQuote({ body: { data: [{ variety: 'Au99.99', curPrice: '20000', upDown: '1' }] } }),
    /招商价格异常/
  )
})

test('行情时间戳可解析且状态栏取最新值', () => {
  const now = new Date('2026-12-18T12:00:00').getTime()
  assert.equal(formatUpdateTime('2026-12-18 10:11:12', now).includes('10:11:12'), true)
  assert.equal(formatUpdateTime('10:11', now).includes('10:11:00'), true)
  assert.equal(formatUpdateTime('--', now), '--')

  STATE.prices = {
    ms: { price: 780, change: 1, update_time: '2026-12-18 10:11:12' },
    jd: { price: 781, change: 1, update_time: '2026-12-18 11:22:33' },
    boc: { price: 782, change: null, update_time: '--' },
  }
  assert.equal(formatUpdateTime(latestQuoteTime(), now).includes('11:22:33'), true)
})

test('持仓计算区分无涨跌数据与有涨跌数据', () => {
  STATE.holdings = { ms: { g: 10, c: 700 } }
  STATE.prices = { ms: { price: 800, change: null, change_pct: null } }

  const noChange = calcPortfolio('ms')
  assert.equal(noChange.hasChange, false)
  assert.equal(noChange.change, null)
  assert.equal(noChange.dailyProfit, null)
  assert.equal(noChange.profit, 1000)

  STATE.prices.ms.change = 5
  STATE.prices.ms.change_pct = 0.63
  const withChange = calcPortfolio('ms')
  assert.equal(withChange.hasChange, true)
  assert.equal(withChange.dailyProfit, 50)
  assert.equal(withChange.profit, 1000)

  delete STATE.prices.ms.change_pct
  assert.equal(calcPortfolio('ms').changePct, null)
})

test('缺失数值不会当作 0，配置值会被钳制到合法范围', () => {
  assert.equal(finiteOrNull(null), null)
  assert.equal(finiteOrNull(''), null)
  assert.equal(finiteOrNull('abc'), null)
  assert.equal(finiteOrNull('5.2'), 5.2)
  assert.equal(clampNumber(10, CONFIG.minRefresh, CONFIG.maxRefresh, CONFIG.minRefresh), CONFIG.minRefresh)
  assert.equal(clampNumber(999, CONFIG.minRefresh, CONFIG.maxRefresh, CONFIG.minRefresh), CONFIG.maxRefresh)
  assert.equal(clampNumber('abc', CONFIG.minCycleSeconds, CONFIG.maxCycleSeconds, CONFIG.defaultCycleSeconds), CONFIG.defaultCycleSeconds)
})

test('提醒只在未达标到达标时触发，缓存数据不触发', () => {
  notifications.length = 0
  STATE.alerts = [{ bankKey: 'ms', type: 'up', price: 800, enabled: true, lastTriggered: 0 }]
  STATE.prices = { ms: { price: 810, change: 1, cached: false } }

  checkPriceAlerts()
  assert.equal(notifications.length, 1)
  assert.equal(STATE.alerts[0].lastState, true)

  checkPriceAlerts()
  assert.equal(notifications.length, 1)

  notifications.length = 0
  STATE.alerts = [{ bankKey: 'ms', type: 'up', price: 800, enabled: true, lastState: false, lastTriggered: 0 }]
  STATE.prices.ms = { price: 810, change: 1, cached: true }
  checkPriceAlerts()
  assert.equal(notifications.length, 0)
  assert.equal(STATE.alerts[0].lastState, false)
})

test('价格回落后再次达标可重新提醒', () => {
  notifications.length = 0
  STATE.alerts = [{
    bankKey: 'ms',
    type: 'up',
    price: 800,
    enabled: true,
    lastState: false,
    lastTriggered: Date.now() - CONFIG.alertCooldown - 1000,
  }]
  STATE.prices = { ms: { price: 790, change: -1, cached: false } }

  checkPriceAlerts()
  assert.equal(notifications.length, 0)
  assert.equal(STATE.alerts[0].lastState, false)

  STATE.prices.ms.price = 810
  checkPriceAlerts()
  assert.equal(notifications.length, 1)
  assert.equal(STATE.alerts[0].lastState, true)
})

test('仅填克数时显示市值但不计算收益', () => {
  STATE.holdings = { ms: { g: 10, c: 0 } }
  STATE.prices = { ms: { price: 800, change: 1, change_pct: 0.1 } }

  const pf = calcPortfolio('ms')
  assert.equal(pf.hasCost, false)
  assert.equal(pf.marketValue, 8000)
  assert.equal(pf.profit, null)
  assert.equal(pf.profitPct, null)
  assert.equal(pf.dailyProfit, 10)
})

test('价格有效性统一校验正数与上限', () => {
  assert.equal(isValidPrice(780.5), true)
  assert.equal(isValidPrice(0), false)
  assert.equal(isValidPrice(-1), false)
  assert.equal(isValidPrice(CONFIG.maxGoldPrice + 1), false)
  assert.equal(isValidPrice('780.5'), false)
})

test('伦敦金缺失涨跌字段归一为 null', async () => {
  const original = globalThis.GM_xmlhttpRequest
  globalThis.GM_xmlhttpRequest = ({ onload }) => onload({
    responseText: JSON.stringify({
      code: 200,
      data: { price: '2380.5', change: '', change_pct: null, time: '2026-12-18 10:00:00' },
    }),
  })
  try {
    const data = await fetchBasePrice('gj')
    assert.equal(data.price, 2380.5)
    assert.equal(data.change, null)
    assert.equal(data.change_pct, null)
    assert.equal(data.update_time, '2026-12-18 10:00:00')
  } finally {
    globalThis.GM_xmlhttpRequest = original
  }
})

test('本地脏持仓与提醒数据会被清洗', () => {
  const original = globalThis.GM_getValue
  globalThis.GM_getValue = (key, fallback) => {
    if (key === 'holdings') return {
      ms: { g: '10.5', c: '700' },
      zs: { g: 'abc', c: '-3' },
      cib: { g: Infinity, c: NaN },
    }
    if (key === 'alerts') return [
      { bankKey: 'ms', type: 'up', price: '800', enabled: false, lastTriggered: 'x' },
      { bankKey: 'unknown', type: 'up', price: 100 },
      { bankKey: 'jd', type: 'sideways', price: 100 },
      { bankKey: 'gj', type: 'down', price: 0 },
      { bankKey: 'gj', type: 'down', price: '123.5', lastState: true },
    ]
    return fallback
  }
  try {
    const holdings = loadHoldings()
    assert.deepEqual(holdings.ms, { g: 10.5, c: 700 })
    assert.deepEqual(holdings.zs, { g: 0, c: 0 })
    assert.deepEqual(holdings.cib, { g: 0, c: 0 })

    const alerts = loadAlerts()
    assert.equal(alerts.length, 2)
    assert.equal(alerts[0].bankKey, 'ms')
    assert.equal(alerts[0].price, 800)
    assert.equal(alerts[0].enabled, false)
    assert.equal(alerts[0].lastTriggered, 0)
    assert.equal(alerts[1].bankKey, 'gj')
    assert.equal(alerts[1].lastState, true)
  } finally {
    globalThis.GM_getValue = original
  }
})

test('京东报价解析统一数值并保留缺失涨跌语义', () => {
  const quote = parseJdQuote({
    resultData: {
      data: {
        name: '测试金',
        lastPrice: '780.5',
        raise: '5.2',
        raisePercent: 0.0067,
        preClose: '775.3',
        tradeDateTime: '2026-12-18 15:00:00',
      },
    },
  }, 'CODE')
  assert.equal(quote.price, 780.5)
  assert.equal(quote.change, 5.2)
  assert.equal(quote.change_pct, 0.67)
  assert.equal(quote.prev_close, 775.3)
  assert.equal(quote.update_time, '2026-12-18 15:00:00')

  const noChange = parseJdQuote({ resultData: { data: { lastPrice: 780.5 } } }, 'CODE')
  assert.equal(noChange.change, null)
  assert.equal(noChange.change_pct, null)
  assert.throws(
    () => parseJdQuote({ resultData: { data: { lastPrice: 0 } } }, 'CODE'),
    /京东接口无有效价格/
  )
})

test('汇喵报价解析接受字符串数值且保持无涨跌语义', () => {
  const quote = parseHuimiaoQuote({ success: 1, sale_value: '782.4', purchase_value: '780.1' }, 'BOC')
  assert.equal(quote.price, 782.4)
  assert.equal(quote.change, null)
  assert.equal(quote.change_pct, null)
  assert.equal(quote.prev_close, 780.1)
  assert.throws(
    () => parseHuimiaoQuote({ success: false, error: '维护中' }, 'BOC'),
    /维护中/
  )
  assert.throws(
    () => parseHuimiaoQuote({ success: 1, sale_value: 'abc' }, 'BOC'),
    /汇喵接口无有效价格/
  )
})
