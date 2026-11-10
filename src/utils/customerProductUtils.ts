import { Customer, CustomerProduct, Order } from '../types/order';

function normalizeCode(code?: string): string {
  if (!code) return '';
  const clean = code.trim().toUpperCase();
  const match = clean.match(/^([A-Z]+)0*(\d+)$/);
  if (match) {
    return `${match[1]}${parseInt(match[2], 10)}`;
  }
  return clean;
}

/**
 * Returns distinct customer-specific products aggregated from:
 * 1. Explicitly saved products in customer.customProducts
 * 2. Order history of this customer in the orders database (including Google Sheet rows)
 */
export function getCustomerProducts(
  customer: Customer | undefined,
  allOrders: Order[] = []
): CustomerProduct[] {
  const productMap = new Map<string, CustomerProduct>();

  // 1. Add explicitly saved products in customer profile
  if (customer?.customProducts && Array.isArray(customer.customProducts)) {
    customer.customProducts.forEach((p) => {
      if (!p?.name) return;
      const key = p.name.trim().toLowerCase();
      productMap.set(key, { ...p });
    });
  }

  // 2. Extract products from order history of this customer
  if (customer) {
    const targetNormCode = normalizeCode(customer.id);
    const targetName = (customer.name || '').trim().toLowerCase();

    const custOrders = allOrders.filter((o) => {
      const oNormCode = normalizeCode(o.customerCode);
      const oName = (o.customerName || '').trim().toLowerCase();
      return (
        (targetNormCode && oNormCode && targetNormCode === oNormCode) ||
        (targetName && oName && targetName === oName)
      );
    });

    custOrders.forEach((o) => {
      if (!o.productName) return;
      const key = o.productName.trim().toLowerCase();
      const existing = productMap.get(key);

      if (existing) {
        existing.orderCount = (existing.orderCount || 0) + 1;
        if (o.unitPrice && o.unitPrice > 0) existing.unitPrice = Number(o.unitPrice);
        if (o.material) existing.material = o.material;
        if (o.category) existing.category = o.category;
        if (o.color) existing.defaultColor = o.color;
        if (o.size) existing.defaultSize = o.size;
        if (o.newPrice) existing.newPrice = o.newPrice;
        if (!existing.lastOrderedDate || (o.orderDate && o.orderDate > existing.lastOrderedDate)) {
          existing.lastOrderedDate = o.orderDate;
        }
      } else {
        productMap.set(key, {
          id: `prod_${customer.id}_${key.replace(/\s+/g, '_')}`,
          name: o.productName.trim(),
          category: o.category || 'Áo',
          material: o.material || 'KATE',
          unitPrice: Number(o.unitPrice) || 0,
          newPrice: o.newPrice || '',
          defaultColor: o.color || '',
          defaultSize: o.size || '',
          orderCount: 1,
          lastOrderedDate: o.orderDate,
        });
      }
    });
  }

  const result = Array.from(productMap.values());
  result.sort((a, b) => (b.orderCount || 0) - (a.orderCount || 0));
  return result;
}

/**
 * Get distinct products across the entire factory / Google Sheet
 */
export function getAllFactoryProducts(orders: Order[]): CustomerProduct[] {
  const productMap = new Map<string, CustomerProduct>();

  orders.forEach((o) => {
    if (!o.productName) return;
    const key = o.productName.trim().toLowerCase();
    const existing = productMap.get(key);
    if (existing) {
      existing.orderCount = (existing.orderCount || 0) + 1;
      if (o.unitPrice && o.unitPrice > 0) existing.unitPrice = Number(o.unitPrice);
      if (o.material) existing.material = o.material;
      if (o.category) existing.category = o.category;
      if (o.color) existing.defaultColor = o.color;
      if (o.size) existing.defaultSize = o.size;
    } else {
      productMap.set(key, {
        id: `prod_all_${key.replace(/\s+/g, '_')}`,
        name: o.productName.trim(),
        category: o.category || 'Áo',
        material: o.material || 'KATE',
        unitPrice: Number(o.unitPrice) || 0,
        newPrice: o.newPrice || '',
        defaultColor: o.color || '',
        defaultSize: o.size || '',
        orderCount: 1,
        lastOrderedDate: o.orderDate,
      });
    }
  });

  return Array.from(productMap.values()).sort(
    (a, b) => (b.orderCount || 0) - (a.orderCount || 0)
  );
}

/**
 * Automatically extract & merge customers from Google Sheet orders with existing customer list
 */
export function extractCustomersFromOrders(
  orders: Order[] = [],
  existingCustomers: Customer[] = []
): Customer[] {
  const mapByNormCode = new Map<string, Customer>();
  const mapByName = new Map<string, Customer>();
  const resultList: Customer[] = [];

  existingCustomers.forEach((c) => {
    const clone: Customer = { ...c };
    resultList.push(clone);
    if (c.id) mapByNormCode.set(normalizeCode(c.id), clone);
    if (c.name) mapByName.set(c.name.trim().toLowerCase(), clone);
  });

  orders.forEach((o) => {
    const rawCode = (o.customerCode || '').trim();
    const rawName = (o.customerName || '').trim();
    if (!rawCode && !rawName) return;

    const normCode = normalizeCode(rawCode);
    const lowerName = rawName.toLowerCase();

    let matched = (normCode ? mapByNormCode.get(normCode) : undefined) || (lowerName ? mapByName.get(lowerName) : undefined);

    if (!matched) {
      const newId = rawCode || `KH${String(resultList.length + 1).padStart(2, '0')}`;
      const newName = rawName || newId;
      const cType: 'Khách Sỉ' | 'Khách Lẻ' =
        o.customerType && o.customerType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
      matched = {
        id: newId,
        name: newName,
        customerType: cType,
        createdAt: o.orderDate ? `${o.orderDate}T08:00:00.000Z` : new Date().toISOString(),
        customProducts: [],
      };
      resultList.push(matched);
      if (normCode) mapByNormCode.set(normCode, matched);
      mapByNormCode.set(normalizeCode(newId), matched);
      if (lowerName) mapByName.set(lowerName, matched);
    } else {
      if (!matched.name && rawName) matched.name = rawName;
      if (o.customerType && !matched.customerType) {
        matched.customerType = o.customerType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
      }
    }
  });

  // Enrich customProducts for every customer from the orders list
  return resultList.map((cust) => ({
    ...cust,
    customProducts: getCustomerProducts(cust, orders),
  }));
}

/**
 * Extract distinct materials, categories, colors, sizes, and unit prices from Google Sheet orders
 */
export function getSheetDistinctMetadata(orders: Order[] = []) {
  const materialsSet = new Set<string>(['JEAN', 'KATE', 'OXY FORD', 'TÂY', 'KAKI', 'LINEN', 'THUN']);
  const categoriesSet = new Set<string>(['Áo', 'Quần', 'Đầm/Váy', 'Đồng phục', 'Áo khoác', 'Sét bộ']);
  const colorsSet = new Set<string>();
  const sizesSet = new Set<string>();
  const pricesSet = new Set<number>();

  orders.forEach((o) => {
    if (o.material && o.material.trim()) materialsSet.add(o.material.trim().toUpperCase());
    if (o.category && o.category.trim()) categoriesSet.add(o.category.trim());
    if (o.color && o.color.trim()) colorsSet.add(o.color.trim());
    if (o.size && o.size.trim()) sizesSet.add(o.size.trim());
    if (o.unitPrice && Number(o.unitPrice) > 0) pricesSet.add(Number(o.unitPrice));
  });

  // Add standard defaults if sheet has few colors/sizes/prices
  ['Đen', 'Trắng, Xanh nhạt', 'Đen, Xám chuột', 'Xanh đậm wash', 'Xanh phối ghi', 'Be sữa, Cam đất', 'Xanh navy, Trắng sọc'].forEach((c) => colorsSet.add(c));
  ['S, M, L', 'M, L, XL, XXL', '1, 2, 3', '28, 29, 30, 31', 'S, M', 'M, L'].forEach((s) => sizesSet.add(s));
  [150000, 160000, 175000, 185000, 195000, 220000, 240000].forEach((p) => pricesSet.add(p));

  return {
    materials: Array.from(materialsSet),
    categories: Array.from(categoriesSet),
    colors: Array.from(colorsSet),
    sizes: Array.from(sizesSet),
    prices: Array.from(pricesSet).sort((a, b) => a - b),
  };
}
