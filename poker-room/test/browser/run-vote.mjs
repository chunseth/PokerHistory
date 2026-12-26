import assert from 'node:assert/strict';
import { chromium } from 'playwright-core';
import { io } from 'socket.io-client';

const base = process.env.BASE || 'http://localhost:3002';
const browser = await chromium.launch({ executablePath: process.env.CHROME || '/usr/bin/google-chrome' });
const peer = io(base);
const emit = (event, data) => new Promise((resolve) => peer.emit(event, data, resolve));
try {
  const page = await browser.newPage({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });
  page.setDefaultTimeout(4000);
  await page.route('https://fonts.**/*', (route) => route.abort());
  const token = 'host-browser-vote-011234567';
  await page.addInitScript((token) => {
    localStorage.setItem('felt.token', token);
    localStorage.setItem('felt.rulesSeen', '["nlh"]');
    localStorage.setItem('felt.coach.picker', '1');
    Object.defineProperty(navigator, 'share', { value: async ({url}) => { window.shared = url; } });
  }, token);
  await page.goto(base);
  const button = (name) => page.getByRole('button', { name, exact: true });
  await button('Ask players').tap();
  assert.equal(await button('Ask players').getAttribute('aria-pressed'), 'true');
  await page.getByPlaceholder('e.g. Seth').fill('Host');
  await page.getByText('Approve players', { exact: true }).tap();

  await button('Create table').tap();
  await page.waitForURL('**/r/*');
  const id = new URL(page.url()).pathname.split('/').pop();
  await page.locator('.felt').waitFor();
  assert.equal(await page.evaluate(() => window.scrollY), 0);
  assert.equal(await page.locator('.room-head').count(), 0);
  const cdp = await page.context().newCDPSession(page);
  for (const top of [0, 47, 68]) {
    await cdp.send('Emulation.setSafeAreaInsetsOverride', { insets: { top, bottom: 34 } });
    assert.equal((await page.locator('.table-tools').boundingBox()).y, Math.max(60, top));
    const share = await button('Share').boundingBox();
    assert.ok(share.y + share.height <= page.viewportSize().height - 34);
  }
  await page.locator('.can-sit').first().tap();
  const field = page.getByPlaceholder('e.g. Seth');
  assert.equal(await field.evaluate((el) => document.activeElement === el), false);
  assert.ok(await field.evaluate((el) => parseFloat(getComputedStyle(el).fontSize) >= 16));
  await field.tap();
  await field.selectText();
  await page.keyboard.type('Ada');
  assert.equal(await field.inputValue(), 'Ada');
  await button('Sit down').tap();
  await page.locator('.game-select').tap();
  await page.locator('.game-picker .pill').filter({hasText: /^PLO$/}).tap();
  await page.waitForFunction(() => localStorage.getItem('felt.game') === 'plo');
  await button('Done').tap();
  await page.reload();
  await page.locator('.game-select').filter({hasText:'PLO'}).tap();
  await page.locator('.game-picker .pill').filter({hasText: /^NLH$/}).tap();
  await page.waitForFunction(() => localStorage.getItem('felt.game') === 'nlh');
  await button('Done').tap();
  await button('Share').tap();
  assert.equal(await page.evaluate(() => window.shared), page.url());
  console.log('PASS mobile focus, seat, share');
  let state;
  peer.on('state', (next) => { state = next; });
  await emit('join', { roomId: id, name: 'Bob', token: 'second-player-vote-0123456', rulesSeen: ['nlh'] });
  await emit('requestSeat', { name: 'Bob', seat: 3, buyIn: 200 });
  await button('Deal').tap();
  await page.waitForSelector('.act-btn');
  const before = await page.locator('.felt').boundingBox();
  await page.locator('.buttons .raise').tap();
  await page.locator('.raise-panel').waitFor();
  assert.deepEqual(await page.locator('.felt').boundingBox(), before);
  await button('Close').tap();
  assert.deepEqual(await page.locator('.felt').boundingBox(), before);
  await page.locator('.buttons .raise').tap();
  await page.locator('.pill').filter({ hasText: 'All in' }).tap();
  await page.locator('.confirm').tap();
  const waitFor = async (check) => {
    for (let i = 0; i < 100; i++) {
      if (check()) return;
      await new Promise((resolve) => setTimeout(resolve, 30));
    }
    throw new Error('Server did not reach expected hand state');
  };
  await waitFor(() => state?.legal?.canCall || state?.hand?.toAct === 3);
  await emit('act', { action: 'call' });
  await page.locator('.run-vote').waitFor();
  await waitFor(() => state.runVote);
  await emit('runVote', { number: state.runVote.number, yes: true });
  await button('Yes').tap();
  await waitFor(() => state.hand.ended);
  assert.equal(state.hand.boards.length, 2);
  console.log('PASS safe area, Deal and two-player unanimous vote');
} finally {
  peer.close();
  await browser.close();
}
