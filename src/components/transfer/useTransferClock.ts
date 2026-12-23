import { useEffect, useState } from 'react';
import type { Transfer } from '../../core/types';

export function useTransferClock() {
    const [now, setNow] = useState(Date.now);
    useEffect(() => {
        const id = window.setInterval(() => setNow(Date.now()), 60000);
        return () => window.clearInterval(id);
    }, []);
    return now;
}

export function isOverdue(order: Transfer, now: number) {
    return (
        !!order.expectedAt &&
        Date.parse(order.expectedAt) < now &&
        !!(order.progress?.waiting || order.progress?.inTransit || order.status === 'pending')
    );
}
