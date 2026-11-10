export interface WorkshopInfo {
  name: string;
  brandName: string;
  rep: string;
  position: string;
  address: string;
  phone: string;
  taxCode: string;
  bankName: string;
  bankCode: string;
  accNo: string;
  accHolder: string;
  email?: string;
}

/**
 * Single source of truth for the workshop's legal & business identity
 * CÔNG TY TNHH THỜI TRANG THIÊN ÂN
 */
export const WORKSHOP_INFO: WorkshopInfo = {
  name: 'CÔNG TY TNHH THỜI TRANG THIÊN ÂN',
  brandName: 'CÔNG TY TNHH THỜI TRANG THIÊN ÂN',
  rep: 'Ông Đặng Văn Ân',
  position: 'Giám đốc',
  address: 'Số 86 Đường S9, P.Tây Thạnh, Q. Tân Phú, TP. Hồ Chí Minh.',
  phone: '0817.636.468',
  taxCode: '0313389835',
  bankName: 'ACB',
  bankCode: 'ACB',
  accNo: '205645729',
  accHolder: 'CTY TNHH THOI TRANG THIEN AN',
  email: 'thienan.garment@gmail.com',
};
