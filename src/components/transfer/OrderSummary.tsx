import {
    ArrowRight,
    CheckCheck,
    Clock3,
    Truck,
    AlertTriangle,
    Ban,
    Package,
    Warehouse,
    Factory,
    ArrowRightLeft,
} from 'lucide-react';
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
    const stage = order.progress?.stage || order.status;
    const Icon =
        stage === 'completed'
            ? CheckCheck
            : stage === 'discrepancy'
              ? AlertTriangle
              : stage === 'cancelled' || stage === 'rejected'
                ? Ban
                : stage === 'in_transit' || stage === 'partial'
                  ? Truck
                  : stage === 'ready'
                    ? Package
                    : Clock3;
    return (
        <span className='tr-badge' data-stage={stage}>
            <Icon size={15} aria-hidden />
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
const photos: Record<string, string> = {
    phuson: 'phu-son',
    csphuson: 'phu-son',
    haidang1: 'hai-dang-1',
    coso1: 'hai-dang-1',
    cs1: 'hai-dang-1',
};
function plantPhoto(name: string) {
    const key = name
        .toLocaleLowerCase('vi')
        .normalize('NFD')
        .replace(/\p{M}/gu, '')
        .replace(/đ/g, 'd')
        .replace(/[^a-z0-9]/g, '');
    return photos[key] || photos[key.replace(/^coso/, '')];
}
export function Journey({ order: t }: { order: Transfer }) {
    const internal = t.fromPlantId === t.toPlantId;
    const from = t.sourceName || t.fromPlant?.name || 'Chưa rõ nơi đi';
    const to = t.destinationName || t.toPlant?.name || 'Chưa rõ nơi nhận';
    const p = t.progress!;
    const RouteIcon = internal ? ArrowRightLeft : p.inTransit ? Truck : ArrowRight;
    const SiteIcon = internal ? Warehouse : Factory;
    function place(name: string, area: string | undefined, origin: boolean) {
        const photo = !internal && plantPhoto(name);
        return (
            <div className='tr-place'>
                {photo ? (
                    <img src={'/brand/' + photo + '.webp'} alt='' />
                ) : (
                    <div className='tr-site-icon'>
                        <SiteIcon size={27} aria-hidden />
                    </div>
                )}
                <div>
                    <small>{origin ? 'Nơi xuất' : 'Nơi nhận'}</small>
                    <b>{internal && area ? area : name.replace(/^cơ sở\s+(?=\p{L})/iu, '')}</b>
                    {area && <span>{internal ? name : area}</span>}
                </div>
            </div>
        );
    }
    return (
        <section className='tr-journey' aria-label='Tuyến điều chuyển'>
            {place(from, t.fromArea, true)}
            <div className='tr-track'>
                <RouteIcon size={19} aria-hidden />
                <span>{internal ? 'Nội bộ' : p.inTransit ? 'Đang giao' : stageLabel(t)}</span>
            </div>
            {place(to, t.toArea, false)}
        </section>
    );
}
