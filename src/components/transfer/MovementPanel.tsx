import dayjs from 'dayjs';
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { App, Modal, Button } from 'antd';
import {
    ArrowLeft,
    Camera,
    ScanQrCode,
    Check,
    Minus,
    Plus,
    X,
    ChevronDown,
    CircleCheck,
    PackageCheck,
    AlertTriangle,
    Square,
    SquareCheck,
} from 'lucide-react';
import { useAuth } from '../../core/contexts/AuthContext';
import { transferService } from '../../core/services/transfer.service';
import { resolveAssetByScan } from '../../core/lib/qrScan';
import { uploadToCloudinary } from './HandoverModal';
import { actions, code, eligible, globalRole, technical, outstanding, routeNames, usages } from './workflow';
import type { Movement, MovementAction, TransferRow, Transfer, Usage } from '../../core/types';
import './movement.css';

const Scanner = lazy(() => import('../QrCameraScanner'));
type Draft = {
    check: 'qr' | 'manual';
    area: string;
    usage?: Usage;
    counts: Record<string, number | undefined>;
    reason: string;
    owner: string;
    due: string;
};
type Batch = {
    items: Record<string, Draft>;
    person: string;
    carrier: string;
    when: string;
    note: string;
    images: string[];
    revision: number;
    pending?: Movement;
};
const iso = (v: string) => (v ? new Date(v).toISOString() : undefined);
const norm = (s?: string) => s?.trim().toLowerCase() || '';
function restore(key: string, initial: Batch) {
    try {
        return (JSON.parse(sessionStorage.getItem(key) || 'null') as Batch | null) || initial;
    } catch {
        return initial;
    }
}
export default function MovementPanel({
    order: t,
    action: a,
    focus,
    onClose,
}: {
    order: Transfer;
    action: MovementAction;
    focus?: string;
    onClose: () => void;
}) {
    const { user } = useAuth(),
        client = useQueryClient(),
        { message, modal } = App.useApp();
    const rows = (t.sourceSnapshots || []).filter((r) => eligible(r, a));
    const key = ['tr-draft', user?.id, t.id, a, ...(focus ? [focus] : [])].join(':');
    const isReceipt = a === 'receive' || a === 'internal',
        inspect = isReceipt || a === 'resolve';
    const needsArea = isReceipt || a === 'return',
        needsPerson = needsArea || a === 'dispatch';
    const needsNote = globalRole(user) || ['resolve', 'close_unsent', 'return'].includes(a);
    const fresh = (r: TransferRow, check: Draft['check'] = 'manual'): Draft => ({
        check,
        area: (a === 'return' ? r.area : t.toArea) || '',
        counts: {},
        reason: '',
        owner: '',
        due: '',
        usage: technical(r) ? 'preserve' : undefined,
    });
    const simpleAction = isReceipt || a === 'dispatch';
    const only = focus
        ? rows.find((r) => r.assetId === focus)
        : simpleAction && rows.length === 1
          ? rows[0]
          : undefined;
    const [batch, set] = useState<Batch>(() => {
        return restore(key, {
            items: only ? { [only.assetId]: fresh(only) } : {},
            person: user?.name || '',
            carrier: '',
            when: '',
            note: '',
            images: [],
            revision: t.revision || 0,
        });
    });
    const { items, pending } = batch;
    const selected = rows.filter((r) => items[r.assetId]);
    const [activeId, activate] = useState<string>();
    const active = selected.find((r) => r.assetId === activeId) ?? selected[0];
    const [picker, setPicker] = useState(false);
    const history = isReceipt ? (t.sourceSnapshots || []).filter((r) => !!r.receivedAt && !r.closedAt) : [];
    const showList = picker || !active;
    const [search, find] = useState(''),
        [camera, scan] = useState(false),
        [review, preview] = useState(!!pending),
        [busy, wait] = useState(false),
        [error, alert] = useState(''),
        [failed, retry] = useState<File>();
    const [page, paginate] = useState(0),
        scroll = useRef<HTMLDivElement>(null),
        lock = useRef(false);
    const stale = batch.revision !== (t.revision || 0);
    const dirty = useRef(false);
    const change = (p: Partial<Batch>) => {
        dirty.current = true;
        set((old) => ({ ...old, ...p }));
        alert('');
    };
    const edit = (id: string, p: Partial<Draft>) => change({ items: { ...items, [id]: { ...items[id], ...p } } });
    const toggle = (r: TransferRow) => {
        const next = { ...items };
        if (next[r.assetId]) delete next[r.assetId];
        else next[r.assetId] = fresh(r);
        change({ items: next });
    };
    const mismatch = (r: TransferRow, d: Draft) =>
        inspect && r.kitParts?.some((p) => d.counts[p.id] != null && d.counts[p.id] !== p.quantity);
    const issue = (r: TransferRow, d: Draft) => a === 'report' || (isReceipt && (mismatch(r, d) || !!d.reason.trim()));
    const matches = (r: TransferRow) =>
        [r.machineCode, r.serial, r.name, r.legacyTagNumber].some((x) => norm(x).includes(norm(search)));
    const visible = rows.filter(matches);
    const checked = history.filter(matches);
    const count = selected.length;
    const ordinary = (r: TransferRow) =>
        !technical(r) && !outstanding(r) && !r.kitParts?.length && (!items[r.assetId] || !issue(r, items[r.assetId]));
    const group = selected.filter(ordinary);
    const candidates = visible.filter((r) => ordinary(r) && !items[r.assetId]);
    const shared = isReceipt && group.length > 1;
    const list = [...visible, ...checked];
    const pageIndex = Math.min(page, Math.max(0, Math.ceil(list.length / 10) - 1));
    const pageRows = list.slice(pageIndex * 10, pageIndex * 10 + 10);
    const suggested = pageRows.find((r) => !r.receivedAt || !isReceipt);
    function selectMachine(r: TransferRow) {
        activate(r.assetId);
        setPicker(false);
        scan(false);
        scroll.current?.scrollTo(0, 0);
    }
    const quick =
        simpleAction &&
        count === 1 &&
        group.length === 1 &&
        !batch.when &&
        !batch.images.length &&
        !batch.carrier &&
        (!batch.note.trim() || needsNote) &&
        !pending &&
        active === group[0] &&
        !camera &&
        !showList &&
        pageRows.includes(active) &&
        !search;
    const setGroup = (patch: Partial<Draft>) =>
        change({
            items: {
                ...items,
                ...Object.fromEntries(group.map((r) => [r.assetId, { ...items[r.assetId], ...patch }])),
            },
        });
    const common = (k: 'area' | 'usage') =>
        group.every((r) => items[r.assetId][k] === items[group[0].assetId][k]) ? items[group[0].assetId][k] || '' : '';
    useEffect(() => {
        try {
            if (dirty.current || pending) sessionStorage.setItem(key, JSON.stringify(batch));
        } catch {
            alert('Không thể lưu nháp trên thiết bị này.');
        }
    }, [batch, key]);
    function close() {
        if (busy) return;
        if (dirty.current || pending || batch.images.length)
            modal.confirm({
                zIndex: 10021,
                title: 'Đóng màn hình giao nhận?',
                content: 'Các thay đổi chưa gửi sẽ được giữ trong tab này.',
                okText: 'Giữ nháp và thoát',
                cancelText: 'Tiếp tục',
                onOk: onClose,
            });
        else onClose();
    }
    async function detect(raw: string) {
        if (lock.current) return;
        lock.current = true;
        try {
            const result = await resolveAssetByScan(raw);
            if (result.inactiveLabelStatus) return alert('Tem đã thu hồi hoặc thay thế.');
            if (!result.asset || (result.source === 'search' && norm(result.asset.machineCode) !== norm(raw))) {
                find(raw);
                scan(false);
                paginate(0);
                return alert('Không xác định được duy nhất một mã máy. Kiểm tra thẻ, serial và chọn thủ công.');
            }
            const r = rows.find((x) => x.assetId === result.asset?.id);
            if (!r) return alert('Máy ngoài lệnh hoặc đã xử lý ở bước này.');
            if (items[r.assetId]) return alert('Máy đã có trong phiên kiểm.');
            change({ items: { ...items, [r.assetId]: fresh(r, result.source === 'search' ? 'manual' : 'qr') } });
            selectMachine(r);
            find('');
            paginate(Math.floor(rows.indexOf(r) / 10));
            scan(false);
        } catch {
            alert('Không tra được tem. Kiểm tra mạng hoặc chọn thủ công.');
        } finally {
            lock.current = false;
        }
    }
    async function upload(file: File) {
        retry(undefined);
        wait(true);
        try {
            if (!file.type.startsWith('image/') || file.size > 10 * 1024 * 1024) throw Error();
            const url = await uploadToCloudinary(file);
            change({ images: [...batch.images, url] });
        } catch {
            retry(file);
            alert('Ảnh chưa tải được. Thử lại hoặc bỏ ảnh (tối đa 10 MB).');
        } finally {
            wait(false);
        }
    }
    function check() {
        if (!count) return 'Chọn ít nhất một máy.';
        if (needsPerson && !batch.person.trim()) return 'Nhập người giao nhận thực tế.';
        if ((needsNote || (batch.when && Date.parse(batch.when) < Date.now() - 300000)) && !batch.note.trim())
            return 'Ghi rõ lý do xác nhận thay, nhập bù hoặc xử lý.';
        for (const r of selected) {
            const d = items[r.assetId],
                prefix = r.machineCode + ': ';
            if (needsArea && (!d.area.trim() || (a === 'internal' && norm(d.area) === norm(r.area))))
                return prefix + 'kiểm tra khu vực nhận.';
            if (
                inspect &&
                r.kitParts?.some(
                    (p) => d.counts[p.id] == null || !Number.isInteger(d.counts[p.id]) || d.counts[p.id]! < 0
                )
            )
                return prefix + 'nhập số linh kiện thực nhận.';
            if (inspect && !d.usage) return prefix + 'chọn tình trạng sử dụng.';
            if (issue(r, d) && (!d.reason.trim() || !d.owner.trim() || !d.due))
                return prefix + 'bổ sung lý do, người theo dõi và hạn xử lý.';
            if (mismatch(r, d) && a === 'resolve' && !globalRole(user))
                return prefix + 'chưa đủ linh kiện, cần Giám đốc xử lý ngoại lệ.';
            if (
                (issue(r, d) || mismatch(r, d)) &&
                inspect &&
                !technical(r) &&
                !['inspection', 'broken'].includes(d.usage || '')
            )
                return prefix + 'còn lệch, chọn chờ kiểm tra hoặc máy hỏng.';
        }
    }
    function finish(result: Transfer) {
        try {
            sessionStorage.removeItem(key);
        } catch {
            /* unavailable */
        }
        client.setQueryData(['transfer', t.id], result);
        void client.invalidateQueries();
        message.success(
            'Đã lưu ' +
                (pending?.lines.length ?? count) +
                ' máy · ' +
                (result.progress?.inTransit || 0) +
                ' đang đi · ' +
                (result.progress?.issues || 0) +
                ' chênh lệch'
        );
        onClose();
    }
    async function submit() {
        if (lock.current) return;
        lock.current = true;
        wait(true);
        alert('');
        const payload: Movement = pending || {
            action: a,
            revision: batch.revision,
            requestId: crypto.randomUUID(),
            person: needsPerson ? batch.person : undefined,
            carrier: a === 'dispatch' ? batch.carrier : undefined,
            note: batch.note,
            occurredAt: iso(batch.when),
            images: batch.images,
            lines: selected.map((r) => {
                const d = items[r.assetId];
                return {
                    assetId: r.assetId,
                    check: d.check,
                    area: needsArea ? d.area : undefined,
                    usage: inspect ? d.usage : undefined,
                    parts: inspect ? r.kitParts?.map((p) => ({ id: p.id, actual: d.counts[p.id]! })) : undefined,
                    issue: issue(r, d) ? { reason: d.reason, owner: d.owner, dueAt: iso(d.due)! } : undefined,
                };
            }),
        };
        change({ pending: payload });
        try {
            const result = await transferService.move(t.id, payload);
            finish(result);
        } catch (err) {
            try {
                const latest = await transferService.getById(t.id);
                if (latest.events?.some((e) => e.requestId === payload.requestId)) {
                    finish(latest);
                    return;
                }
                client.setQueryData(['transfer', t.id], latest);
                void client.invalidateQueries({ queryKey: ['transfers'] });
                change({ pending: undefined });
                preview(false);
                alert(err instanceof Error ? err.message : 'Chưa ghi nhận. Kiểm tra dữ liệu và thử lại.');
            } catch {
                preview(true);
                alert('Chưa rõ kết quả. Kết nối lại và gửi lại cùng lượt để đối chiếu.');
            }
        } finally {
            wait(false);
            lock.current = false;
        }
    }
    const flip = (v: boolean) => {
        preview(v);
        scan(false);
        alert('');
        scroll.current?.scrollTo(0, 0);
    };
    const displayed = review ? selected : active ? [active] : suggested ? [suggested] : [];
    const fields = (r: TransferRow, d: Draft) => (
        <div className='hd-pair'>
            {needsArea && (
                <label>
                    Khu vực nhận
                    <input maxLength={150} value={d.area} onChange={(e) => edit(r.assetId, { area: e.target.value })} />
                </label>
            )}
            {inspect && (
                <label>
                    Trạng thái sau nhận
                    <select
                        disabled={technical(r)}
                        value={d.usage || ''}
                        onChange={(e) => edit(r.assetId, { usage: e.target.value as Usage })}
                    >
                        <option value=''>Chọn trạng thái</option>
                        {Object.entries(usages)
                            .filter(([k]) => (technical(r) ? k === 'preserve' : k !== 'preserve'))
                            .map(([k, v]) => (
                                <option key={k} value={k}>
                                    {v}
                                </option>
                            ))}
                    </select>
                </label>
            )}
        </div>
    );
    const note = (
        <label>
            {needsNote ? 'Lý do xử lý / xác nhận thay *' : batch.when ? 'Ghi chú / lý do nhập bù' : 'Ghi chú'}
            <textarea value={batch.note} onChange={(e) => change({ note: e.target.value })} />
        </label>
    );
    return (
        <Modal
            open
            width={1040}
            centered
            footer={null}
            closable={false}
            mask={{ closable: false }}
            keyboard={!busy}
            onCancel={close}
            zIndex={10010}
            className='hd-move-modal'
        >
            <div className={'hd-move' + (review ? ' hd-review' : '')}>
                <header>
                    {review && !pending && (
                        <button aria-label='Quay lại' disabled={busy} onClick={() => flip(false)}>
                            <ArrowLeft />
                        </button>
                    )}
                    <div className='hd-title'>
                        <small>
                            {review ? 'Xem lại trước khi ghi' : actions[a]} · {code(t)}
                            {t.expectedAt && ' · Hạn ' + dayjs(t.expectedAt).format('HH:mm DD/MM')}
                        </small>
                        <strong>{routeNames(t).join(' → ')}</strong>
                    </div>
                    <div className='hd-tally'>
                        <b>
                            {isReceipt
                                ? 'Đã nhận ' +
                                  t.progress?.received +
                                  (review
                                      ? ' + đợt này ' + count + ' = ' + ((t.progress?.received || 0) + count)
                                      : '') +
                                  '/' +
                                  t.progress?.planned +
                                  ' máy'
                                : actions[a] + ' · ' + count + '/' + rows.length + ' máy'}
                        </b>
                        <progress
                            aria-label='Tiến độ'
                            value={isReceipt ? (t.progress?.received || 0) + (review ? count : 0) : count}
                            max={isReceipt ? t.progress?.planned : rows.length}
                        />
                    </div>
                    <button aria-label='Thoát' disabled={busy} onClick={close}>
                        <X />
                    </button>
                </header>
                <div className='hd-columns' inert={busy}>
                    {!review && (
                        <aside className='hd-picker' data-open={showList}>
                            <div className='hd-list-heading'>
                                Danh sách {isReceipt ? 'kiểm nhận' : 'máy'}{' '}
                                <small>{rows.length + history.length} máy</small>
                            </div>
                            <button
                                className='hd-switch'
                                aria-expanded={showList}
                                disabled={!active}
                                onClick={() => {
                                    setPicker(!showList);
                                    scan(false);
                                }}
                            >
                                {showList && active ? 'Tiếp tục kiểm' : 'Danh sách máy'} · Đã chọn {count}/{rows.length}
                                <ChevronDown size={17} />
                            </button>
                            <div className='hd-choices'>
                                {(rows.length > 1 || !!search || history.length > 9) && (
                                    <section>
                                        <div className='hd-flex'>
                                            <input
                                                aria-label='Tìm máy'
                                                placeholder='Mã máy, thẻ, serial…'
                                                value={search}
                                                onChange={(e) => {
                                                    find(e.target.value);
                                                    paginate(0);
                                                }}
                                            />
                                            <button
                                                aria-label='Quét QR'
                                                title='Quét QR (tùy chọn)'
                                                onClick={() => scan(!camera)}
                                            >
                                                <ScanQrCode />
                                            </button>
                                        </div>
                                        {camera && (
                                            <Suspense fallback='Đang mở camera…'>
                                                <Scanner active onDetected={detect} />
                                            </Suspense>
                                        )}
                                        <small>
                                            Đã chọn {count}/{rows.length} máy{search && ' · Tìm thấy ' + list.length}
                                        </small>
                                        {simpleAction && !focus && candidates.length > 0 && visible.length > 1 && (
                                            <button
                                                onClick={() => {
                                                    change({
                                                        items: {
                                                            ...items,
                                                            ...Object.fromEntries(
                                                                candidates.map((r) => [r.assetId, fresh(r)])
                                                            ),
                                                        },
                                                    });
                                                    selectMachine(candidates[0]);
                                                    paginate(Math.floor(rows.indexOf(candidates[0]) / 10));
                                                    find('');
                                                }}
                                            >
                                                {count ? 'Chọn thêm ' : 'Chọn '}
                                                {candidates.length} máy thường{search ? ' khớp tìm kiếm' : ''}
                                            </button>
                                        )}
                                    </section>
                                )}
                                {!list.length && <section>Không có máy phù hợp.</section>}
                                {pageRows.map((r) => {
                                    const d = items[r.assetId];
                                    const tag = (
                                        <span className='hd-tag'>
                                            {r.legacyTagNumber || '#' + ((t.sourceSnapshots?.indexOf(r) ?? 0) + 1)}
                                        </span>
                                    );
                                    const label = (
                                        <span>
                                            <b>{r.name}</b>
                                            <small>{r.machineCode}</small>
                                            {!r.receivedAt &&
                                                (!!r.kitParts?.length || technical(r) || outstanding(r)) && (
                                                    <small className='hd-caution'>
                                                        {[
                                                            r.kitParts?.length && r.kitParts.length + ' loại linh kiện',
                                                            technical(r) && 'Giữ trạng thái',
                                                            outstanding(r) && 'Chênh lệch',
                                                        ]
                                                            .filter(Boolean)
                                                            .join(' · ')}
                                                    </small>
                                                )}
                                        </span>
                                    );
                                    if (r.receivedAt && isReceipt)
                                        return (
                                            <details key={r.assetId} className='hd-done'>
                                                <summary>
                                                    {tag}
                                                    {label}
                                                    {outstanding(r) ? (
                                                        <AlertTriangle
                                                            aria-label='Có chênh lệch'
                                                            color='#aa4a0a'
                                                            size={17}
                                                        />
                                                    ) : (
                                                        <CircleCheck color='#007864' aria-label='Đã nhận' size={17} />
                                                    )}
                                                </summary>
                                                <small>
                                                    Đã nhận · {r.receiveArea} ·{' '}
                                                    {dayjs(r.receivedAt).format('HH:mm DD/MM')}
                                                    <br />
                                                    Serial: {r.serial || 'Chưa ghi'}
                                                </small>
                                            </details>
                                        );
                                    return (
                                        <button
                                            key={r.assetId}
                                            className='hd-choice'
                                            aria-pressed={!!d}
                                            aria-current={active === r ? 'true' : undefined}
                                            onClick={() => {
                                                if (!d) toggle(r);
                                                selectMachine(r);
                                            }}
                                        >
                                            {tag}
                                            {label}
                                            {d ? <SquareCheck size={18} /> : <Square size={18} />}
                                        </button>
                                    );
                                })}
                                {list.length > 10 && (
                                    <section className='hd-flex'>
                                        <button
                                            disabled={!pageIndex}
                                            onClick={() => {
                                                paginate(pageIndex - 1);
                                            }}
                                        >
                                            Trước
                                        </button>
                                        {pageIndex + 1}/{Math.ceil(list.length / 10)}
                                        <button
                                            disabled={(pageIndex + 1) * 10 >= list.length}
                                            onClick={() => {
                                                paginate(pageIndex + 1);
                                            }}
                                        >
                                            Sau
                                        </button>
                                    </section>
                                )}
                            </div>
                        </aside>
                    )}
                    <div ref={scroll} className='hd-scroll' data-choosing={!review && showList}>
                        {!review && shared && (
                            <section>
                                <div className='hd-shared'>
                                    <b>Nhận chung · {group.length} máy thường</b>
                                    <div className='hd-pair'>
                                        <label>
                                            Khu vực nhận
                                            <input
                                                value={common('area')}
                                                placeholder='Nhập khu vực chung'
                                                maxLength={150}
                                                onChange={(e) => setGroup({ area: e.target.value })}
                                            />
                                        </label>
                                        <label>
                                            Sử dụng
                                            <select
                                                value={common('usage')}
                                                onChange={(e) => setGroup({ usage: e.target.value as Usage })}
                                            >
                                                <option value=''>Chọn trạng thái chung</option>
                                                {Object.entries(usages)
                                                    .filter(([k]) => k !== 'preserve')
                                                    .map(([k, v]) => (
                                                        <option key={k} value={k}>
                                                            {v}
                                                        </option>
                                                    ))}
                                            </select>
                                        </label>
                                    </div>
                                </div>
                            </section>
                        )}
                        {!review && !active && !suggested && (
                            <section className='hd-placeholder'>
                                <PackageCheck size={38} />
                                Không có máy để chọn
                            </section>
                        )}
                        {displayed.map((r) => {
                            const d = items[r.assetId],
                                parts = r.kitParts || [];
                            return (
                                <section key={r.assetId} className='picked'>
                                    <div className='hd-flex hd-machine-title'>
                                        <b>{r.legacyTagNumber ? 'Thẻ ' + r.legacyTagNumber : r.machineCode}</b>
                                        {!review && isReceipt && d && (
                                            <span className='hd-status'>
                                                {issue(r, d) || outstanding(r) ? 'Chênh lệch' : 'Chờ nhận'}
                                            </span>
                                        )}
                                        {review ? (
                                            <button
                                                disabled={!!pending || busy}
                                                onClick={() => {
                                                    find('');
                                                    paginate(Math.floor(rows.indexOf(r) / 10));
                                                    selectMachine(r);
                                                    flip(false);
                                                }}
                                            >
                                                Sửa
                                            </button>
                                        ) : !d ? (
                                            <button
                                                onClick={() => {
                                                    toggle(r);
                                                    selectMachine(r);
                                                }}
                                            >
                                                <Plus size={16} />
                                                Chọn máy
                                            </button>
                                        ) : (
                                            (!only || rows.length > 1) && (
                                                <button
                                                    aria-pressed
                                                    onClick={() => {
                                                        toggle(r);
                                                        find('');
                                                        paginate(0);
                                                        setPicker(true);
                                                    }}
                                                >
                                                    <X size={16} /> Bỏ chọn
                                                </button>
                                            )
                                        )}
                                    </div>
                                    <b>{r.name}</b>
                                    <div className='hd-specs'>
                                        <div>
                                            <small>Mã máy</small>
                                            {r.machineCode}
                                        </div>
                                        <div>
                                            <small>Serial</small>
                                            {r.serial || 'Chưa ghi'}
                                        </div>
                                        <div>
                                            <small>Xuất từ</small>
                                            {[r.area, t.sourceName || t.fromPlant?.name].filter(Boolean).join(' · ') ||
                                                'Chưa ghi'}
                                        </div>
                                        <div>
                                            <small>{a === 'return' ? 'Hoàn về' : 'Nơi nhận dự kiến'}</small>
                                            {(a === 'return'
                                                ? [r.area, t.sourceName || t.fromPlant?.name]
                                                : [t.toArea, t.destinationName || t.toPlant?.name]
                                            )
                                                .filter(Boolean)
                                                .join(' · ') || 'Chưa ghi'}
                                        </div>
                                    </div>
                                    {r.issue && (
                                        <p>
                                            {r.issue.reason} · {r.issue.owner}
                                        </p>
                                    )}
                                    {d && (
                                        <>
                                            {d.check === 'qr' && <small>Đã quét QR</small>}
                                            {review ? (
                                                <p>
                                                    {[needsArea && d.area, inspect && d.usage && usages[d.usage]]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                    {issue(r, d) &&
                                                        ' · ' +
                                                            d.reason +
                                                            ' / ' +
                                                            d.owner +
                                                            ' / ' +
                                                            dayjs(d.due).format('HH:mm DD/MM/YYYY')}
                                                </p>
                                            ) : shared && ordinary(r) ? (
                                                <details>
                                                    <summary>
                                                        {d.area || 'Chưa có khu vực'} ·{' '}
                                                        {d.usage ? usages[d.usage] : 'Chưa chọn trạng thái'} · Sửa riêng
                                                    </summary>
                                                    {fields(r, d)}
                                                </details>
                                            ) : (
                                                fields(r, d)
                                            )}
                                            {inspect && technical(r) && (
                                                <p>Máy hỏng hoặc đang bảo trì, không tự chuyển sang hoạt động.</p>
                                            )}
                                            {d.usage === 'awaiting_installation' && (
                                                <p>Nhận tại {d.area}, chưa tính máy hoạt động.</p>
                                            )}
                                            {parts.length > 0 && (
                                                <>
                                                    <b>{r.batchCode} · Linh kiện</b>
                                                    {inspect && !review && (
                                                        <button
                                                            onClick={() =>
                                                                edit(r.assetId, {
                                                                    counts: Object.fromEntries(
                                                                        parts.map((p) => [p.id, p.quantity])
                                                                    ),
                                                                })
                                                            }
                                                        >
                                                            Đã kiểm đủ bộ này
                                                        </button>
                                                    )}
                                                    {parts.map((p) => {
                                                        const n = d.counts[p.id],
                                                            diff = (n ?? p.quantity) - p.quantity;
                                                        const changeCount = (v?: number) =>
                                                            edit(r.assetId, { counts: { ...d.counts, [p.id]: v } });
                                                        return (
                                                            <div className='hd-flex' key={p.id}>
                                                                <span>
                                                                    {p.name} · {p.quantity} {p.unit}{' '}
                                                                    {diff !== 0 && (
                                                                        <b className='hd-warn'>
                                                                            {diff > 0 ? 'Thừa ' : 'Thiếu '}
                                                                            {Math.abs(diff)}
                                                                        </b>
                                                                    )}
                                                                </span>
                                                                {inspect &&
                                                                    (review ? (
                                                                        <b>Thực tế {n}</b>
                                                                    ) : (
                                                                        <div className='hd-counter'>
                                                                            <button
                                                                                aria-label={'Giảm ' + p.name}
                                                                                onClick={() =>
                                                                                    changeCount(
                                                                                        Math.max(
                                                                                            0,
                                                                                            (n ?? p.quantity) - 1
                                                                                        )
                                                                                    )
                                                                                }
                                                                            >
                                                                                <Minus size={16} />
                                                                            </button>
                                                                            <input
                                                                                aria-label={p.name}
                                                                                type='number'
                                                                                inputMode='numeric'
                                                                                min='0'
                                                                                value={n ?? ''}
                                                                                onChange={(e) =>
                                                                                    changeCount(
                                                                                        e.target.value === ''
                                                                                            ? undefined
                                                                                            : Number(e.target.value)
                                                                                    )
                                                                                }
                                                                            />
                                                                            <button
                                                                                aria-label={'Tăng ' + p.name}
                                                                                onClick={() =>
                                                                                    changeCount((n ?? p.quantity) + 1)
                                                                                }
                                                                            >
                                                                                <Plus size={16} />
                                                                            </button>
                                                                        </div>
                                                                    ))}
                                                            </div>
                                                        );
                                                    })}
                                                </>
                                            )}
                                            {!review && (isReceipt || a === 'report') && (
                                                <details open={issue(r, d) || false}>
                                                    <summary>
                                                        {issue(r, d) ? 'Thông tin chênh lệch' : 'Báo chênh lệch'}
                                                    </summary>
                                                    <label>
                                                        Lý do chênh lệch
                                                        <input
                                                            value={d.reason}
                                                            onChange={(e) =>
                                                                edit(r.assetId, { reason: e.target.value })
                                                            }
                                                        />
                                                    </label>
                                                    {issue(r, d) && (
                                                        <>
                                                            <label>
                                                                Người phụ trách
                                                                <input
                                                                    value={d.owner}
                                                                    onChange={(e) =>
                                                                        edit(r.assetId, { owner: e.target.value })
                                                                    }
                                                                />
                                                            </label>
                                                            <label>
                                                                Hạn xử lý
                                                                <input
                                                                    type='datetime-local'
                                                                    value={d.due}
                                                                    onChange={(e) =>
                                                                        edit(r.assetId, { due: e.target.value })
                                                                    }
                                                                />
                                                            </label>
                                                        </>
                                                    )}
                                                </details>
                                            )}
                                        </>
                                    )}
                                </section>
                            );
                        })}
                        {(count > 0 || review) && (
                            <section className='hd-person'>
                                {review ? (
                                    <>
                                        <b>
                                            {batch.person} {batch.carrier}
                                        </b>
                                        <p>
                                            {batch.when || 'Giờ hệ thống'} · {batch.note}
                                        </p>
                                    </>
                                ) : (
                                    <>
                                        {needsPerson && (
                                            <label>
                                                {a === 'dispatch' ? 'Người giao' : 'Người nhận thực tế'}
                                                <input
                                                    value={batch.person}
                                                    onChange={(e) => change({ person: e.target.value })}
                                                />
                                            </label>
                                        )}
                                        {needsNote && note}
                                        <details>
                                            <summary>
                                                Thời điểm, ảnh{!needsNote ? ' và ghi chú' : ''}
                                                {batch.when ? ' · ' + dayjs(batch.when).format('HH:mm DD/MM') : ''}
                                                {batch.images.length ? ' · ' + batch.images.length + ' ảnh' : ''}
                                            </summary>
                                            {a === 'dispatch' && (
                                                <label>
                                                    Người vận chuyển
                                                    <input
                                                        value={batch.carrier}
                                                        onChange={(e) => change({ carrier: e.target.value })}
                                                    />
                                                </label>
                                            )}
                                            <label>
                                                Thời điểm thực tế (mặc định hiện tại)
                                                <input
                                                    type='datetime-local'
                                                    value={batch.when}
                                                    onChange={(e) => change({ when: e.target.value })}
                                                />
                                            </label>
                                            {!needsNote && note}
                                            {batch.images.length < 3 && (
                                                <label className='hd-camera'>
                                                    <Camera size={18} /> Thêm ảnh ({batch.images.length}/3)
                                                    <input
                                                        disabled={busy}
                                                        type='file'
                                                        accept='image/*'
                                                        onChange={(e) => {
                                                            const file = e.target.files?.[0];
                                                            if (file) void upload(file);
                                                            e.target.value = '';
                                                        }}
                                                    />
                                                </label>
                                            )}
                                            {failed && (
                                                <>
                                                    <button onClick={() => upload(failed)}>Thử lại ảnh</button>
                                                    <button
                                                        onClick={() => {
                                                            retry(undefined);
                                                            alert('');
                                                        }}
                                                    >
                                                        Bỏ ảnh
                                                    </button>
                                                </>
                                            )}
                                        </details>
                                    </>
                                )}
                                {batch.images.map((src, i) => (
                                    <div key={src} className='hd-flex'>
                                        <img width={80} src={src} alt='Bàn giao' />
                                        {!review && (
                                            <button
                                                onClick={() =>
                                                    change({ images: batch.images.filter((_, j) => i !== j) })
                                                }
                                            >
                                                Bỏ ảnh
                                            </button>
                                        )}
                                    </div>
                                ))}
                            </section>
                        )}
                    </div>
                </div>
                <footer>
                    {stale && !pending && (
                        <div role='alert'>
                            Lệnh đã đổi. {Object.keys(items).length - count} máy không còn ở bước này.{' '}
                            <Button
                                onClick={() => {
                                    change({
                                        revision: t.revision,
                                        items: Object.fromEntries(selected.map((r) => [r.assetId, items[r.assetId]])),
                                    });
                                    setPicker(false);
                                    paginate(0);
                                    find('');
                                    flip(false);
                                }}
                            >
                                Kiểm lại các máy còn hợp lệ
                            </Button>
                        </div>
                    )}
                    {error && <div role='alert'>{error}</div>}
                    <Button
                        type='primary'
                        icon={review || quick ? <Check size={18} /> : undefined}
                        loading={busy}
                        disabled={!!failed || (!pending && (!count || stale))}
                        onClick={() => {
                            if (review) return void submit();
                            const err = check();
                            if (err) {
                                const row = selected.find((r) => err.startsWith(r.machineCode + ': '));
                                if (row) {
                                    find('');
                                    paginate(Math.floor(rows.indexOf(row) / 10));
                                    selectMachine(row);
                                } else {
                                    setPicker(false);
                                    scroll.current?.querySelector('.hd-person')?.scrollIntoView({ block: 'nearest' });
                                }
                                return alert(err);
                            }
                            if (quick) return void submit();
                            flip(true);
                        }}
                    >
                        {pending
                            ? 'Đối chiếu lần gửi trước'
                            : review || quick
                              ? (a === 'receive'
                                    ? selected.some((r) => issue(r, items[r.assetId]))
                                        ? 'Nhận kèm chênh lệch · '
                                        : 'Xác nhận đã nhận '
                                    : a === 'dispatch'
                                      ? 'Xác nhận xuất '
                                      : a === 'internal'
                                        ? 'Xác nhận bàn giao '
                                        : actions[a] + ' · ') +
                                count +
                                ' máy'
                              : count
                                ? 'Xem lại ' + count + ' máy'
                                : 'Chọn máy để tiếp tục'}
                    </Button>
                </footer>
            </div>
        </Modal>
    );
}
