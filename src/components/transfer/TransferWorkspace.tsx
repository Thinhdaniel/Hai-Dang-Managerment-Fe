import { useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { App, Button, Image, Input, Pagination, Tag } from 'antd';
import { ArrowLeft, ArrowRight, FileSpreadsheet, ScanQrCode } from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useAuth } from '../../core/contexts/AuthContext';
import { transferService } from '../../core/services/transfer.service';
import type { Transfer, MovementAction } from '../../core/types';
import { ASSET_STATUS_LABEL } from '../../core/constants';
import { actions, choices, code, globalRole, operates, outstanding, stages } from './workflow';
import MovementPanel from './MovementPanel';

const dt = (v?: string) => (v ? dayjs(v).format('HH:mm · DD/MM/YYYY') : 'Chưa ghi');
const names: Record<string, string> = {
    ...actions,
    create: 'Tạo lệnh',
    approve: 'Duyệt lệnh',
    reject: 'Từ chối',
    cancel: 'Hủy lệnh',
};
export default function TransferWorkspace({ order: t }: { order: Transfer }) {
    const { user } = useAuth(),
        { message, modal } = App.useApp(),
        client = useQueryClient();
    const [params] = useSearchParams(),
        focus = params.get('asset') || undefined;
    const p = t.progress!,
        allowed = choices(t, user);
    const rows = t.sourceSnapshots || [],
        events = t.events || [];
    const hasInstall =
        operates(user, t.toPlantId) &&
        rows.some(
            (r) =>
                r.assetId === focus &&
                t.assets?.some((m) => m.id === focus && m.pendingInstallTransferId === t.id && !m.hasOpenTransfer)
        );
    const [action, open] = useState<MovementAction | undefined>(() =>
        hasInstall ? 'install' : params.has('work') ? allowed[0] : undefined
    );
    const [search, find] = useState(''),
        [filter, choose] = useState('all'),
        [page, setPage] = useState(1);
    const shown = rows
        .filter(
            (r) =>
                [r.name, r.machineCode, r.legacyTagNumber, r.serial].some((x) =>
                    x?.toLowerCase().includes(search.trim().toLowerCase())
                ) &&
                (filter === 'all' ||
                    (filter === 'issue'
                        ? outstanding(r)
                        : filter === 'received'
                          ? r.receivedAt
                          : r.sentAt && !r.receivedAt && !r.closedAt))
        )
        .sort(
            (a, b) =>
                Number((!!a.receivedAt && !outstanding(a)) || !!a.closedAt) -
                Number((!!b.receivedAt && !outstanding(b)) || !!b.closedAt)
        );
    function decide(k: 'approve' | 'reject' | 'cancel') {
        let reason = '';
        modal.confirm({
            title: names[k] + ' ' + code(t) + '?',
            content:
                k === 'approve' ? (
                    'Duyệt chỉ giữ máy, chưa thay đổi vị trí.'
                ) : (
                    <Input.TextArea placeholder='Lý do' onChange={(e) => (reason = e.target.value.trim())} />
                ),
            okText: names[k],
            cancelText: 'Quay lại',
            onOk: async () => {
                if (k !== 'approve' && !reason) {
                    message.warning('Cần nhập lý do');
                    throw Error('Thiếu lý do');
                }
                const updated =
                    k === 'approve' ? await transferService.approve(t.id) : await transferService[k](t.id, reason);
                client.setQueryData(['transfer', t.id], updated);
                void client.invalidateQueries();
            },
        });
    }
    const track = [
        ['create', 'Tạo lệnh'],
        ['approve', 'Duyệt lệnh'],
        ['dispatch', 'Đã xuất ' + p.sent + '/' + p.planned],
        ['receive', 'Đã nhận ' + p.received + '/' + p.planned],
    ];
    return (
        <main className='hd-transfer'>
            <div className='hd-flex' style={{ marginBottom: 12 }}>
                <Link to={'/transfers' + (params.get('back') || '')}>
                    <ArrowLeft size={17} style={{ display: 'inline' }} /> Chuyển máy
                </Link>
                <b>{code(t)}</b>
            </div>
            <section>
                <div className='hd-flex'>
                    <h1>
                        {t.sourceName} <ArrowRight style={{ display: 'inline' }} /> {t.destinationName}
                    </h1>
                    <Tag color={p.issues ? 'orange' : t.status === 'completed' ? 'green' : 'blue'}>
                        {stages[p.stage]}
                    </Tag>
                </div>
                <small>
                    {t.expectedAt ? 'Hạn nhận ' + dt(t.expectedAt) : 'Dự kiến xuất ' + dt(t.transferDate)} ·{' '}
                    {t.toArea || 'Chưa chỉ định khu vực'}
                </small>
                <div className='hd-track'>
                    {track.map(([k, title]) => {
                        const event = events
                            .filter(
                                (e) =>
                                    e.action === k || (['dispatch', 'receive'].includes(k) && e.action === 'internal')
                            )
                            .at(-1);
                        return (
                            <div key={k} className={event ? 'done' : ''}>
                                <b>{title}</b>
                                <small>
                                    {event ? dayjs(event.occurredAt).format('HH:mm') + ' · ' + event.actorName : '—'}
                                </small>
                            </div>
                        );
                    })}
                </div>
                <progress value={p.received} max={p.planned} />
                <div>
                    {p.waiting} chờ xuất · {p.inTransit} đang đi · {p.issues} chênh lệch{' '}
                    {p.returned > 0 && ' · ' + p.returned + ' hoàn về'}{' '}
                    {p.unsentClosed > 0 && ' · ' + p.unsentClosed + ' không xuất'}
                </div>
                <div className='hd-tools'>
                    {t.status === 'pending' && operates(user, t.fromPlantId) && (
                        <>
                            <Button type='primary' onClick={() => decide('approve')}>
                                Duyệt lệnh
                            </Button>
                            <Button onClick={() => decide('reject')}>Từ chối</Button>
                            {globalRole(user) && (
                                <Button danger onClick={() => decide('cancel')}>
                                    Hủy lệnh
                                </Button>
                            )}
                        </>
                    )}
                    {allowed.slice(0, 1).map((a, i) => (
                        <Button
                            key={a}
                            type={i ? 'default' : 'primary'}
                            icon={!i && <ScanQrCode size={18} />}
                            onClick={() => open(a)}
                        >
                            {actions[a]}
                        </Button>
                    ))}
                </div>
                <details>
                    <summary>Thao tác và thông tin lệnh</summary>
                    <div className='hd-tools'>
                        {allowed.slice(1).map((a) => (
                            <Button key={a} onClick={() => open(a)}>
                                {actions[a]}
                            </Button>
                        ))}
                        {['approved', 'completed'].includes(t.status) && (
                            <Button
                                icon={<FileSpreadsheet size={17} />}
                                onClick={() => transferService.exportStockOutXlsx(t.id, code(t))}
                            >
                                {p.sent ? 'Phiếu xuất kho' : 'Bản dự kiến'}
                            </Button>
                        )}
                    </div>
                    {t.reason}
                    <p>{t.note}</p>
                </details>
                {t.rejectReason || t.cancelReason}
            </section>
            <section>
                <b>Máy trong lệnh · {p.planned}</b>
                <details className='hd-machine-filter'>
                    <summary>Tìm và lọc máy</summary>
                    <div className='hd-tools'>
                        <input
                            placeholder='Mã máy, thẻ, serial…'
                            value={search}
                            onChange={(e) => {
                                find(e.target.value);
                                setPage(1);
                            }}
                        />
                        {Object.entries({
                            all: 'Tất cả',
                            road: 'Đang đi',
                            received: 'Đã nhận',
                            issue: 'Chênh lệch',
                        }).map(([k, v]) => (
                            <Button
                                key={k}
                                type={filter === k ? 'primary' : 'default'}
                                ghost={filter === k}
                                onClick={() => {
                                    choose(k);
                                    setPage(1);
                                }}
                            >
                                {v}
                            </Button>
                        ))}
                    </div>
                </details>
                {!shown.length && <p>Không có máy phù hợp.</p>}
                {shown.slice((page - 1) * 10, page * 10).map((r) => {
                    const state = r.finalStatus || r.receiveStatus;
                    return (
                        <div key={r.assetId} className='hd-rows'>
                            <div>
                                <b>{r.name}</b>
                                <br />
                                <Link to={'/assets/' + r.assetId}>{r.machineCode}</Link>
                                <small>
                                    Serial: {r.serial || 'Chưa ghi'} · Thẻ {r.legacyTagNumber || '—'}
                                </small>
                            </div>
                            <div>
                                {r.area || '—'} → {r.receiveArea || t.toArea || 'Chưa xác định'}
                                <small>
                                    {r.status && ASSET_STATUS_LABEL[r.status]}{' '}
                                    {state && ' → ' + ASSET_STATUS_LABEL[state]}
                                </small>
                            </div>
                            <div>
                                <Tag color={outstanding(r) ? 'orange' : r.receivedAt ? 'green' : 'blue'}>
                                    {r.closedAt
                                        ? r.sentAt
                                            ? 'Hoàn về'
                                            : 'Không xuất'
                                        : outstanding(r)
                                          ? 'Chênh lệch'
                                          : r.receivedAt
                                            ? 'Đã nhận'
                                            : r.sentAt
                                              ? 'Đang đi'
                                              : stages[t.status] || 'Chờ xuất'}
                                </Tag>
                                <small>
                                    {r.receivedBy} {r.receivedAt && dt(r.receivedAt)}
                                </small>
                            </div>
                            <div>
                                {r.issue && (
                                    <p>
                                        {r.issue.reason} · {r.issue.owner} · {dt(r.issue.dueAt)}{' '}
                                        {r.issue.resolvedAt && ' · Đã xử lý'}
                                    </p>
                                )}
                                {!!r.kitParts?.length && (
                                    <details>
                                        <summary>{r.kitParts.length} linh kiện</summary>
                                        {r.kitParts.map((x) => (
                                            <p key={x.id}>
                                                {x.name}: {x.actual ?? '—'}/{x.quantity} {x.unit}{' '}
                                                {x.final != null && ' · Sau xử lý ' + x.final}
                                            </p>
                                        ))}
                                    </details>
                                )}
                                {r.installedAt && <small>Đã lắp {dt(r.installedAt)}</small>}
                            </div>
                        </div>
                    );
                })}
                <Pagination
                    current={page}
                    pageSize={10}
                    total={shown.length}
                    onChange={setPage}
                    hideOnSinglePage
                    showSizeChanger={false}
                />
                {!!t.unallocated?.length && (
                    <details>
                        <summary>Chưa phân bộ · Không đi theo máy</summary>
                        {t.unallocated.map((x, i) => (
                            <p key={i}>
                                {x.batchCode} · {x.name}: {x.quantity} {x.unit}
                            </p>
                        ))}
                    </details>
                )}
            </section>
            <section>
                <details>
                    <summary>Chứng từ và ảnh bàn giao</summary>
                    <Image.PreviewGroup>
                        {events.flatMap(
                            (e) =>
                                e.images?.map((url) => (
                                    <Image width={100} key={url} src={url} alt={names[e.action]} />
                                )) || []
                        )}
                    </Image.PreviewGroup>
                    {!events.some((e) => e.images?.length) && 'Chưa có ảnh'}
                </details>
                <details>
                    <summary>Nhật ký · {events.length}</summary>
                    {events
                        .slice()
                        .reverse()
                        .map((e) => (
                            <div key={e.requestId}>
                                <b>
                                    {names[e.action]} · {e.actorName}
                                </b>{' '}
                                · {dt(e.occurredAt)}
                                <small>
                                    Ghi lúc {dt(e.recordedAt)} · {e.person} {e.carrier} {e.note}
                                </small>
                                <p>
                                    {rows
                                        .filter((r) => e.assetIds.includes(r.assetId))
                                        .map((r) => r.machineCode)
                                        .join(', ')}
                                </p>
                            </div>
                        ))}
                </details>
            </section>
            {action && (
                <MovementPanel key={action} action={action} order={t} focus={focus} onClose={() => open(undefined)} />
            )}
        </main>
    );
}
