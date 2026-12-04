import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { pathToFileURL } from 'node:url';

// Local QA only: do not inherit an HTTP proxy for Chrome's loopback connection.
for (const key of ['HTTP_PROXY', 'HTTPS_PROXY', 'ALL_PROXY', 'http_proxy', 'https_proxy', 'all_proxy']) delete process.env[key];
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE
  ? pathToFileURL(process.env.PLAYWRIGHT_MODULE).href
  : '../.tmp/playwright-core/package/index.mjs');
const emulator = 'http://127.0.0.1:8085';
const project = 'demo-arden-qa';
const rules = await fs.readFile('firestore.rules', 'utf8');
async function setRules(content) {
  const response = await fetch(`${emulator}/emulator/v1/projects/${project}:securityRules`, {
    method: 'PUT', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ rules: { files: [{ name: 'firestore.rules', content }] } }),
  });
  assert.equal(response.status, 200, await response.text());
}
async function clearDatabase() {
  const response = await fetch(`${emulator}/emulator/v1/projects/${project}/databases/(default)/documents`, { method: 'DELETE' });
  assert.equal(response.status, 200);
}
const browser = await chromium.connectOverCDP('http://127.0.0.1:9334');
const context = await browser.newContext({ locale: 'vi-VN', timezoneId: 'Asia/Ho_Chi_Minh' });
const page = await context.newPage();
page.on('pageerror', (error) => console.error('PAGE:', error.message));
// Ensure test documents can never reach a real Firebase endpoint.
await context.route(/https:\/\/.*(?:googleapis|firebaseio)\.com\//, (route) => route.abort());
try {
  await setRules(rules);
  await clearDatabase();
  await page.goto('http://127.0.0.1:3001/tests/financial-workflow.html');
  await page.waitForFunction(() => Boolean(window.qa));
  await page.evaluate(() => window.qa.seed());
  assert.equal(await page.evaluate(() => window.qa.deposit()), 7500000);
  await page.evaluate(() => window.qa.delivery());
  assert.deepEqual(await page.evaluate(() => window.qa.settle()), { paid: 18000000, debt: 0, receipts: 2 });
  assert.equal(await page.evaluate(() => window.qa.deposit()), 18000000);
  console.log('PASS deposit 7.5m -> deliver 120 on 18/12 -> collect 10.5m -> debt 0; duplicate retry adds no money');

  await page.evaluate(() => window.qa.mountReceipt());
  await page.getByRole('button', { name: 'In phiếu thu', exact: true }).waitFor();
  await page.evaluate(() => { window.print = () => { window.qaPrintCalled = true; }; });
  await page.getByRole('button', { name: 'In phiếu thu', exact: true }).click();
  assert.equal(await page.evaluate(() => window.qaPrintCalled), true);
  await page.emulateMedia({ media: 'print' });
  assert.equal(await page.locator('.ledger-print-container').evaluate((node) => getComputedStyle(node).maxHeight), 'none');
  const printSession = await context.newCDPSession(page);
  const pdf = await printSession.send('Page.printToPDF', { printBackground: true });
  assert.ok(Buffer.from(pdf.data, 'base64').length > 1000);
  await fs.writeFile('.tmp/qa-receipt.pdf', Buffer.from(pdf.data, 'base64'));
  await page.emulateMedia({ media: 'screen' });
  console.log('PASS saved receipt renders with print action and exports through Chrome');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-DENIED'));
  const deniedLockRules = rules.replace(/match \/payment_idempotency\/\{idempotencyKey\} \{[\s\S]*?\n    \}/, '');
  await setRules(deniedLockRules);
  assert.equal(await page.evaluate(() => window.qa.deposit('QA-DENIED-LOCK')), 7500000);
  await page.evaluate(() => window.qa.delivery());
  assert.deepEqual(await page.evaluate(() => window.qa.settle()), { paid: 18000000, debt: 0, receipts: 2 });
  await setRules(rules);
  await page.evaluate(() => window.qa.verifyNoLocks());
  console.log('PASS deposit, delivery and settlement succeed without lock permissions or lock records');
  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-DENIED-PAYMENT'));

  const deniedPaymentRules = rules.replace(/match \/payments\/\{paymentId\} \{[\s\S]*?\n    \}/, 'match /payments/{paymentId} { allow read: if true; allow write: if false; }');
  await setRules(deniedPaymentRules);
  await assert.rejects(page.evaluate(() => window.qa.deposit('QA-DENIED-PAYMENT')), /quy tắc Firestore/);
  await setRules(rules);
  await page.evaluate(() => window.qa.verifyNoMoney('QA-DENIED-PAYMENT'));
  assert.equal(await page.evaluate(() => window.qa.deposit('QA-DENIED-PAYMENT')), 7500000);
  console.log('PASS rejected receipt rolls back debt, advance and key; same-key retry succeeds');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-CONCURRENT'));
  await page.evaluate(() => window.qa.concurrent());
  assert.equal((await page.evaluate(() => window.qa.counts())).payments, 1);
  console.log('PASS concurrent same-key receipts create exactly one payment');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-STALE'));
  await page.evaluate(() => window.qa.stale());
  console.log('PASS stale financial values cannot overwrite a newer server balance');

  await clearDatabase();
  await page.evaluate(() => window.qa.mountOrderForm());
  await page.getByPlaceholder('VD: Áo sơ mi KATE dài tay, Quần tây 1 ly...').fill('Áo QA');
  await page.getByRole('button', { name: 'Lưu Đơn Hàng', exact: true }).click();
  await page.getByRole('button', { name: 'Thử lại khoản cọc', exact: true }).waitFor();
  assert.equal(await page.getByRole('button', { name: 'Lưu Đơn Hàng', exact: true }).isDisabled(), true);
  await page.getByRole('button', { name: 'Thử lại khoản cọc', exact: true }).click();
  await page.waitForFunction(() => window.qa.formStatus().closed);
  assert.deepEqual(await page.evaluate(() => window.qa.formStatus()), { submitCalls: 1, retryCalls: 1, closed: true });
  console.log('PASS form shows saved-order/pending-deposit state and retries money without recreating order');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-DATE'));
  await page.evaluate(() => window.qa.deposit('QA-DATE-DEPOSIT'));
  await page.evaluate(() => window.qa.mountDeliveryForm());
  await page.locator('input[type=date]').fill('2026-12-18');
  await page.getByRole('button', { name: 'Giao đủ SL còn thiếu', exact: true }).click();
  assert.equal(await page.locator('input[type=date]').inputValue(), '2026-12-18');
  await page.getByRole('button', { name: 'Xác Nhận Lập Phiếu Giao Hàng', exact: true }).click();
  await page.waitForFunction(() => Boolean(window.qa.savedDelivery()));
  const saved = await page.evaluate(() => window.qa.savedDelivery());
  assert.equal(saved.deliveryDate, '2026-12-18');
  assert.equal(saved.totalQty, 120);
  assert.equal(saved.remainingDebt, 10500000);
  console.log('PASS actual date input 18/12/2026 -> submitted payload -> stored delivery date unchanged');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-OVERDELIVERY', 100));
  await page.evaluate(() => window.qa.deposit());
  await page.evaluate(() => window.qa.delivery());
  const deniedAllocationRules = rules.replace(/match \/payment_allocations\/\{allocationId\} \{[\s\S]*?\n    \}/, 'match /payment_allocations/{allocationId} { allow read: if true; allow write: if false; }');
  await setRules(deniedAllocationRules);
  await assert.rejects(page.evaluate(() => window.qa.settle()), /quy tắc Firestore/);
  await setRules(rules);
  await page.evaluate(() => window.qa.verifyUnsettled());
  await page.evaluate(() => window.qa.settle());
  await page.evaluate(() => window.qa.invalidLock());
  console.log('PASS 100 ordered / 120 delivered with approval; rejected allocation rolls back all writes; orphan processing locks forbidden');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-KANBAN-DATE'));
  await page.evaluate(() => window.qa.mountKanban());
  await page.locator('button[title="Xuất hàng đợt này"]:visible').click();
  await page.getByLabel('Ngày giao hàng', { exact: true }).fill('2026-12-18');
  await page.getByRole('button', { name: 'Xác Nhận Xuất Đợt', exact: true }).click();
  await page.waitForFunction(() => Boolean(window.qa.savedDelivery()));
  assert.equal((await page.evaluate(() => window.qa.savedDelivery())).deliveryDate, '2026-12-18');
  console.log('PASS Kanban quick delivery preserves the selected delivery date');
  for (const [requested, rate] of [[false, 0.08], [true, 0], [true, 0.08], [true, 0.1]]) {
    await clearDatabase();
    await page.evaluate(() => window.qa.seed('QA-VAT'));
    const amounts = await page.evaluate(({ requested, rate }) => window.qa.vatScenario(requested, rate), { requested, rate });
    assert.equal(amounts.vat, requested ? 18000000 * rate : 0);
    await page.evaluate(() => window.qa.mountReceipt());
    const breakdown = page.getByTestId('receipt-vat-breakdown');
    await breakdown.waitFor();
    assert.ok((await breakdown.innerText()).includes(requested ? `VAT (${rate * 100}%)` : 'không cộng VAT'));
    await page.evaluate(() => window.qa.mountBill());
    await page.getByText(rate > 0 && requested ? `Thuế VAT (${rate * 100}%):` : 'Thuế VAT (không cộng):', { exact: true }).waitFor();
  }
  console.log('PASS no VAT before dispatch; optional 0/8/10 percent VAT; deposit offset; settlement and receipt breakdown');

  await clearDatabase();
  await page.evaluate(() => window.qa.seed('QA-MIXED-VAT'));
  await page.evaluate(() => window.qa.mixedVat());
  console.log('PASS mixed-rate partial deliveries preserve prior VAT; adjustment, void and return remove only their own VAT');

  for (const mode of ['partial', 'kanban']) {
    await clearDatabase();
    await page.evaluate(() => window.qa.seed('QA-UI-VAT'));
    await page.evaluate((mode) => mode === 'partial' ? window.qa.mountDeliveryForm() : window.qa.mountKanban(), mode);
    if (mode === 'kanban') await page.locator('button[title="Xuất hàng đợt này"]:visible').click();
    await page.locator('input[type=date]').fill('2026-12-18');
    await page.getByLabel('Khách yêu cầu xuất hóa đơn VAT').check();
    await page.getByLabel('Thuế suất VAT khi giao hàng').selectOption('0.1');
    if (mode === 'partial') await page.getByRole('button', { name: 'Giao đủ SL còn thiếu', exact: true }).click();
    await page.getByRole('button', { name: mode === 'partial' ? 'Xác Nhận Lập Phiếu Giao Hàng' : 'Xác Nhận Xuất Đợt', exact: true }).click();
    await page.waitForFunction(() => Boolean(window.qa.savedDelivery()));
    const dispatch = await page.evaluate(() => window.qa.savedDelivery());
    assert.equal(dispatch.invoiceRequested, true);
    assert.equal(dispatch.vatRate, 0.1);
    assert.equal(dispatch.vatAmount, 1800000);
  }
  console.log('PASS both dispatch forms submit the selected invoice request and VAT rate');
} finally {
  await setRules(rules);
  await context.close();
  await browser.close();
}
