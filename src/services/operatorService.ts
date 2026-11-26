import { OperatorSession, UserRole } from '../types/order';

const OPERATOR_STORAGE_KEY = 'arden_operator_session_v1';

const DEFAULT_OPERATOR: OperatorSession = {
  name: 'Quản lý xưởng',
  role: 'ADMIN',
};

export type SensitiveAction =
  | 'delete_order'
  | 'cancel_order'
  | 'delete_customer'
  | 'cancel_vat_invoice'
  | 'adjust_payment'
  | 'record_return'
  | 'over_deliver'
  | 'export_backup'
  | 'reset_system'
  | 'restore_backup'
  | 'confirm_payment'
  | 'issue_vat_invoice';

export const MANAGER_ELEVATION_PIN = '1234';

export function getSavedOperatorSession(): OperatorSession {
  try {
    const raw = localStorage.getItem(OPERATOR_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<OperatorSession>;
      if (parsed.name && parsed.role) {
        return {
          name: parsed.name,
          role: parsed.role,
        };
      }
    }
  } catch {}
  return DEFAULT_OPERATOR;
}

export function saveOperatorSession(session: OperatorSession): OperatorSession {
  const clean: OperatorSession = {
    name: session.name.trim() || DEFAULT_OPERATOR.name,
    role: session.role || 'STAFF',
  };
  try {
    localStorage.setItem(OPERATOR_STORAGE_KEY, JSON.stringify(clean));
  } catch {}
  return clean;
}

export function canPerformAction(_role: UserRole, _action: SensitiveAction): boolean {
  // Hệ thống vận hành không phân quyền vai trò theo yêu cầu nghiệp vụ
  return true;
}

export function getRoleLabel(role: UserRole): string {
  switch (role) {
    case 'ADMIN':
      return 'Admin (Chủ xưởng)';
    case 'MANAGER':
      return 'Quản lý';
    case 'STAFF':
      return 'Nhân viên';
  }
}
