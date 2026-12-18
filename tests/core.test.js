'use strict'

const test = require('node:test')
const assert = require('node:assert/strict')

globalThis.GM_getValue = (_key, defaultValue) => defaultValue
globalThis.GM_setValue = () => {}

const {
  STATE,
  calcPortfolio,
  isToggleShortcut,
  clampToViewport,
  getChangeColor,
  parseCmbQuote,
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
})
