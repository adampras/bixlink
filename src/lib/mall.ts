/** BIXMALL member-store order rules shown in the app. The server RPC bix_mall_order_set enforces the same flow. */
export type MallRole = 'buyer' | 'seller';
export type MallAction = 'paid' | 'cancel' | 'received' | 'confirm' | 'reject' | 'ship';
export type MallMethods = { qris: boolean; bank: boolean };

export const MALL_STEPS = ['pending', 'paid', 'processing', 'shipped', 'completed'] as const;
export const MALL_STEP_LABEL: Record<string, string> = { pending: 'Ordered', paid: 'Paid', processing: 'Packing', shipped: 'Shipped', completed: 'Received' };
export const MALL_STATUS_LABEL: Record<string, string> = {
  pending: 'Waiting for payment', paid: 'Paid · seller is checking', processing: 'Payment received · packing',
  shipped: 'On the way', completed: 'Completed', cancelled: 'Cancelled', rejected: 'Declined by seller',
};
export const MALL_COURIERS = ['JNE', 'J&T', 'SiCepat', 'AnterAja', 'POS Indonesia', 'Ninja Xpress', 'GoSend / GrabExpress', 'Seller delivery', 'Other'];

/** Steps each side may take: the seller confirms the money before shipping, the buyer confirms arrival. */
export function mallActions(status: string, role: MallRole): MallAction[] {
  if (role === 'buyer') return status === 'pending' ? ['paid', 'cancel'] : status === 'shipped' ? ['received'] : [];
  return status === 'pending' || status === 'paid' ? ['confirm', 'reject'] : status === 'processing' ? ['ship'] : [];
}

/** Rupiah to transfer: listing price × quantity at the reference rate, rounded up to the next Rp100. */
export function mallTotalIdr(priceUsd: number, qty: number, rate: number) {
  const usd = Math.round(priceUsd * Math.max(1, qty) * 100) / 100;
  return Math.ceil(Math.round(usd * rate) / 100) * 100;
}

export const rp = (n: number) => `Rp${Math.round(Number(n) || 0).toLocaleString('id-ID')}`;

/** Orders that wait for this member to act: drives the badges on the BIXMALL tabs. */
export function mallWaiting(orders: { buyer_id: string; seller_id: string; status: string }[], userId: string, role: MallRole) {
  return orders.filter(o => (role === 'buyer' ? o.buyer_id : o.seller_id) === userId && mallActions(o.status, role).length > 0).length;
}
