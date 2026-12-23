import type { Transfer, TransferRow, User, MovementAction, Usage } from '../../core/types';
export const actions: Record<MovementAction, string> = {
    dispatch: 'Xuất máy',
    receive: 'Nhận máy',
    internal: 'Bàn giao nội bộ',
    report: 'Báo chưa nhận',
    resolve: 'Đối chiếu',
    return: 'Nhận lại tại nguồn',
    close_unsent: 'Đóng phần chưa xuất',
    install: 'Xác nhận đã lắp',
};
export const usages: Record<Usage, string> = {
    storage: 'Tồn kho',
    active: 'Đã đưa vào sử dụng',
    awaiting_installation: 'Chờ lắp',
    inspection: 'Chờ kiểm tra',
    broken: 'Máy hỏng',
    preserve: 'Giữ trạng thái kỹ thuật',
};
export const stages: Record<string, string> = {
    pending: 'Chờ duyệt',
    legacy: 'Chờ xác minh bàn giao',
    ready: 'Đã duyệt, chờ xuất',
    internal: 'Chờ bàn giao nội bộ',
    in_transit: 'Đang vận chuyển',
    partial: 'Nhận một phần',
    discrepancy: 'Có chênh lệch',
    completed: 'Hoàn tất',
    cancelled: 'Đã hủy',
    rejected: 'Từ chối',
};
export const globalRole = (u?: User | null) => u?.role === 'admin' || u?.role === 'director';
export const operates = (u: User | null | undefined, id: string) =>
    globalRole(u) || (u?.role === 'manager' && !!id && u.plantId === id);
export const outstanding = (r: TransferRow) => !!r.issue && !r.issue.resolvedAt;
export const technical = (r: TransferRow) => r.status === 'broken' || r.status === 'maintenance';
export const code = (t: Transfer) =>
    t.code || 'TRF-' + new Date(t.createdAt).getFullYear() + '-' + t.id.slice(-4).toUpperCase();
export function eligible(r: TransferRow, a: MovementAction) {
    if (r.closedAt) return false;
    switch (a) {
        case 'install':
            return !r.installedAt && !outstanding(r) && (r.finalStatus || r.receiveStatus) === 'awaiting_installation';
        case 'resolve':
            return !!r.receivedAt && outstanding(r);
        case 'report':
            return !!r.sentAt && !r.receivedAt && !outstanding(r);
        case 'receive':
        case 'return':
            return !!r.sentAt && !r.receivedAt;
        default:
            return !r.sentAt;
    }
}
export function choices(t: Transfer, u: User | null | undefined) {
    const result: MovementAction[] = [];
    if (t.status !== 'approved') return result;
    if (operates(u, t.toPlantId)) result.push('receive', 'resolve', 'report');
    if (operates(u, t.fromPlantId)) result.push(t.fromPlantId === t.toPlantId ? 'internal' : 'dispatch', 'return');
    if (globalRole(u) && t.progress?.sent) result.push('close_unsent');
    return result.filter((a) => t.sourceSnapshots?.some((r) => eligible(r, a)));
}
export function routeNames(order: Transfer) {
    const concise = (name: string) => name.replace(/^cơ sở\s+(?=\p{L})/iu, '');
    const source = concise(order.sourceName || order.fromPlant?.name || 'Chưa rõ nơi đi');
    const target = concise(order.destinationName || order.toPlant?.name || 'Chưa rõ nơi nhận');
    if (order.fromPlantId === order.toPlantId && order.fromArea && order.toArea)
        return [order.fromArea, order.toArea + ' · ' + target];
    return [source, target];
}

export function pendingText(t: Transfer) {
    const p = t.progress;
    if (!p || t.workflowVersion !== 2) return t.toArea || 'Lệnh cũ';
    if (t.status === 'rejected' || t.status === 'cancelled') return t.rejectReason || t.cancelReason || 'Đã đóng';
    if (t.status === 'pending') return 'Chưa xuất máy';
    const info: string[] = [];
    const problem = t.sourceSnapshots?.find(outstanding);
    if (p.issues) info.push(problem?.issue?.reason || p.issues + ' chênh lệch');
    if (p.inTransit) info.push(p.inTransit + ' máy đang đi');
    if (p.waiting) info.push(p.waiting + (p.internal ? ' chờ bàn giao' : ' chờ xuất'));
    if (p.returned) info.push(p.returned + ' hoàn về');
    if (p.unsentClosed) info.push(p.unsentClosed + ' không xuất');
    return info.join(' · ') || 'Đã nhận đủ';
}
export function actionLabel(t: Transfer, a: MovementAction) {
    const n = t.sourceSnapshots?.filter((r) => eligible(r, a)).length;
    return n && ['receive', 'dispatch', 'internal'].includes(a)
        ? { receive: 'Nhận', dispatch: 'Xuất', internal: 'Bàn giao' }[a as 'receive' | 'dispatch' | 'internal'] +
              ' ' +
              n +
              ' máy'
        : actions[a];
}
export function stageLabel(t: Transfer) {
    const key = t.progress?.stage || t.status;
    return (
        (
            { ready: 'Chờ xuất', in_transit: 'Đang đi', internal: 'Chờ bàn giao', discrepancy: 'Chênh lệch' } as Record<
                string,
                string
            >
        )[key] ||
        stages[key] ||
        'Đã duyệt'
    );
}
