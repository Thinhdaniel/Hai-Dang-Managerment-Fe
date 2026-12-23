import { ArrowRight } from 'lucide-react';
import type { Transfer } from '../../core/types';
import { routeNames, stageLabel } from './workflow';

export function RouteTitle({ order }: { order: Transfer }) {
    const [from, to] = routeNames(order);
    return (
        <span className='tr-route'>
            {from} <ArrowRight aria-label='đến' size={16} /> {to}
        </span>
    );
}
export function OrderBadge({ order }: { order: Transfer }) {
    return (
        <span className='tr-badge' data-stage={order.progress?.stage || order.status}>
            {stageLabel(order)}
        </span>
    );
}
export function Received({ order }: { order: Transfer }) {
    const p = order.progress;
    if (!p || order.workflowVersion !== 2)
        return <span>{p?.planned ?? order.assets?.length ?? '—'} máy · Lệnh cũ</span>;
    return (
        <div className='tr-received'>
            <b>
                <span>Đã nhận </span>
                {p.received}/{p.planned}
                <em> máy</em>
            </b>
            <progress aria-label='Số máy đã nhận' value={p.received} max={p.planned} />
        </div>
    );
}
