import dayjs from 'dayjs';
import { useEffect, useRef, useState, lazy, Suspense } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { App, Modal, Button } from 'antd';
import { ArrowLeft, Camera, ScanQrCode, Check, Minus, Plus, X } from 'lucide-react';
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
    const visible = rows.filter((r) =>
        [r.machineCode, r.serial, r.name, r.legacyTagNumber].some((x) => norm(x).includes(norm(search)))
    );
    const count = selected.length;
    const ordinary = (r: TransferRow) =>
        !technical(r) && !outstanding(r) && !r.kitParts?.length && (!items[r.assetId] || !issue(r, items[r.assetId]));
    const group = selected.filter(ordinary);
    const candidates = visible.filter((r) => ordinary(r) && !items[r.assetId]);
    const shared = isReceipt && group.length > 1;
    const pageRows = visible.slice(page * 10, page * 10 + 10);
    const quick =
        simpleAction &&
        count === 1 &&
        group.length === 1 &&
        !batch.when &&
        !batch.images.length &&
        !batch.carrier &&
        (!batch.note.trim() || needsNote) &&
        pageRows.includes(group[0]);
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
    const displayed = review ? selected : pageRows;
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
                    Sử dụng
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
            width={670}
            centered
            footer={null}
            closable={false}
            mask={{ closable: false }}
            keyboard={!busy}
            onCancel={close}
            zIndex={10010}
            className='hd-move-modal'
        >
            <div className='hd-move'>
                <header>
                    <button
                        aria-label='Quay lại'
                        disabled={busy}
                        onClick={() => (review && !pending ? flip(false) : close())}
                    >
                        <ArrowLeft />
                    </button>
                    <div>
                        <strong>{review ? 'Xem lại trước khi ghi' : actions[a]}</strong>
                        <small>{code(t)}</small>
                    </div>
                    <button aria-label='Thoát' disabled={busy} onClick={close}>
                        <X />
                    </button>
                </header>
                <div ref={scroll} className='hd-scroll'>
                    <section>
                        <h3>{routeNames(t).join(' → ')}</h3>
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
                            value={isReceipt ? (t.progress?.received || 0) + (review ? count : 0) : count}
                            max={isReceipt ? t.progress?.planned : rows.length}
                        />
                    </section>
                    {stale && !pending && (
                        <section role='alert'>
                            Lệnh đã đổi. {Object.keys(items).length - count} máy không còn ở bước này.{' '}
                            <Button
                                onClick={() => {
                                    change({
                                        revision: t.revision,
                                        items: Object.fromEntries(selected.map((r) => [r.assetId, items[r.assetId]])),
                                    });
                                    paginate(0);
                                    find('');
                                    flip(false);
                                }}
                            >
                                Kiểm lại các máy còn hợp lệ
                            </Button>
                        </section>
                    )}
                    {!review && (rows.length > 1 || !!search) && (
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
                                <button aria-label='Quét QR' title='Quét QR (tùy chọn)' onClick={() => scan(!camera)}>
                                    <ScanQrCode />
                                </button>
                            </div>
                            {camera && (
                                <Suspense fallback='Đang mở camera…'>
                                    <Scanner active onDetected={detect} />
                                </Suspense>
                            )}
                            <small>
                                Đã chọn {count}/{rows.length} máy{search && ' · Tìm thấy ' + visible.length}
                            </small>
                            {simpleAction && !focus && candidates.length > 0 && visible.length > 1 && (
                                <button
                                    onClick={() =>
                                        change({
                                            items: {
                                                ...items,
                                                ...Object.fromEntries(candidates.map((r) => [r.assetId, fresh(r)])),
                                            },
                                        })
                                    }
                                >
                                    {count ? 'Chọn thêm ' : 'Chọn '}
                                    {candidates.length} máy thường{search ? ' khớp tìm kiếm' : ''}
                                </button>
                            )}
                            {shared && (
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
                            )}
                        </section>
                    )}
                    {displayed.length === 0 && <section>Không có máy phù hợp.</section>}

                    {displayed.map((r) => {
                        const d = items[r.assetId],
                            parts = r.kitParts || [];
                        return (
                            <section key={r.assetId} className={d ? 'picked' : ''}>
                                <div className='hd-flex'>
                                    <b>
                                        {r.name} {r.legacyTagNumber && '· Thẻ ' + r.legacyTagNumber}
                                    </b>
                                    {!review ? (
                                        (!only || !d || rows.length > 1) && (
                                            <button aria-pressed={!!d} onClick={() => toggle(r)}>
                                                {d ? (
                                                    <>
                                                        <Check size={17} /> Bỏ chọn
                                                    </>
                                                ) : (
                                                    'Chọn máy'
                                                )}
                                            </button>
                                        )
                                    ) : (
                                        <button
                                            disabled={!!pending || busy}
                                            onClick={() => {
                                                find(r.machineCode || '');
                                                paginate(0);
                                                flip(false);
                                            }}
                                        >
                                            Sửa
                                        </button>
                                    )}
                                </div>
                                <strong>{r.machineCode}</strong>
                                <small>
                                    Serial: {r.serial || 'Chưa ghi'} · {t.sourceName} / {r.area || 'Chưa ghi khu vực'}
                                </small>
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
                                                {needsArea && d.area} {inspect && d.usage && usages[d.usage]}{' '}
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
                                                                                    Math.max(0, (n ?? p.quantity) - 1)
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
                                                        onChange={(e) => edit(r.assetId, { reason: e.target.value })}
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
                    {!review && visible.length > 10 && (
                        <section className='hd-flex'>
                            <button
                                disabled={!page}
                                onClick={() => {
                                    paginate(page - 1);
                                    flip(false);
                                }}
                            >
                                Trước
                            </button>
                            {page + 1}/{Math.ceil(visible.length / 10)}
                            <button
                                disabled={(page + 1) * 10 >= visible.length}
                                onClick={() => {
                                    paginate(page + 1);
                                    flip(false);
                                }}
                            >
                                Sau
                            </button>
                        </section>
                    )}
                    <section>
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
                                    <button onClick={() => change({ images: batch.images.filter((_, j) => i !== j) })}>
                                        Bỏ ảnh
                                    </button>
                                )}
                            </div>
                        ))}
                    </section>
                </div>
                <footer>
                    {error && <div role='alert'>{error}</div>}
                    <Button
                        type='primary'
                        block
                        loading={busy}
                        disabled={!!failed || (!pending && (!count || stale))}
                        onClick={() => {
                            if (review) return void submit();
                            const err = check();
                            if (err) return alert(err);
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
