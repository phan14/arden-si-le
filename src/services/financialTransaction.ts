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
  'remainingDebt', 'isVoided', 'usedAmount', 'remainingAmount', 'status', 'deliveryVatAmount',
];

function canonical(value: any): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') {
    return `{${Object.keys(value).filter((key) => value[key] !== undefined).sort().map((key) => `${key}:${canonical(value[key])}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'undefined';
}

/** Receipt and debt changes commit together without a separate lock collection. */
export async function commitFinancialMutation(
  writes: FinancialWrite[],
): Promise<void> {
  if (writes.length > 450) throw new Error('Quá nhiều bản ghi trong một giao dịch. Vui lòng chia nhỏ.');
  let deniedPath = '';
  try {
    return await runTransaction(db, async (transaction) => {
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
      deniedPath = writes.map((write) => `${write.collection}/${write.id}`).join(', ');
      writes.forEach((write, index) => transaction.set(refs[index], stripUndefined(write.data), { merge: Boolean(write.expected) }));
    });
  } catch (error: any) {
    if (error?.code === 'permission-denied') {
      throw new Error(`Không có quyền đọc/ghi giao dịch tại ${deniedPath}. Toàn bộ giao dịch chưa được ghi. Kiểm tra quy tắc Firestore và tài khoản đăng nhập.`, { cause: error });
    }
    throw error;
  }
}
