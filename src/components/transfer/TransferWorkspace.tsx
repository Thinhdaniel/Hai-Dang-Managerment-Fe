import { useState } from 'react';
import { isOverdue, useTransferClock } from './useTransferClock';
import { Link, useSearchParams } from 'react-router-dom';
import { App, Button, Image, Input, Pagination, Grid } from 'antd';
import {
    ArrowLeft,
    FileSpreadsheet,
    PackageCheck,
    ChevronDown,
    History,
    Files,
    CircleCheck,
    Clock3,
    Tag,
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
import { Journey, OrderBadge } from './OrderSummary';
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
export default function TransferWorkspace({ order: t }: { order: Transfer }) {
    const { user } = useAuth(),
        { message, modal } = App.useApp(),
        client = useQueryClient();
    const late = isOverdue(t, useTransferClock());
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
        [filter, choose] = useState('current'),
        [page, setPage] = useState(1);
    const remaining = rows.filter((r) => !r.closedAt && (!r.receivedAt || outstanding(r)));
    const current = remaining.length && remaining.length < rows.length ? remaining : rows;
    const filtered = filter === 'current' && !search.trim() ? current : rows;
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
    const screens = Grid.useBreakpoint();
    const [expanded, setExpanded] = useState<boolean>();
    const showReceived = expanded ?? !!screens.lg;
    const finished = rows.filter((r) => r.receivedAt && !outstanding(r) && !r.closedAt);
    const hasSubset = filter === 'current' && !search.trim() && current !== rows;
    const cancelled = t.status === 'cancelled' || t.status === 'rejected';
    const inlineAction = mainAction && remaining.length === 1 && !search.trim() && filter === 'current';
    const imageCount = events.reduce((sum, e) => sum + (e.images?.length || 0), 0);
    function renderMachine(r: (typeof rows)[number]) {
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
            <article className='tr-machine' key={r.assetId}>
                <div className='tr-ident'>
                    {r.legacyTagNumber ? (
                        <span
                            className='tr-tag'
                            title={'Thẻ ' + r.legacyTagNumber}
                            aria-label={'Thẻ ' + r.legacyTagNumber}
                        >
                            {r.legacyTagNumber}
                        </span>
                    ) : (
                        !machine?.imageUrl && (
                            <span className='tr-tag'>
                                <Tag size={16} />
                            </span>
                        )
                    )}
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
                        <Link className='tr-code' to={'/assets/' + r.assetId}>
                            {r.machineCode}
                        </Link>
                        <small>Serial: {r.serial || 'Chưa ghi'}</small>
                    </div>
                </div>
                <div className='tr-state-line'>
                    <b className={outstanding(r) ? 'tr-alert' : ''}>{status}</b>
                    <span>
                        {r.closedAt
                            ? r.area
                            : [r.area || t.sourceName, r.receiveArea || t.toArea || 'Chưa phân khu']
                                  .filter(Boolean)
                                  .join(' → ')}
                    </span>
                    {r.installedAt ? (
                        <small>Đã lắp {dt(r.installedAt)}</small>
                    ) : state ? (
                        <small>Khi nhận: {ASSET_STATUS_LABEL[state]}</small>
                    ) : (
                        r.status && <small>Trước khi xuất: {ASSET_STATUS_LABEL[r.status]}</small>
                    )}
                </div>
                {inlineAction && r === remaining[0] && <div className='tr-actions'>{mainAction}</div>}
                {r.receivedAt && (
                    <small>
                        {r.receivedBy || 'Đã nhận'} · {dt(r.receivedAt)}
                    </small>
                )}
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
            </article>
        );
    }
    return (
        <main className='tr-detail'>
            <Link
                className='tr-back'
                to={'/transfers' + (params.get('back')?.startsWith('?') ? params.get('back') : '')}
            >
                <ArrowLeft size={17} />
                Điều chuyển máy
            </Link>
            <div className='tr-surface'>
                <header className='tr-between tr-headline'>
                    <h1>Lệnh {code(t)}</h1>
                    <OrderBadge order={t} />
                </header>
                <Journey order={t} />
                <div className='tr-body'>
                    <section className='tr-reconcile' aria-label='Đối soát máy'>
                        <div className='tr-summary'>
                            <div className='tr-between'>
                                {cancelled ? (
                                    <b>{t.rejectReason || t.cancelReason || 'Lệnh đã đóng'}</b>
                                ) : (
                                    <span>
                                        <strong>
                                            {p.received}/{p.planned}
                                        </strong>{' '}
                                        máy đã nhận
                                    </span>
                                )}
                                <div className={late ? 'tr-late' : ''}>
                                    <Clock3 size={15} />
                                    {t.expectedAt
                                        ? (late ? 'Quá hạn ' : 'Hạn nhận ') + dt(t.expectedAt)
                                        : 'Dự kiến ' +
                                          (t.transferDate ? dayjs(t.transferDate).format('DD/MM/YYYY') : 'chưa ghi')}
                                </div>
                            </div>
                            {!cancelled && (
                                <>
                                    <progress aria-label='Số máy đã nhận' value={p.received} max={p.planned || 1} />
                                    <div className='tr-between tr-counts'>
                                        <span>
                                            Đã xuất {p.sent}/{p.planned} máy
                                        </span>
                                        <span className={p.issues ? 'tr-alert' : ''}>{pendingText(t)}</span>
                                    </div>
                                </>
                            )}
                            {mainAction && !inlineAction && <div className='tr-actions'>{mainAction}</div>}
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
                                    <option value='current'>{current !== rows ? 'Cần xử lý' : 'Trong lệnh'}</option>
                                    <option value='all'>Tất cả ({rows.length})</option>
                                    <option value='road'>Đang đi ({p.inTransit})</option>
                                    <option value='received'>Đã nhận ({p.received})</option>
                                    <option value='issue'>Chênh lệch ({p.issues})</option>
                                </select>
                            </div>
                        )}
                        {!shown.length && <p className='tr-empty'>Không có máy phù hợp.</p>}
                        {shown.slice((activePage - 1) * 10, activePage * 10).map(renderMachine)}
                        <Pagination
                            current={activePage}
                            pageSize={10}
                            total={shown.length}
                            onChange={setPage}
                            hideOnSinglePage
                            showSizeChanger={false}
                        />
                        {hasSubset && finished.length > 0 && (
                            <>
                                <button
                                    className='tr-fold'
                                    aria-expanded={showReceived}
                                    onClick={() => setExpanded(!showReceived)}
                                >
                                    Đã nhận · {finished.length}
                                    <ChevronDown size={16} />
                                </button>
                                {showReceived &&
                                    finished.slice(0, 10).map((r) => (
                                        <details className='tr-finished' key={r.assetId}>
                                            <summary>
                                                <CircleCheck size={16} />
                                                <b>{r.name}</b>
                                                <small>
                                                    {[
                                                        r.legacyTagNumber && 'Thẻ ' + r.legacyTagNumber,
                                                        r.receiveArea || r.machineCode,
                                                    ]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </small>
                                                <ChevronDown size={14} />
                                            </summary>
                                            {renderMachine(r)}
                                        </details>
                                    ))}
                                {showReceived && finished.length > 10 && (
                                    <Button
                                        type='link'
                                        onClick={() => {
                                            choose('received');
                                            setPage(1);
                                        }}
                                    >
                                        Xem tất cả máy đã nhận
                                    </Button>
                                )}
                            </>
                        )}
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
                    <aside className='tr-journal'>
                        <h2>
                            <History size={18} /> Nhật ký giao nhận
                        </h2>
                        {!events.length && <p>Chưa có nhật ký.</p>}
                        {events
                            .slice()
                            .reverse()
                            .map((e) => (
                                <details className='tr-event' key={e.requestId}>
                                    <summary>
                                        <b>
                                            {e.assetIds?.length && (e.action === 'receive' || e.action === 'dispatch')
                                                ? (e.action === 'receive' ? 'Nhận ' : 'Xuất ') +
                                                  e.assetIds.length +
                                                  ' máy'
                                                : names[e.action] || e.action}
                                        </b>
                                        <time dateTime={e.occurredAt}>
                                            {e.occurredAt ? dayjs(e.occurredAt).format('HH:mm · DD/MM') : 'Chưa ghi'}
                                        </time>
                                        <small>{[e.actorName, e.person, e.carrier].filter(Boolean).join(' · ')}</small>
                                    </summary>
                                    {e.note && <p>{e.note}</p>}
                                    <small>Ghi lúc {dt(e.recordedAt)}</small>
                                    <p>
                                        {rows
                                            .filter((r) => e.assetIds?.includes(r.assetId))
                                            .map((r) => r.machineCode)
                                            .join(', ')}
                                    </p>
                                </details>
                            ))}
                        <div className='tr-documents'>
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
                            {imageCount > 0 && (
                                <details>
                                    <summary>
                                        <Files size={18} />
                                        Ảnh giao nhận · {imageCount}
                                        <ChevronDown size={16} />
                                    </summary>
                                    <Image.PreviewGroup>
                                        {events.flatMap(
                                            (e) =>
                                                e.images?.map((url, i) => (
                                                    <Image
                                                        width={90}
                                                        key={e.requestId + i}
                                                        src={url}
                                                        alt={names[e.action]}
                                                    />
                                                )) || []
                                        )}
                                    </Image.PreviewGroup>
                                </details>
                            )}
                        </div>
                        {t.reason && <p>{t.reason}</p>}
                        {t.note && <p>{t.note}</p>}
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
                    </aside>
                </div>
            </div>
            {action && (
                <MovementPanel key={action} action={action} order={t} focus={focus} onClose={() => open(undefined)} />
            )}
        </main>
    );
}
