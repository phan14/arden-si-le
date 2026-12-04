import { doc, runTransaction } from 'firebase/firestore';
import { db } from '../firebase';
import { stripUndefined } from '../utils/firestoreSanitize';

export interface FinancialWrite {
  collection: string;
  id: string;
  data: any;
  // Existing records must still match the values used to calculate this mutation.
  expected?: any;
}

const guardedFields = [
  'updatedAt', 'version', 'paidAmount', 'deposit', 'deliveredQty', 'orderQty',
  'unitPrice', 'vatRate', 'items', 'customerCode', 'customerName', 'totalAmount',
  'remainingDebt', 'isVoided', 'usedAmount', 'remainingAmount', 'status',
];

function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${key}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** A receipt, its debt changes and its completed key commit together or not at all. */
export async function commitFinancialMutation(
  key: string,
  resultId: string,
  writes: FinancialWrite[],
): Promise<{ deduplicated: boolean }> {
  if (writes.length > 450) throw new Error('Quá nhiều bản ghi trong một giao dịch. Vui lòng chia nhỏ.');
  const lockRef = doc(db, 'payment_idempotency', encodeURIComponent(key));
  let deniedPath = lockRef.path;
  try {
    return await runTransaction(db, async (transaction) => {
      deniedPath = lockRef.path;
      const lock = await transaction.get(lockRef);
      if (lock.exists()) {
        if (lock.data().status === 'completed') return { deduplicated: true };
        // Old processing locks may already have partially written money. Never steal them.
        throw new Error('Giao dịch cũ đang xử lý hoặc cần đối soát. Vui lòng kiểm tra phiếu thu trước khi thử lại.');
      }
      const refs = writes.map((write) => doc(db, write.collection, write.id));
      for (let index = 0; index < writes.length; index++) {
        deniedPath = refs[index].path;
        const snapshot = await transaction.get(refs[index]);
        const expected = writes[index].expected;
        if (expected) {
          if (!snapshot.exists() || guardedFields.some((field) =>
            canonical(snapshot.data()?.[field]) !== canonical(expected[field]))) {
            throw new Error(`Dữ liệu ${refs[index].path} đã thay đổi. Vui lòng làm mới dữ liệu trước khi thử lại.`);
          }
        } else if (snapshot.exists()) {
          throw new Error(`Bản ghi ${refs[index].path} đã tồn tại. Không thể ghi trùng.`);
        }
      }
      deniedPath = writes.map((write) => `${write.collection}/${write.id}`).concat(lockRef.path).join(', ');
      writes.forEach((write, index) => transaction.set(refs[index], stripUndefined(write.data), { merge: Boolean(write.expected) }));
      transaction.set(lockRef, {
        idempotencyKey: key, status: 'completed', paymentId: resultId,
        completedAt: new Date().toISOString(), updatedAt: new Date().toISOString(),
      });
      return { deduplicated: false };
    });
  } catch (error: any) {
    if (error?.code === 'permission-denied') {
      throw new Error(`Không có quyền đọc/ghi giao dịch tại ${deniedPath}. Toàn bộ giao dịch chưa được ghi. Kiểm tra quy tắc Firestore và tài khoản đăng nhập.`, { cause: error });
    }
    throw error;
  }
}
