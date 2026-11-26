import { Customer, CustomerProduct, Order } from '../types/order';

export function normalizeCustomerCode(code?: string): string {
  if (!code) return '';
  const clean = code.trim().toUpperCase();
  const match = clean.match(/^([A-Z]+)0*(\d+)$/);
  if (match) {
    return `${match[1]}${parseInt(match[2], 10)}`;
  }
  return clean;
}

export function generateCustomerProductCode(customerId: string, existingProducts: CustomerProduct[] = []): string {
  const cleanCust = (customerId || 'KH').replace(/[^A-Za-z0-9]/g, '').toUpperCase() || 'KH';
  let maxSeq = 0;
  existingProducts.forEach((p) => {
    const code = p.productCode || '';
    const m = code.match(/(\d+)$/);
    if (m) {
      const n = parseInt(m[1], 10);
      if (n > maxSeq) maxSeq = n;
    }
  });
  const nextSeq = Math.max(maxSeq + 1, existingProducts.length + 1);
  return `SP-${cleanCust}-${String(nextSeq).padStart(2, '0')}`;
}

export function orderBelongsToCustomer(order: Order, customer: Customer): boolean {
  const targetNormCode = normalizeCustomerCode(customer.id);
  const targetName = (customer.name || '').trim().toLowerCase();
  const oNormCode = normalizeCustomerCode(order.customerCode);
  const oName = (order.customerName || '').trim().toLowerCase();

  if (targetNormCode && oNormCode) {
    return targetNormCode === oNormCode;
  }
  return Boolean(targetName && oName && targetName === oName);
}

/**
 * Returns distinct customer-scoped products aggregated strictly for THIS customer:
 * 1. Explicitly saved products in customer.customProducts (preserving images, productCode, specs, sizeTable, notes)
 * 2. Order history belonging strictly to THIS customer
 */
export function getCustomerProducts(
  customer: Customer | undefined,
  allOrders: Order[] = []
): CustomerProduct[] {
  if (!customer) return [];
  const productMap = new Map<string, CustomerProduct>();
  const codeToKey = new Map<string, string>();

  // 1. Add explicitly saved products in customer profile first (source of truth for images, specs, productCode)
  if (Array.isArray(customer.customProducts)) {
    customer.customProducts.forEach((p, idx) => {
      if (!p?.name) return;
      const nameKey = p.name.trim().toLowerCase();
      const assignedCode =
        p.productCode?.trim() ||
        `SP-${(customer.id || 'KH').replace(/[^A-Za-z0-9]/g, '').toUpperCase()}-${String(idx + 1).padStart(2, '0')}`;
      const normalizedItem: CustomerProduct = {
        ...p,
        id: p.id || `prod_${customer.id}_${assignedCode}`,
        productCode: assignedCode,
        customerId: customer.id,
        orderCount: 0,
      };
      const mapKey = `${assignedCode.toUpperCase()}::${nameKey}`;
      productMap.set(mapKey, normalizedItem);
      codeToKey.set(assignedCode.toUpperCase(), mapKey);
      codeToKey.set(`NAME:${nameKey}`, mapKey);
    });
  }

  // 2. Enrich from order history belonging STRICTLY to this customer
  const custOrders = allOrders.filter((o) => orderBelongsToCustomer(o, customer));

  custOrders.forEach((o) => {
    if (!o.productName) return;
    const nameKey = o.productName.trim().toLowerCase();
    const oCode = o.productCode?.trim().toUpperCase();

    const matchedKey =
      (oCode && codeToKey.get(oCode)) ||
      codeToKey.get(`NAME:${nameKey}`);

    const existing = matchedKey ? productMap.get(matchedKey) : undefined;

    if (existing) {
      existing.orderCount = (existing.orderCount || 0) + 1;
      if (!existing.imageUrl && o.productImage) existing.imageUrl = o.productImage;
      if ((!existing.unitPrice || existing.unitPrice <= 0) && o.unitPrice > 0) {
        existing.unitPrice = Number(o.unitPrice);
      }
      if (!existing.material && o.material) existing.material = o.material;
      if (!existing.category && o.category) existing.category = o.category;
      if (!existing.defaultColor && o.color) existing.defaultColor = o.color;
      if (!existing.defaultSize && o.size) existing.defaultSize = o.size;
      if (!existing.lastOrderedDate || (o.orderDate && o.orderDate > existing.lastOrderedDate)) {
        existing.lastOrderedDate = o.orderDate;
        if (o.unitPrice > 0) existing.unitPrice = Number(o.unitPrice);
      }
    } else {
      const nextCode =
        o.productCode?.trim() ||
        generateCustomerProductCode(customer.id, Array.from(productMap.values()));
      const newMapKey = `${nextCode.toUpperCase()}::${nameKey}`;
      const created: CustomerProduct = {
        id: `prod_${customer.id}_${nextCode}`,
        productCode: nextCode,
        customerId: customer.id,
        name: o.productName.trim(),
        category: o.category || 'Áo',
        material: o.material || 'KATE',
        unitPrice: Number(o.unitPrice) || 0,
        newPrice: o.newPrice || '',
        defaultColor: o.color || '',
        defaultSize: o.size || '',
        fabricSource: o.fabricSource,
        imageUrl: o.productImage,
        images: o.productImage ? [o.productImage] : [],
        orderCount: 1,
        lastOrderedDate: o.orderDate,
      };
      productMap.set(newMapKey, created);
      codeToKey.set(nextCode.toUpperCase(), newMapKey);
      codeToKey.set(`NAME:${nameKey}`, newMapKey);
    }
  });

  const result = Array.from(productMap.values());
  result.sort((a, b) => (b.orderCount || 0) - (a.orderCount || 0));
  return result;
}

/**
 * Resolve product thumbnail for an order from either order.productImage or matching customer's catalog
 */
export function resolveOrderProductImage(order: Order, customers: Customer[]): string | undefined {
  if (order.productImage) return order.productImage;
  const cust = customers.find((c) => orderBelongsToCustomer(order, c));
  if (!cust?.customProducts) return undefined;

  const pCode = order.productCode?.trim().toUpperCase();
  const pName = order.productName?.trim().toLowerCase();
  const match = cust.customProducts.find(
    (p) =>
      (pCode && p.productCode?.trim().toUpperCase() === pCode) ||
      p.name.trim().toLowerCase() === pName
  );
  return match?.imageUrl || match?.images?.[0];
}

/**
 * Get distinct products across factory orders (only for explicit template copying, never auto-mixed into customer selector)
 */
export function getAllFactoryProducts(orders: Order[]): CustomerProduct[] {
  const productMap = new Map<string, CustomerProduct>();

  orders.forEach((o) => {
    if (!o.productName) return;
    const key = `${(o.customerCode || 'ALL').toUpperCase()}::${o.productName.trim().toLowerCase()}`;
    const existing = productMap.get(key);
    if (existing) {
      existing.orderCount = (existing.orderCount || 0) + 1;
      if (o.unitPrice && o.unitPrice > 0) existing.unitPrice = Number(o.unitPrice);
      if (o.material) existing.material = o.material;
      if (o.category) existing.category = o.category;
      if (o.color) existing.defaultColor = o.color;
      if (o.size) existing.defaultSize = o.size;
      if (!existing.imageUrl && o.productImage) existing.imageUrl = o.productImage;
    } else {
      productMap.set(key, {
        id: `prod_tpl_${key.replace(/\s+/g, '_')}`,
        productCode: o.productCode,
        customerId: o.customerCode,
        name: o.productName.trim(),
        category: o.category || 'Áo',
        material: o.material || 'KATE',
        unitPrice: Number(o.unitPrice) || 0,
        newPrice: o.newPrice || '',
        defaultColor: o.color || '',
        defaultSize: o.size || '',
        imageUrl: o.productImage,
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
 * Automatically extract & merge customers from orders with existing customer list,
 * strictly preserving existing product photos, specs, taxCode, credit terms, and customerType.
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
    if (c.id) mapByNormCode.set(normalizeCustomerCode(c.id), clone);
    if (c.name) mapByName.set(c.name.trim().toLowerCase(), clone);
  });

  orders.forEach((o) => {
    const rawCode = (o.customerCode || '').trim();
    const rawName = (o.customerName || '').trim();
    if (!rawCode && !rawName) return;

    const normCode = normalizeCustomerCode(rawCode);
    const lowerName = rawName.toLowerCase();

    let matched =
      (normCode ? mapByNormCode.get(normCode) : undefined) ||
      (lowerName ? mapByName.get(lowerName) : undefined);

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
      mapByNormCode.set(normalizeCustomerCode(newId), matched);
      if (lowerName) mapByName.set(lowerName, matched);
    } else {
      if (!matched.name && rawName) matched.name = rawName;
      if (o.customerType && !matched.customerType) {
        matched.customerType = o.customerType.toLowerCase().includes('lẻ') ? 'Khách Lẻ' : 'Khách Sỉ';
      }
    }
  });

  return resultList.map((cust) => ({
    ...cust,
    customProducts: getCustomerProducts(cust, orders),
  }));
}

/**
 * Extract distinct materials, categories, colors, sizes, and unit prices from orders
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
