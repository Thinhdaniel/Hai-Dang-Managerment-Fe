import { lazy, Suspense, useState } from 'react';
import { Link, useSearchParams, useNavigate } from 'react-router-dom';
import { App, Button, Drawer, Pagination, Select, Spin, Tag, Empty } from 'antd';
import { MessageSquare, ScanQrCode, SlidersHorizontal, RefreshCw } from 'lucide-react';
import { useQuery, useQueryClient, useMutation } from '@tanstack/react-query';
import { transferService } from '../core/services/transfer.service';
import { plantService } from '../core/services';
import { useAuth } from '../core/contexts/AuthContext';
import { hasManagerAccess } from '../core/lib/permissions';
import { actions, choices, code, stages } from '../components/transfer/workflow';
import { transferStatusOptions } from '../core/constants/transfer';
import type { Asset, Transfer, TransferFilter } from '../core/types';
import ContextChatDrawer from '../components/chat/ContextChatDrawer';
import dayjs from 'dayjs';
import '../components/transfer/movement.css';

const Create = lazy(() => import('../components/transfer/TransferModal'));
const Scan = lazy(() => import('../components/transfer/ScanTransferModal'));
const queues = { todo: 'Cần xử lý', dispatch: 'Chờ xuất', receive: 'Chờ nhận', issue: 'Chênh lệch', all: 'Tất cả' };
export default function TransferList() {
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
    return (
        <main className='hd-transfer'>
            <section>
                <div className='hd-flex'>
                    <h1>Điều chuyển máy</h1>
                    {hasManagerAccess(role) && (
                        <div className='hd-tools'>
                            <Button icon={<ScanQrCode size={18} />} onClick={() => scan(true)}>
                                Quét QR
                            </Button>
                            <Button type='primary' onClick={() => navigate('/assets')}>
                                Chọn máy tạo lệnh
                            </Button>
                        </div>
                    )}
                </div>
                <div className='hd-tools'>
                    {Object.entries(queues).map(([k, label]) => (
                        <Button
                            type={queue === k ? 'primary' : 'default'}
                            ghost={queue === k}
                            key={k}
                            onClick={() => change({ queue: k })}
                        >
                            {label} · {query.data?.counts?.[k] ?? '…'}
                        </Button>
                    ))}
                </div>
                <form
                    className='hd-tools'
                    onSubmit={(e) => {
                        e.preventDefault();
                        change({ search: search.trim() });
                    }}
                >
                    <input
                        aria-label='Tìm lệnh'
                        placeholder='Mã lệnh, máy, thẻ, serial…'
                        value={search}
                        onChange={(e) => find(e.target.value)}
                    />
                    <Button htmlType='submit'>Tìm</Button>
                    <Button icon={<SlidersHorizontal size={16} />} onClick={() => filter(true)}>
                        Bộ lọc
                    </Button>
                    <Button aria-label='Tải lại' icon={<RefreshCw size={17} />} onClick={() => query.refetch()} />
                    {params.size > 0 && (
                        <Button
                            onClick={() => {
                                setParams({});
                                find('');
                            }}
                        >
                            Xóa lọc
                        </Button>
                    )}
                </form>
                {query.isLoading ? (
                    <Spin />
                ) : query.isError ? (
                    <Button onClick={() => query.refetch()}>Không tải được lệnh · Thử lại</Button>
                ) : !query.data?.data.length ? (
                    <Empty description='Không có lệnh phù hợp' />
                ) : (
                    query.data.data.map((t) => {
                        const p = t.progress,
                            a = choices(t, user)[0],
                            url = '/transfers/' + t.id + '?back=' + encodeURIComponent('?' + params.toString());
                        return (
                            <article className='hd-rows' key={t.id}>
                                <div>
                                    <Link to={url}>
                                        <b>{code(t)}</b>
                                    </Link>
                                    <div>
                                        {t.sourceName || t.fromPlant?.name} → {t.destinationName || t.toPlant?.name}
                                    </div>
                                    <small>
                                        {t.toArea} ·{' '}
                                        {t.transferDate ? dayjs(t.transferDate).format('DD/MM/YYYY') : 'Chưa ghi'}
                                    </small>
                                </div>
                                <div>
                                    <Tag color={p?.issues ? 'orange' : t.status === 'completed' ? 'green' : 'blue'}>
                                        {stages[p?.stage || t.status] || 'Đã duyệt'}
                                    </Tag>
                                    {t.expectedAt && (
                                        <small
                                            className={
                                                Date.parse(t.expectedAt) < Date.now() && !!(p?.waiting || p?.inTransit)
                                                    ? 'hd-warn'
                                                    : ''
                                            }
                                        >
                                            Hạn {dayjs(t.expectedAt).format('DD/MM HH:mm')}
                                        </small>
                                    )}
                                </div>
                                <div>
                                    {p && t.workflowVersion === 2 ? (
                                        <>
                                            <b>
                                                Đã nhận {p.received}/{p.planned}
                                            </b>
                                            <progress value={p.received} max={p.planned} />
                                            <small>
                                                Xuất {p.sent} · Đang đi {p.inTransit} · Lệch {p.issues}
                                            </small>
                                        </>
                                    ) : (
                                        <small>{t.assets?.length} máy · Lệnh cũ</small>
                                    )}
                                </div>
                                <div className='hd-flex'>
                                    <Button
                                        type={a ? 'primary' : 'default'}
                                        onClick={() => navigate(url + (a ? '&work=1' : ''))}
                                    >
                                        {a ? actions[a] : 'Xem chi tiết'}
                                    </Button>
                                    <Button
                                        aria-label='Trao đổi'
                                        icon={<MessageSquare size={17} />}
                                        onClick={() => talk(t)}
                                    />
                                </div>
                            </article>
                        );
                    })
                )}
                <Pagination
                    current={filters.page}
                    pageSize={15}
                    total={query.data?.total}
                    showSizeChanger={false}
                    hideOnSinglePage
                    onChange={(n) => change({ page: String(n) })}
                />
            </section>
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
                <div className='hd-transfer'>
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
