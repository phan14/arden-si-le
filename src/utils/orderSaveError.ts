import type { Order, PaymentMethod } from '../types/order';

export interface InitialOrderPaymentPayload {
  amount: number;
  method: PaymentMethod;
  paidAt: string;
  note?: string;
  idempotencyKey?: string;
}

export class OrderDepositPendingError extends Error {
  constructor(public order: Order, public payment: InitialOrderPaymentPayload, cause: unknown) {
    super(`Đã lưu đơn #${order.id}, chưa ghi nhận cọc. ${cause instanceof Error ? cause.message : 'Vui lòng thử lại khoản cọc trên đơn này.'}`, { cause });
    this.name = 'OrderDepositPendingError';
  }
}
