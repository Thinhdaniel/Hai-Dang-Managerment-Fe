import { useState } from 'react';
import { isOverdue, useTransferClock } from './useTransferClock';
import { Link, useSearchParams } from 'react-router-dom';
import { App, Button, Image, Input, Pagination } from 'antd';
import {
    ArrowLeft,
    FileSpreadsheet,
    PackageCheck,
    ChevronDown,
    History,
    Files,
    Truck,
    Info,
    Search,
} from 'lucide-react';
import { useQueryClient } from '@tanstack/react-query';
import dayjs from 'dayjs';
import { useAuth } from '../../core/contexts/AuthContext';
import { transferService } from '../../core/services/transfer.service';
import type { Transfer, MovementAction } from '../../core/types';
import { ASSET_STATUS_LABEL } from '../../core/constants';
import {
    actions,
    choices,
    code,
    globalRole,
    operates,
    outstanding,
    stages,
    actionLabel,
    pendingText,
} from './workflow';
import { RouteTitle, OrderBadge, Received } from './OrderSummary';
import './orders.css';
import MovementPanel from './MovementPanel';

const dt = (v?: string) => (v ? dayjs(v).format('HH:mm · DD/MM/YYYY') : 'Chưa ghi');
const names: Record<string, string> = {
    ...actions,
    create: 'Tạo lệnh',
    approve: 'Duyệt lệnh',
    reject: 'Từ chối',
    cancel: 'Hủy lệnh',
};
export default function TransferWorkspace({ order: t, embedded = false }: { order: Transfer; embedded?: boolean }) {
    const { user } = useAuth(),
        { message, modal } = App.useApp(),
        client = useQueryClient();
    const late = isOverdue(t, useTransferClock());
    const [params] = useSearchParams(),
        focus = embedded ? undefined : params.get('asset') || undefined;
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
        hasInstall ? 'install' : !embedded && params.has('work') ? allowed[0] : undefined
    );
    const [search, find] = useState(''),
        [filter, choose] = useState('current'),
        [page, setPage] = useState(1);
    const remaining = rows.filter((r) => !r.closedAt && (!r.receivedAt || outstanding(r)));
    const current = remaining.length && remaining.length < rows.length ? remaining : rows;
    const filtered = filter === 'current' && !search ? current : rows;
    const shown = filtered
        .filter(
            (r) =>
                (!search ||
                    [r.name, r.machineCode, r.legacyTagNumber, r.serial].some((x) =>
                        x?.toLowerCase().includes(search.trim().toLowerCase())
                    )) &&
                (filter === 'current' ||
                    filter === 'all' ||
                    (filter === 'issue'
                        ? outstanding(r)
                        : filter === 'received'
                          ? r.receivedAt
                          : r.sentAt && !r.receivedAt && !r.closedAt))
        )
        .sort(
            (a, b) =>
                Number(!!a.closedAt || (!!a.receivedAt && !outstanding(a))) -
                Number(!!b.closedAt || (!!b.receivedAt && !outstanding(b)))
        );
    const activePage = Math.min(page, Math.max(1, Math.ceil(shown.length / 10)));
    const [queryOpen, setQueryOpen] = useState(false);
    const [exporting, setExporting] = useState(false);
    const exportSheet = async () => {
        setExporting(true);
        try {
            await transferService.exportStockOutXlsx(t.id, code(t));
        } catch {
            message.error('Không tải được phiếu xuất kho.');
        } finally {
            setExporting(false);
        }
    };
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
    const primary = allowed[0];
    const approved = t.status === 'approved' || t.status === 'completed';
    const canApprove = t.status === 'pending' && operates(user, t.fromPlantId);
    const mainAction = canApprove ? (
        <Button type='primary' onClick={() => decide('approve')}>
            Duyệt lệnh
        </Button>
    ) : primary ? (
        <Button type='primary' icon={<PackageCheck size={18} />} onClick={() => open(primary)}>
            {actionLabel(t, primary)}
        </Button>
    ) : null;
    const infoTitle =
        filter === 'received'
            ? 'Máy đã nhận'
            : filter === 'current' && !search && remaining.length
              ? p.issues
                  ? 'Máy cần xử lý'
                  : p.inTransit && !p.waiting
                    ? 'Máy chưa nhận'
                    : p.inTransit && p.waiting
                      ? 'Máy chưa hoàn tất'
                      : t.status === 'approved'
                        ? 'Máy chờ giao'
                        : 'Máy trong lệnh'
              : 'Máy trong lệnh';
    return (
        <div
            className={
                'tr-detail' +
                (shown.length === 1 && filter === 'current' && !search ? ' single' : '') +
                (embedded ? ' is-preview' : '')
            }
        >
            {!embedded && (
                <Link
                    className='tr-back'
                    to={'/transfers' + (params.get('back')?.startsWith('?') ? params.get('back') : '')}
                >
                    <ArrowLeft size={17} />
                    Điều chuyển máy
                </Link>
            )}
            <div className='tr-surface'>
                <div className='tr-overview'>
                    <div className='tr-between'>
                        <strong className='tr-code'>{code(t)}</strong>
                        <OrderBadge order={t} />
                    </div>
                    <h2>
                        <RouteTitle order={t} />
                    </h2>
                    <div className='tr-meta'>
                        <Truck size={16} />
                        Đã xuất {p.sent}/{p.planned} máy <span>·</span>{' '}
                        {t.expectedAt ? (
                            <span className={late ? 'tr-late' : ''}>
                                {late ? 'Quá hạn' : 'Hạn nhận'} {dt(t.expectedAt)}
                            </span>
                        ) : (
                            'Ngày dự kiến ' + (t.transferDate ? dayjs(t.transferDate).format('DD/MM/YYYY') : 'chưa ghi')
                        )}
                    </div>
                    {t.status !== 'cancelled' && t.status !== 'rejected' ? (
                        <div className='tr-summary'>
                            <Received order={t} />
                            <span className={p.issues ? 'tr-alert' : ''}>{pendingText(t)}</span>
                        </div>
                    ) : (
                        <p>{t.rejectReason || t.cancelReason}</p>
                    )}
                    {mainAction && <div className='tr-actions'>{mainAction}</div>}
                </div>
                <div className='tr-band'>
                    <b>
                        {infoTitle} · {shown.length}
                    </b>
                    <Button
                        type='text'
                        aria-label='Tìm và lọc máy'
                        aria-expanded={queryOpen}
                        icon={<Search size={18} />}
                        onClick={() => setQueryOpen(!queryOpen)}
                    />
                </div>
                {(queryOpen || search || filter !== 'current') && (
                    <div className='tr-find'>
                        <Input
                            allowClear
                            aria-label='Tìm máy'
                            placeholder='Mã máy, thẻ, serial…'
                            value={search}
                            onChange={(e) => {
                                find(e.target.value);
                                setPage(1);
                            }}
                        />
                        <select
                            aria-label='Trạng thái máy trong lệnh'
                            value={filter}
                            onChange={(e) => {
                                choose(e.target.value);
                                setPage(1);
                            }}
                        >
                            <option value='current'>{remaining.length ? 'Cần xử lý' : 'Trong lệnh'}</option>
                            <option value='all'>Tất cả ({rows.length})</option>
                            <option value='road'>Đang đi ({p.inTransit})</option>
                            <option value='received'>Đã nhận ({p.received})</option>
                            <option value='issue'>Chênh lệch ({p.issues})</option>
                        </select>
                    </div>
                )}
                {!shown.length && <p className='tr-empty'>Không có máy phù hợp.</p>}
                {shown.slice((activePage - 1) * 10, activePage * 10).map((r) => {
                    const state = r.finalStatus || r.receiveStatus;
                    const machine = t.assets?.find((m) => m.id === r.assetId);
                    const status = r.closedAt
                        ? r.sentAt
                            ? 'Hoàn về'
                            : 'Không xuất'
                        : outstanding(r)
                          ? 'Chênh lệch'
                          : r.receivedAt
                            ? 'Đã nhận'
                            : r.sentAt
                              ? 'Đang đi'
                              : p.internal && t.status === 'approved'
                                ? 'Chờ bàn giao'
                                : stages[t.status] || 'Chờ xuất';
                    return (
                        <div className='tr-machine' key={r.assetId}>
                            <div className='tr-ident'>
                                {machine?.imageUrl && (
                                    <Image
                                        width={58}
                                        height={58}
                                        style={{ objectFit: 'cover', borderRadius: 6 }}
                                        src={machine.imageUrl}
                                        alt={r.name}
                                    />
                                )}
                                <div>
                                    <b>{r.name}</b>
                                    {r.legacyTagNumber && <span className='tr-tag'>Thẻ {r.legacyTagNumber}</span>}
                                    <Link className='tr-code' to={'/assets/' + r.assetId}>
                                        {r.machineCode}
                                    </Link>
                                    <small>Serial: {r.serial || 'Chưa ghi'}</small>
                                </div>
                            </div>
                            <div className='tr-location'>
                                <div>
                                    <small>Xuất từ</small>
                                    <b>{r.area || t.sourceName}</b>
                                </div>
                                <div>
                                    <small>
                                        {r.closedAt ? 'Kết quả' : r.receivedAt ? 'Đã nhận tại' : 'Dự kiến nhận'}
                                    </small>
                                    <b>{r.closedAt ? status : r.receiveArea || t.toArea || 'Chưa phân khu'}</b>
                                </div>
                            </div>
                            <div className='tr-condition'>
                                <b className={outstanding(r) ? 'tr-alert' : ''}>{status}</b>
                                {r.installedAt ? (
                                    <small>Đã lắp {dt(r.installedAt)}</small>
                                ) : state ? (
                                    <small>Khi nhận: {ASSET_STATUS_LABEL[state]}</small>
                                ) : (
                                    r.status && <small>Trước khi xuất: {ASSET_STATUS_LABEL[r.status]}</small>
                                )}
                                {r.receivedAt && (
                                    <small>
                                        {r.receivedBy || 'Đã nhận'} · {dt(r.receivedAt)}
                                    </small>
                                )}
                            </div>
                            {r.issue && (
                                <div className='tr-diff'>
                                    {r.issue.reason} · {r.issue.owner} · {dt(r.issue.dueAt)}{' '}
                                    {r.issue.resolvedAt && ' · Đã xử lý ' + (r.issue.resolutionNote || '')}
                                </div>
                            )}
                            {!!r.kitParts?.length && (
                                <details>
                                    <summary>
                                        {r.kitParts.length} loại linh kiện <ChevronDown size={16} />
                                    </summary>
                                    {r.kitParts.map((x) => (
                                        <p key={x.id}>
                                            {x.name}: {x.actual ?? '—'}/{x.quantity} {x.unit}{' '}
                                            {x.final != null && ' · Sau xử lý ' + x.final}
                                        </p>
                                    ))}
                                </details>
                            )}
                        </div>
                    );
                })}
                <Pagination
                    current={activePage}
                    pageSize={10}
                    total={shown.length}
                    onChange={setPage}
                    hideOnSinglePage
                    showSizeChanger={false}
                />
                <div className='tr-secondary'>{mainAction}</div>
                {p.received > 0 && remaining.length > 0 && remaining.length < rows.length && (
                    <button
                        className='tr-fold'
                        onClick={() => {
                            choose(filter === 'received' ? 'current' : 'received');
                            find('');
                            setPage(1);
                        }}
                    >
                        <PackageCheck size={18} />
                        {filter === 'received' ? 'Quay lại máy cần xử lý' : 'Xem máy đã nhận · ' + p.received}
                        <ChevronDown size={16} />
                    </button>
                )}
                <details>
                    <summary>
                        <Info size={18} />
                        Thông tin và thao tác khác
                        <ChevronDown size={16} />
                    </summary>
                    <p>{t.reason}</p>
                    <p>{t.note}</p>
                    <div className='tr-extra'>
                        {allowed.slice(1).map((a) => (
                            <Button key={a} onClick={() => open(a)}>
                                {actions[a]}
                            </Button>
                        ))}
                        {canApprove && <Button onClick={() => decide('reject')}>Từ chối</Button>}
                        {t.status === 'pending' && globalRole(user) && (
                            <Button danger onClick={() => decide('cancel')}>
                                Hủy lệnh
                            </Button>
                        )}
                    </div>
                </details>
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

                <details>
                    <summary>
                        <Files size={18} />
                        Phiếu và ảnh · {events.reduce((sum, e) => sum + (e.images?.length || 0), 0)}
                        <ChevronDown size={16} />
                    </summary>
                    {approved && !!(p.sent || p.waiting) && (
                        <Button
                            className='tr-sheet'
                            icon={<FileSpreadsheet size={16} />}
                            loading={exporting}
                            onClick={exportSheet}
                        >
                            {p.sent ? 'Phiếu xuất kho' : 'Bản dự kiến'}
                        </Button>
                    )}
                    <Image.PreviewGroup>
                        {events.flatMap(
                            (e) =>
                                e.images?.map((url) => (
                                    <Image width={100} key={url} src={url} alt={names[e.action]} />
                                )) || []
                        )}
                    </Image.PreviewGroup>
                    {!events.some((e) => e.images?.length) && <p>Chưa có ảnh</p>}
                </details>
                <details>
                    <summary>
                        <History size={18} />
                        Nhật ký giao nhận · {events.length}
                        <ChevronDown size={16} />
                    </summary>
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
            </div>
            {action && (
                <MovementPanel key={action} action={action} order={t} focus={focus} onClose={() => open(undefined)} />
            )}
        </div>
    );
}
