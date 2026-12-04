import React from 'react';
import { createRoot } from 'react-dom/client';
import { doc, setDoc, getDocFromServer, getDocs, collection } from 'firebase/firestore';
import { db, app } from '../src/firebase';
import { recalculateOrder } from '../src/utils/orderCalculations';
import { stripUndefined } from '../src/utils/firestoreSanitize';
import { setLocalCachedOrders, getLocalCachedOrders, saveOrder } from '../src/services/orderService';
import { recordOrderPayment, recordAllocatedPayment, setLocalCachedPayments, setLocalCachedCustomerAdvances, setLocalCachedPaymentAllocations, getLocalCachedPayments, getLocalCachedCustomerAdvances, getLocalCachedPaymentAllocations } from '../src/services/paymentService';
import { createDeliveryBatch, setLocalCachedDeliveries, getLocalCachedDeliveries } from '../src/services/deliveryService';
import { OrderFormModal } from '../src/components/OrderFormModal';
import { OrderDepositPendingError } from '../src/utils/orderSaveError';
import { PartialDeliveryModal } from '../src/components/PartialDeliveryModal';
import { LedgerDetailModal } from '../src/components/LedgerDetailModal';
import { ProductionKanbanView } from '../src/components/ProductionKanbanView';
import { SimpleBillModal } from '../src/components/SimpleBillModal';
import '../src/index.css';

if (app.options.projectId !== 'demo-arden-qa') throw new Error('QA must use the emulator project');
const root = createRoot(document.getElementById('root')!);
const customer = { id: 'QA-CUSTOMER', name: 'QA Customer', customerType: 'Khách Sỉ' as const, createdAt: '2026-12-04T00:00:00.000Z' };
let order: any;
let result: any;
let savedDelivery: any;
let submitCalls = 0;
let retryCalls = 0;
let closed = false;
function check(value: unknown, message: string) { if (!value) throw new Error(message); }
async function seed(id = 'QA-DN10', orderQty = 120) {
  order = recalculateOrder({ id, customerCode: customer.id, customerName: customer.name, customerType: 'Khách Sỉ', productName: 'Áo QA', orderDate: '2026-12-04', startDate: '2026-12-04', durationDays: 14, orderQty, deliveredQty: 0, unitPrice: 150000, vatRate: 0, paidAmount: 0, deposit: 0, inputStatus: 'Đang SX', updatedAt: '2026-12-04T00:00:00.000Z', version: 1 });
  await setDoc(doc(db, 'orders', id), stripUndefined(order));
  setLocalCachedOrders([order]); setLocalCachedPayments([]); setLocalCachedCustomerAdvances([]); setLocalCachedPaymentAllocations([]); setLocalCachedDeliveries([]);
  return order;
}
const paymentInput = (amount: number, key: string) => ({ order: getLocalCachedOrders()[0], amount, method: 'Chuyển khoản' as const, paidAt: '2026-12-04T03:00:00.000Z', confirmedBy: 'QA cashier', role: 'STAFF' as const, idempotencyKey: key });

const qa = {
  seed,
  async vatScenario(requested: boolean, rate: number) {
    order = recalculateOrder({ ...order, vatRate: 0.08 });
    await setDoc(doc(db, 'orders', order.id), stripUndefined(order));
    setLocalCachedOrders([order]);
    check(order.estimatedTotalWithVat === 18000000, 'Order estimate includes VAT before dispatch');
    await recordOrderPayment(paymentInput(7500000, 'QA-VAT-DEPOSIT'));
    check(getLocalCachedOrders()[0].vatAmount === 0, 'Deposit charged VAT');
    const dispatch = await createDeliveryBatch({ deliveryDate: '2026-12-18', confirmedBy: 'QA', invoiceRequested: requested, vatRate: rate, lines: [{ orderId: order.id, deliverQty: 120 }] });
    const vat = requested ? Math.round(18000000 * rate) : 0;
    check(dispatch.delivery.vatAmount === vat, 'Dispatch VAT mismatch');
    check(dispatch.delivery.remainingDebt === 10500000 + vat, 'Dispatch debt mismatch');
    check(dispatch.updatedOrders[0].vatAmount === vat, 'Order VAT mismatch');
    check(dispatch.updatedOrders[0].remainingDebt === 10500000 + vat, 'Order debt mismatch');
    await recordOrderPayment(paymentInput(10500000 + vat, 'QA-VAT-BALANCE'));
    check(getLocalCachedOrders()[0].remainingDebt === 0, 'Settlement still has debt');
    check(getLocalCachedDeliveries()[0].remainingDebt === 0, 'Dispatch still has debt');
    return { vat, total: dispatch.delivery.totalAmount };
  },
  async mixedVat() {
    const { adjustOrVoidDeliveryBatch } = await import('../src/services/deliveryService');
    const dispatches = [];
    for (const [index, rate] of [0, 0.08, 0.1].entries()) {
      dispatches.push((await createDeliveryBatch({ deliveryDate: '2026-12-18', confirmedBy: 'QA', invoiceRequested: rate > 0, vatRate: rate, idempotencyKey: `QA-MIXED-${index}`, lines: [{ orderId: order.id, deliverQty: 40 }] })).delivery);
    }
    check(getLocalCachedOrders()[0].vatAmount === 1080000, 'Later VAT retroactively changed earlier dispatch');
    check(getLocalCachedOrders()[0].remainingDebt === 19080000, 'Mixed-rate order debt mismatch');
    await adjustOrVoidDeliveryBatch({ deliveryId: dispatches[1].id, mode: 'adjust', confirmedBy: 'QA', reason: 'QA adjust', adjustedLines: [{ orderId: order.id, newDeliverQty: 20 }] });
    check(getLocalCachedOrders()[0].vatAmount === 840000, 'Adjustment did not update accumulated VAT');
    await adjustOrVoidDeliveryBatch({ deliveryId: dispatches[2].id, mode: 'void', confirmedBy: 'QA', reason: 'QA void' });
    check(getLocalCachedOrders()[0].vatAmount === 240000, 'Void did not remove only its own VAT');
    check(getLocalCachedOrders()[0].remainingDebt === 9240000, 'Debt after adjustment/void mismatch');
    const { recordSalesReturn } = await import('../src/services/paymentService');
    const returned = await recordSalesReturn({ orderId: order.id, lines: [{ returnQty: 20 }], confirmedBy: 'QA', role: 'ADMIN', reason: 'QA VAT return' });
    check(getLocalCachedOrders()[0].vatAmount === 0, 'Return retained VAT from returned goods');
    check(returned.returnRecord.returnedValueWithVat === 3240000, 'Return amount omitted original dispatch VAT');
  },
  mountBill() {
    root.render(<SimpleBillModal isOpen orders={getLocalCachedOrders()} deliveries={getLocalCachedDeliveries()} onClose={() => {}} />);
  },
  async deposit(key = 'QA-DEPOSIT') { result = await recordOrderPayment(paymentInput(7500000, key)); return result.updatedOrder.paidAmount; },
  async delivery() {
    const result = await createDeliveryBatch({ deliveryDate: '2026-12-18', confirmedBy: 'QA warehouse', allowOverDelivery: true, lines: [{ orderId: order.id, deliverQty: 120 }], idempotencyKey: 'QA-DELIVERY' });
    savedDelivery = result.delivery;
    check(savedDelivery.deliveryDate === '2026-12-18', 'Delivery date changed');
    check(savedDelivery.paidAmount === 7500000, 'Deposit was not offset');
    check(savedDelivery.remainingDebt === 10500000, 'Incorrect delivered debt');
    return savedDelivery;
  },
  async settle() {
    result = await recordOrderPayment(paymentInput(10500000, 'QA-BALANCE'));
    check(result.updatedOrder.paidAmount === 18000000, 'Paid amount is not 18m');
    check(result.updatedOrder.remainingDebt === 0, 'Order still has debt');
    check(result.deliveries[0].remainingDebt === 0, 'Delivery still has debt');
    check(result.advances[0].remainingAmount === 0, 'Deposit was not consumed');
    const remote = await getDocFromServer(doc(db, 'orders', order.id));
    check(remote.data()?.paidAmount === 18000000, 'Remote order differs from UI');
    return { paid: result.updatedOrder.paidAmount, debt: result.updatedOrder.remainingDebt, receipts: result.payments.length };
  },
  async verifyNoMoney(key: string) {
    const remote = await getDocFromServer(doc(db, 'orders', order.id));
    check(remote.data()?.paidAmount === 0, 'Rejected payment changed server order');
    check(getLocalCachedPayments().length === 0, 'Rejected payment changed local receipts');
    check(getLocalCachedOrders()[0].paidAmount === 0, 'Rejected payment changed local debt');
    const lock = await getDocFromServer(doc(db, 'payment_idempotency', encodeURIComponent(key)));
    check(!lock.exists(), 'Rejected payment left a lock');
  },
  async verifyNoLocks() {
    const response = await fetch('http://127.0.0.1:8085/v1/projects/demo-arden-qa/databases/(default)/documents/payment_idempotency', { headers: { Authorization: 'Bearer owner' } });
    check(response.ok, 'Could not inspect emulator locks');
    const result = await response.json();
    check(!result.documents?.length, 'Workflow created a lock');
  },
  async concurrent() {
    const input = paymentInput(7500000, 'QA-CONCURRENT');
    const outcomes = await Promise.allSettled([recordOrderPayment(input), recordOrderPayment(input)]);
    const remote = await getDocFromServer(doc(db, 'orders', order.id));
    check(remote.data()?.paidAmount === 7500000, 'Duplicate receipt charged twice');
    check(outcomes.filter((r) => r.status === 'fulfilled').length === 1, 'Expected one commit and one stale-write rejection');
  },
  async stale() {
    await setDoc(doc(db, 'orders', order.id), { paidAmount: 100, deposit: 100, updatedAt: '2026-12-04T01:00:00.000Z' }, { merge: true });
    try { await recordOrderPayment(paymentInput(7500000, 'QA-STALE')); throw new Error('Stale write succeeded'); }
    catch (error) { check(String(error).includes('đã thay đổi'), String(error)); }
    check((await getDocFromServer(doc(db, 'orders', order.id))).data()?.paidAmount === 100, 'Stale request overwrote server');
  },
  async verifyUnsettled() {
    const remote = await getDocFromServer(doc(db, 'deliveries', savedDelivery.id));
    check(remote.data()?.remainingDebt === 10500000, 'Rejected allocation changed delivery debt');
    check(getLocalCachedOrders()[0].paidAmount === 7500000, 'Rejected allocation changed local order');
    check(getLocalCachedPayments().length === 1, 'Rejected allocation left a local receipt');
    check(!(await getDocFromServer(doc(db, 'payment_idempotency', 'QA-BALANCE'))).exists(), 'Rejected allocation left a lock');
  },
  async invalidLock() {
    try {
      await setDoc(doc(db, 'payment_idempotency', 'QA-ORPHAN'), { status: 'processing', idempotencyKey: 'QA-ORPHAN' });
      throw new Error('Orphan lock was allowed');
    } catch (error: any) { check(error.code === 'permission-denied', String(error)); }
  },
  mountOrderForm() {
    submitCalls = 0; retryCalls = 0; closed = false;
    const payment = { amount: 7500000, method: 'Chuyển khoản' as const, paidAt: '2026-12-04T03:00:00.000Z', idempotencyKey: 'QA-UI-DEPOSIT' };
    root.render(<OrderFormModal isOpen onClose={() => { closed = true; }} orders={[]} customers={[customer]} existingOrdersCount={0}
      onSave={async (draft) => {
        submitCalls++;
        const saved = await saveOrder(draft, { createOnly: true });
        order = saved.find((o) => o.id === draft.id);
        throw new OrderDepositPendingError(order, payment, new Error('permission-denied'));
      }}
      onRetryInitialPayment={async (saved, pending) => {
        retryCalls++;
        check(saved.id === order.id && pending.idempotencyKey === payment.idempotencyKey, 'Retry changed order/key');
        await recordOrderPayment({ order: saved, ...pending, confirmedBy: 'QA cashier', role: 'STAFF' });
      }} />);
  },
  formStatus: () => ({ submitCalls, retryCalls, closed }),
  mountDeliveryForm() {
    savedDelivery = null;
    root.render(<PartialDeliveryModal isOpen orders={getLocalCachedOrders()} deliveries={[]} operator={{ name: 'QA warehouse', role: 'STAFF' }} onClose={() => {}}
      onCreateDeliveryBatch={async (input) => {
        check(input.deliveryDate === '2026-12-18', 'Form submitted wrong date');
        const result = await createDeliveryBatch(input);
        savedDelivery = result.delivery;
        return savedDelivery;
      }} />);
  },
  savedDelivery: () => savedDelivery,
  mountKanban() {
    savedDelivery = null;
    root.render(<ProductionKanbanView orders={getLocalCachedOrders()} onSaveOrder={async () => {}} onEditOrder={() => {}} onOpenQuickBill={() => {}} onOpenPartialDelivery={() => {}} onNavigateToTab={() => {}}
      onCreateDeliveryBatch={async (input) => {
        check(input.deliveryDate === '2026-12-18', 'Kanban submitted today instead of selected date');
        const result = await createDeliveryBatch(input);
        savedDelivery = result.delivery;
        return savedDelivery;
      }} />);
  },
  mountReceipt() {
    const payments = getLocalCachedPayments();
    root.render(<LedgerDetailModal target={{ kind: 'payment', payment: payments[0] }} onClose={() => {}} onSelectTarget={() => {}} payments={payments} deliveries={getLocalCachedDeliveries()} paymentAllocations={getLocalCachedPaymentAllocations()} customerAdvances={getLocalCachedCustomerAdvances()} orders={getLocalCachedOrders()} customers={[customer]} />);
  },
  async counts() {
    return Object.fromEntries(await Promise.all(['payments', 'payment_allocations', 'customer_advances'].map(async (name) => [name, (await getDocs(collection(db, name))).size])));
  },
};
(window as any).qa = qa;
