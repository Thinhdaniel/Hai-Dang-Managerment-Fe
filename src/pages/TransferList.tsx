import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { App, Button, Drawer, Pagination, Select, Spin, Input, Grid, Empty, Dropdown, Tooltip } from 'antd';
import {
    MessageSquare,
    ScanQrCode,
    SlidersHorizontal,
    RefreshCw,
    Plus,
    Search,
    ExternalLink,
    Ellipsis,
    ChevronDown,
} from 'lucide-react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { transferService } from '../core/services/transfer.service';
import { plantService } from '../core/services';
import { useAuth } from '../core/contexts/AuthContext';
import { hasManagerAccess } from '../core/lib/permissions';
import { actionLabel, choices, code, pendingText, operates } from '../components/transfer/workflow';
import { isOverdue, useTransferClock } from '../components/transfer/useTransferClock';
import { transferStatusOptions } from '../core/constants/transfer';
import type { Asset, Transfer, TransferFilter, MovementAction } from '../core/types';
import ContextChatDrawer from '../components/chat/ContextChatDrawer';
import dayjs from 'dayjs';
import '../components/transfer/movement.css';
import '../components/transfer/orders.css';
import { RouteTitle, Received, OrderBadge } from '../components/transfer/OrderSummary';
import TransferWorkspace from '../components/transfer/TransferWorkspace';
import MovementPanel from '../components/transfer/MovementPanel';

const Create = lazy(() => import('../components/transfer/TransferModal'));
const Scan = lazy(() => import('../components/transfer/ScanTransferModal'));
const queues = { all: 'Tất cả', todo: 'Cần xử lý', dispatch: 'Chờ xuất', receive: 'Chờ nhận', issue: 'Chênh lệch' };
export default function TransferList() {
    const now = useTransferClock();
    const { user, role } = useAuth(),
        { message } = App.useApp(),
        client = useQueryClient(),
        navigate = useNavigate();
    const [params, setParams] = useSearchParams();
    const [drawer, filter] = useState(false),
        [scanner, scan] = useState(false),
        [assets, select] = useState<Asset[]>([]),
        [chat, talk] = useState<Transfer>();
    const [search, find] = useState(params.get('search') || '');
    const change = (patch: Record<string, string | undefined>) => {
        const next = new URLSearchParams(params);
        next.delete('page');
        for (const [k, v] of Object.entries(patch)) {
            if (v) next.set(k, v);
            else next.delete(k);
        }
        setParams(next, { replace: true });
    };
    const queue = params.get('queue') || (role === 'manager' ? 'todo' : 'all');
    const filters: TransferFilter = {
        queue,
        page: Number(params.get('page')) || 1,
        limit: 15,
        search: params.get('search') || undefined,
        fromPlantId: params.get('fromPlantId') || undefined,
        toPlantId: params.get('toPlantId') || undefined,
        status: (params.get('status') || undefined) as TransferFilter['status'],
        kind: params.get('kind') || undefined,
        overdue: params.get('overdue') === 'true',
        from: params.get('from') || undefined,
        to: params.get('to') || undefined,
    };
    const plants = useQuery({ queryKey: ['plants'], queryFn: () => plantService.getAll() }).data || [];
    const query = useQuery({
        queryKey: ['transfers', user?.id, filters],
        queryFn: () => transferService.getAll(filters),
    });
    const create = useMutation({
        mutationFn: transferService.create,
        onSuccess: (t) => {
            void client.invalidateQueries();
            navigate('/transfers/' + t.id);
        },
    });

    const [selected, preview] = useState<string>();
    const [task, start] = useState<{ order: Transfer; action: MovementAction }>();
    const working = useQuery({
        queryKey: ['transfer', task?.order.id],
        queryFn: () => transferService.getById(task!.order.id),
        enabled: !!task,
    });
    const wide = Grid.useBreakpoint().lg;
    const detail = useQuery({
        queryKey: ['transfer', selected],
        queryFn: () => transferService.getById(selected!),
        enabled: !!selected,
    });
    const url = (id: string) => '/transfers/' + id + '?back=' + encodeURIComponent('?' + params.toString());
    const filtered = ['fromPlantId', 'toPlantId', 'kind', 'overdue', 'status', 'from', 'to'].filter((k) =>
        params.has(k)
    ).length;
    const openOrder = (t: Transfer) => {
        if (wide && t.workflowVersion === 2) preview(t.id);
        else navigate(url(t.id));
    };
    const tabs = Object.entries(queues);
    return (
        <main className='tr-page'>
            <div className='tr-between tr-heading'>
                <h1>Điều chuyển máy</h1>
                {hasManagerAccess(role) && (
                    <div className='tr-tools'>
                        <Tooltip title='Tạo lệnh bằng QR'>
                            <Button aria-label='Quét QR' icon={<ScanQrCode size={18} />} onClick={() => scan(true)}>
                                <span>Quét QR</span>
                            </Button>
                        </Tooltip>
                        <Button
                            type='primary'
                            aria-label='Tạo lệnh'
                            icon={<Plus size={18} />}
                            onClick={() => navigate('/assets')}
                        >
                            <span>Tạo lệnh</span>
                        </Button>
                    </div>
                )}
            </div>
            <div className='tr-surface'>
                <nav className='tr-tabs' aria-label='Nhóm điều chuyển'>
                    {tabs.map(([k, v]) => (
                        <button
                            key={k}
                            className={k === 'all' || k === 'todo' ? '' : 'tr-more-tab'}
                            aria-current={queue === k ? 'page' : undefined}
                            onClick={() => change({ queue: k })}
                        >
                            {v}
                            <span>{query.data?.counts?.[k] ?? '…'}</span>
                        </button>
                    ))}
                    <Dropdown
                        trigger={['click']}
                        menu={{
                            selectedKeys: [queue],
                            items: [
                                ...tabs.map(([key, v]) => ({
                                    key,
                                    label: v + ' · ' + (query.data?.counts?.[key] ?? '…'),
                                })),
                                { key: 'refresh', icon: <RefreshCw size={16} />, label: 'Tải lại' },
                            ],
                            onClick: ({ key }) => (key === 'refresh' ? void query.refetch() : change({ queue: key })),
                        }}
                    >
                        <button className='tr-queues' aria-label='Chọn nhóm lệnh'>
                            <ChevronDown size={19} />
                        </button>
                    </Dropdown>
                </nav>
                <form
                    className='tr-toolbar'
                    onSubmit={(e) => {
                        e.preventDefault();
                        change({ search: search.trim() });
                    }}
                >
                    <Input
                        allowClear
                        aria-label='Tìm lệnh'
                        placeholder='Mã lệnh, máy, thẻ, serial…'
                        value={search}
                        onChange={(e) => {
                            find(e.target.value);
                            if (!e.target.value) change({ search: undefined });
                        }}
                        suffix={
                            <button type='submit' aria-label='Tìm'>
                                <Search size={18} />
                            </button>
                        }
                    />
                    <Button aria-label='Bộ lọc' icon={<SlidersHorizontal size={17} />} onClick={() => filter(true)}>
                        <span>Bộ lọc</span>
                        {!!filtered && filtered}
                    </Button>
                    {(filtered > 0 || filters.search) && (
                        <Button
                            type='link'
                            onClick={() => {
                                setParams({ queue }, { replace: true });
                                find('');
                            }}
                        >
                            Xóa lọc
                        </Button>
                    )}
                    <div className='tr-end'>
                        {query.data && <small>{query.data.total} lệnh</small>}
                        <Button
                            type='text'
                            aria-label='Tải lại'
                            loading={query.isFetching}
                            icon={<RefreshCw size={16} />}
                            onClick={() => query.refetch()}
                        />
                    </div>
                </form>
                {queue !== 'all' && queue !== 'todo' && (
                    <b className='tr-selected'>
                        {queues[queue as keyof typeof queues]} · {query.data?.total ?? '…'}
                    </b>
                )}
                {query.isLoading ? (
                    <div className='tr-empty'>
                        <Spin />
                    </div>
                ) : query.isError ? (
                    <div className='tr-empty'>
                        <Button onClick={() => query.refetch()}>Không tải được lệnh · Thử lại</Button>
                    </div>
                ) : !query.data?.data.length ? (
                    <Empty className='tr-empty' description='Không có lệnh phù hợp' />
                ) : (
                    <table className='tr-orders'>
                        <thead>
                            <tr>
                                {['Lệnh / Tuyến', 'Hạn nhận', 'Trạng thái', 'Đã nhận', 'Còn lại', 'Thao tác'].map(
                                    (x) => (
                                        <th key={x}>{x}</th>
                                    )
                                )}
                            </tr>
                        </thead>
                        <tbody>
                            {query.data.data.map((t) => {
                                const p = t.progress;
                                const available = t.workflowVersion === 2 ? choices(t, user) : [];
                                const action =
                                    queue === 'dispatch'
                                        ? available.find((a) => a === 'internal' || a === 'dispatch')
                                        : queue === 'issue' && available.includes('resolve')
                                          ? 'resolve'
                                          : available[0];
                                const late = isOverdue(t, now);
                                const key = code(t);
                                return (
                                    <tr key={t.id} className={selected === t.id ? 'tr-current' : ''}>
                                        <td className='tr-name'>
                                            <button onClick={() => openOrder(t)}>
                                                <span className='tr-code'>{key}</span>
                                                <RouteTitle order={t} />
                                            </button>
                                        </td>
                                        <td className={'tr-date' + (late ? ' tr-late' : '')}>
                                            {t.expectedAt ? (
                                                <>
                                                    <b>
                                                        {late ? 'Quá hạn · ' : ''}
                                                        {dayjs(t.expectedAt).format('HH:mm')}
                                                    </b>{' '}
                                                    <small>{dayjs(t.expectedAt).format('DD/MM/YYYY')}</small>
                                                </>
                                            ) : (
                                                <small>Chưa đặt hạn</small>
                                            )}
                                        </td>
                                        <td className='tr-state'>
                                            <OrderBadge order={t} />
                                        </td>
                                        <td className='tr-progress'>
                                            <Received order={t} />
                                        </td>
                                        <td className={'tr-rest' + (p?.issues ? ' tr-alert' : '')}>{pendingText(t)}</td>
                                        <td className='tr-cta'>
                                            <div className='tr-tools'>
                                                <Button
                                                    className={action ? 'tr-ready' : ''}
                                                    type={action ? 'primary' : 'default'}
                                                    onClick={() =>
                                                        action ? start({ order: t, action }) : openOrder(t)
                                                    }
                                                >
                                                    {action
                                                        ? actionLabel(t, action)
                                                        : t.status === 'pending' && operates(user, t.fromPlantId)
                                                          ? 'Xem duyệt'
                                                          : 'Chi tiết'}
                                                </Button>
                                                <Dropdown
                                                    trigger={['click']}
                                                    menu={{
                                                        items: [
                                                            {
                                                                key: 'detail',
                                                                label: 'Mở chi tiết',
                                                                icon: <ExternalLink size={16} />,
                                                                onClick: () => navigate(url(t.id)),
                                                            },
                                                            {
                                                                key: 'chat',
                                                                label: 'Trao đổi',
                                                                icon: <MessageSquare size={16} />,
                                                                onClick: () => talk(t),
                                                            },
                                                        ],
                                                    }}
                                                >
                                                    <Button
                                                        type='text'
                                                        aria-label={'Thêm thao tác ' + key}
                                                        icon={<Ellipsis size={18} />}
                                                    />
                                                </Dropdown>
                                            </div>
                                        </td>
                                    </tr>
                                );
                            })}
                        </tbody>
                    </table>
                )}
                <Pagination
                    current={filters.page}
                    pageSize={15}
                    total={query.data?.total}
                    showSizeChanger={false}
                    hideOnSinglePage
                    onChange={(n) => change({ page: String(n) })}
                />
            </div>
            <Drawer
                open={!!selected}
                destroyOnHidden
                size={640}
                onClose={() => preview(undefined)}
                title='Chi tiết điều chuyển'
                extra={
                    selected && (
                        <Link to={url(selected)} className='tr-back'>
                            Mở rộng <ExternalLink size={16} />
                        </Link>
                    )
                }
                styles={{ body: { padding: 0 } }}
            >
                {detail.isLoading ? (
                    <div className='tr-empty'>
                        <Spin />
                    </div>
                ) : detail.isError ? (
                    <Button onClick={() => detail.refetch()}>Không tải được lệnh · Thử lại</Button>
                ) : (
                    detail.data?.progress && <TransferWorkspace key={selected} order={detail.data} embedded />
                )}
            </Drawer>
            {task && (
                <MovementPanel
                    order={
                        working.data && (working.data.revision ?? 0) >= (task.order.revision ?? 0)
                            ? working.data
                            : task.order
                    }
                    action={task.action}
                    onClose={() => start(undefined)}
                />
            )}
            <Drawer
                title='Lọc lệnh'
                open={drawer}
                onClose={() => filter(false)}
                footer={
                    <Button block type='primary' size='large' onClick={() => filter(false)}>
                        Xem kết quả
                    </Button>
                }
            >
                <div className='hd-transfer tr-filters'>
                    <div className='hd-tools' style={{ flexDirection: 'column' }}>
                        {['fromPlantId', 'toPlantId', 'status', 'kind'].map((k, i) => (
                            <Select
                                key={k}
                                allowClear
                                placeholder={['Cơ sở đi', 'Cơ sở nhận', 'Trạng thái', 'Loại chuyển'][i]}
                                value={params.get(k) || undefined}
                                onChange={(v) => change({ [k]: v })}
                                options={
                                    i < 2
                                        ? plants.map((p) => ({ value: p.id, label: p.name }))
                                        : i === 2
                                          ? transferStatusOptions
                                          : [
                                                { value: 'internal', label: 'Nội bộ' },
                                                { value: 'external', label: 'Liên cơ sở' },
                                            ]
                                }
                            />
                        ))}
                        {['from', 'to'].map((k, i) => (
                            <label key={k}>
                                {i ? 'Đến ngày' : 'Từ ngày'}
                                <input
                                    type='date'
                                    value={params.get(k) ? dayjs(params.get(k)).format('YYYY-MM-DD') : ''}
                                    onChange={(e) =>
                                        change({
                                            [k]: e.target.value
                                                ? (i
                                                      ? dayjs(e.target.value).endOf('day')
                                                      : dayjs(e.target.value)
                                                  ).toISOString()
                                                : undefined,
                                        })
                                    }
                                />
                            </label>
                        ))}
                        <Button
                            type={filters.overdue ? 'primary' : 'default'}
                            onClick={() => change({ overdue: filters.overdue ? undefined : 'true' })}
                        >
                            Quá hạn nhận
                        </Button>
                    </div>
                </div>
            </Drawer>
            <Suspense fallback={<Spin />}>
                {scanner && (
                    <Scan
                        open
                        onClose={() => scan(false)}
                        onProceed={(items) => {
                            scan(false);
                            select(items);
                        }}
                    />
                )}
                {!!assets.length && (
                    <Create
                        open
                        asset={assets[0]}
                        assets={assets}
                        plants={plants}
                        submitting={create.isPending}
                        onClose={() => select([])}
                        onSubmit={async (body) => {
                            try {
                                await create.mutateAsync(body);
                            } catch {
                                message.error('Chưa tạo được lệnh');
                            }
                        }}
                    />
                )}
            </Suspense>
            {chat && (
                <ContextChatDrawer
                    open
                    contextId={chat.id}
                    contextType='transfer'
                    title='Trao đổi điều chuyển'
                    subtitle={code(chat)}
                    onClose={() => talk(undefined)}
                />
            )}
        </main>
    );
}
