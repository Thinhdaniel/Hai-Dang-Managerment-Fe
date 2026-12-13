import { useEffect, useState, type ReactNode } from 'react';
import { Alert, App, Button, DatePicker, Empty, Input, InputNumber, Modal, Select, Spin, Tag } from 'antd';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDown, ArrowUp, Camera, ClipboardCheck, FileImage, Plus, Trash2 } from 'lucide-react';
import { Link } from 'react-router-dom';
import dayjs from 'dayjs';
import {
    borrowingKitService,
    type BorrowingKit,
    type KitDocument,
    type KitDocumentKind,
    type KitLine,
} from '../../core/services/borrowing-kit.service';
import type { Borrowing } from '../../core/types';

const kinds = { receipt: 'Biên bản nhận', condition: 'Ảnh hiện trạng', return: 'Biên bản trả' } as const;
const dateText = (value: string) => dayjs(value).format('DD/MM/YYYY HH:mm');
const total = (line: KitLine, field: 'quantity' | 'returned') => line.allocations.reduce((sum, a) => sum + a[field], 0);
const emptyLine = (): KitLine => ({ id: crypto.randomUUID(), name: '', unit: 'Cái', expected: 1, allocations: [] });
const keyFor = (lineId: string, borrowingId: string | null) => `${lineId}:${borrowingId ?? 'shared'}`;
const errorText = (error: unknown, fallback: string) =>
    error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
        ? error.message
        : fallback;
const memberLabel = (item: Borrowing) => item.asset?.machineCode || item.asset?.name || item.id;

function KitDocumentList({
    batchId,
    documents,
    canOrder,
}: {
    batchId: string;
    documents: KitDocument[];
    canOrder: boolean;
}) {
    const client = useQueryClient();
    const { message } = App.useApp();
    const order = useMutation({
        mutationFn: (ids: string[]) => borrowingKitService.orderDocuments(batchId, ids),
        onSuccess: () => client.invalidateQueries({ queryKey: ['borrowing-kit', batchId] }),
        onError: (e) => message.error(errorText(e, 'Không lưu được thứ tự ảnh.')),
    });
    const move = (index: number, offset: number) => {
        const ids = documents.map((doc) => doc.id);
        [ids[index], ids[index + offset]] = [ids[index + offset], ids[index]];
        order.mutate(ids);
    };
    const [selected, setSelected] = useState<KitDocument | null>(null);
    const { data, isFetching, isError } = useQuery({
        queryKey: ['borrowing-kit-image', batchId, selected?.id],
        queryFn: () => borrowingKitService.image(batchId, selected!.id),
        enabled: Boolean(selected),
        gcTime: 0,
    });
    const [url, setUrl] = useState<string>();
    useEffect(() => {
        if (!data || !selected) return;
        const objectUrl = URL.createObjectURL(data);
        setUrl(objectUrl);
        return () => URL.revokeObjectURL(objectUrl);
    }, [data, selected]);
    return (
        <>
            {documents.length === 0 ? (
                <span className='text-sm text-slate-500'>Chưa có ảnh chứng từ</span>
            ) : (
                <ul className='m-0 grid list-none gap-2 p-0 sm:grid-cols-2'>
                    {documents.map((doc, index) => (
                        <li key={doc.id} className='flex min-w-0 items-center gap-1'>
                            <Button
                                block
                                className='!h-auto !min-h-11 !justify-start !py-2'
                                icon={<FileImage size={16} />}
                                onClick={() => {
                                    setUrl(undefined);
                                    setSelected(doc);
                                }}
                            >
                                <span className='block min-w-0 text-left [overflow-wrap:anywhere] whitespace-normal'>
                                    {kinds[doc.kind]}: {doc.name}
                                </span>
                            </Button>
                            {canOrder && documents.length > 1 && (
                                <>
                                    <Button
                                        className='!size-11 shrink-0'
                                        aria-label='Đưa ảnh lên'
                                        title='Đưa ảnh lên'
                                        icon={<ArrowUp size={16} />}
                                        disabled={index === 0 || order.isPending}
                                        onClick={() => move(index, -1)}
                                    />
                                    <Button
                                        className='!size-11 shrink-0'
                                        aria-label='Đưa ảnh xuống'
                                        title='Đưa ảnh xuống'
                                        icon={<ArrowDown size={16} />}
                                        disabled={index === documents.length - 1 || order.isPending}
                                        onClick={() => move(index, 1)}
                                    />
                                </>
                            )}
                        </li>
                    ))}
                </ul>
            )}
            <Modal
                open={Boolean(selected)}
                onCancel={() => setSelected(null)}
                footer={null}
                title={selected?.name}
                width={900}
            >
                {isFetching ? (
                    <Spin />
                ) : isError ? (
                    <Alert type='error' message='Không tải được ảnh chứng từ.' />
                ) : url ? (
                    <img className='block h-auto w-full' src={url} alt={selected?.name} />
                ) : null}
            </Modal>
        </>
    );
}

export default function BorrowingKitPanel({
    batchId,
    items,
    closed,
    receiveAction,
}: {
    batchId: string;
    items: Borrowing[];
    closed: boolean;
    receiveAction?: ReactNode;
}) {
    const client = useQueryClient();
    const { message, modal } = App.useApp();
    const [edit, setEdit] = useState<{ version: number; lines: KitLine[] }>();
    const [receivedAt, setReceivedAt] = useState<dayjs.Dayjs | null>(null);
    const [returnedAt, setReturnedAt] = useState<dayjs.Dayjs | null>(null);
    const [note, setNote] = useState('');
    const [returnCounts, setReturnCounts] = useState<Record<string, number>>({});
    const [kind, setKind] = useState<KitDocumentKind>('receipt');
    const q = useQuery({ queryKey: ['borrowing-kit', batchId], queryFn: () => borrowingKitService.get(batchId) });
    const receipt = q.data?.receipt;
    const saved = receipt?.lines ?? [];
    const lines = edit?.lines ?? saved;
    const members = items.filter((item) => item.status === 'active' || item.status === 'returned');
    const memberMap = new Map(members.map((item) => [item.id, item]));
    const invalidate = async () => {
        await Promise.all([
            client.invalidateQueries({ queryKey: ['borrowing-kit', batchId] }),
            client.invalidateQueries({ queryKey: ['borrowing-batch', batchId] }),
            client.invalidateQueries({ queryKey: ['borrowing-batches'] }),
            client.invalidateQueries({ queryKey: ['asset'] }),
        ]);
    };
    const save = useMutation({
        mutationFn: () =>
            borrowingKitService.save(batchId, {
                version: edit!.version,
                lines: edit!.lines,
                receivedAt: receivedAt?.toISOString(),
                note: note.trim() || undefined,
            }),
        onSuccess: async (next) => {
            client.setQueryData<BorrowingKit>(
                ['borrowing-kit', batchId],
                (value) => value && { ...value, receipt: next }
            );
            setEdit(undefined);
            setNote('');
            await invalidate();
            message.success('Đã lưu số thực nhận và phân bộ.');
        },
        onError: (e) => message.error(errorText(e, 'Không lưu được danh mục.')),
    });
    const checkedReturns = saved.flatMap((line) =>
        line.allocations.flatMap((a) => {
            const quantity = returnCounts[keyFor(line.id, a.borrowingId)] ?? 0;
            return quantity > 0 ? [{ lineId: line.id, borrowingId: a.borrowingId, quantity }] : [];
        })
    );
    const returns = useMutation({
        mutationFn: () =>
            borrowingKitService.returnParts(batchId, {
                version: receipt!.version,
                returnedAt: returnedAt!.toISOString(),
                entries: checkedReturns,
                note: note.trim() || undefined,
            }),
        onSuccess: async () => {
            setReturnCounts({});
            setNote('');
            await invalidate();
            message.success('Đã xác nhận trả linh kiện.');
        },
        onError: (e) => message.error(errorText(e, 'Không ghi nhận được lần trả.')),
    });
    const upload = useMutation({
        mutationFn: async (files: File[]) => {
            for (const file of files) await borrowingKitService.upload(batchId, file, kind);
        },
        onSuccess: () => message.success('Đã tải ảnh chứng từ.'),
        onError: (e) => message.error(errorText(e, 'Có ảnh chưa tải được. Kiểm tra danh sách trước khi thử lại.')),
        onSettled: () => client.invalidateQueries({ queryKey: ['borrowing-kit', batchId] }),
    });
    const change = (next: KitLine[]) =>
        setEdit((old) => ({ version: old?.version ?? receipt?.version ?? 0, lines: next }));
    const changeLine = (id: string, patch: Partial<KitLine>) =>
        change(lines.map((line) => (line.id === id ? { ...line, ...patch } : line)));
    const invalid = lines.some(
        (line) => !line.name.trim() || !line.unit.trim() || total(line, 'quantity') > line.expected
    );
    if (q.isPending) return <Spin />;
    if (q.isError)
        return (
            <Alert
                type='error'
                message='Không tải được hồ sơ nhận theo bộ.'
                action={<Button onClick={() => void q.refetch()}>Tải lại</Button>}
            />
        );

    return (
        <div className='grid gap-4'>
            <section className='grid gap-3 border-b border-slate-200 bg-white p-4'>
                <h2 className='m-0 text-base font-semibold'>Máy chính trong lô</h2>
                {members.length ? (
                    <ul className='m-0 grid list-none gap-1 p-0'>
                        {members.map((item) => (
                            <li key={item.id} className='flex flex-wrap items-center gap-2'>
                                <Link to={`/assets/${item.assetId}`}>{item.asset?.name ?? memberLabel(item)}</Link>
                                <Tag>{memberLabel(item)}</Tag>
                                {item.status === 'returned' && <Tag>Đã trả</Tag>}
                            </li>
                        ))}
                    </ul>
                ) : (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa xác nhận nhận máy chính' />
                )}
                {!closed && <div>{receiveAction}</div>}
            </section>
            <section className='grid gap-3 border-b border-slate-200 bg-white p-4'>
                <h2 className='m-0 text-base font-semibold'>Chứng từ bàn giao</h2>
                <KitDocumentList batchId={batchId} documents={q.data?.documents ?? []} canOrder={!upload.isPending} />
                <div className='flex flex-wrap items-center gap-2'>
                    <Select
                        aria-label='Loại ảnh'
                        value={kind}
                        onChange={setKind}
                        disabled={upload.isPending}
                        options={Object.entries(kinds).map(([value, label]) => ({ value, label }))}
                    />
                    <label className='inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-md border border-slate-300 px-3 focus-within:outline'>
                        <Camera size={16} /> {upload.isPending ? 'Đang tải ảnh…' : 'Chụp / tải ảnh'}
                        <input
                            type='file'
                            className='sr-only'
                            accept='image/jpeg,image/png,image/webp'
                            multiple
                            disabled={upload.isPending}
                            onChange={(e) => {
                                const files = Array.from(e.target.files ?? []);
                                e.target.value = '';
                                if (!files.length) return;
                                if (
                                    files.some((file) => file.size > 5 * 1024 * 1024) ||
                                    files.length + (q.data?.documents.length ?? 0) > 12
                                ) {
                                    message.error('Tối đa 12 ảnh mỗi lô, mỗi ảnh không quá 5 MB.');
                                    return;
                                }
                                upload.mutate(files);
                            }}
                        />
                    </label>
                </div>
            </section>
            <section className='grid gap-3 bg-white p-4'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                    <h2 className='m-0 text-base font-semibold'>Linh kiện theo bộ</h2>
                    {!closed && (
                        <Button
                            className='!min-h-11'
                            icon={<Plus size={16} />}
                            disabled={lines.length >= 100 || save.isPending}
                            onClick={() => change([...lines, emptyLine()])}
                        >
                            Thêm linh kiện
                        </Button>
                    )}
                </div>
                {!lines.length && (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa có danh mục linh kiện' />
                )}
                {lines.map((line) => (
                    <fieldset
                        key={line.id}
                        disabled={closed || save.isPending}
                        className='m-0 grid min-w-0 gap-3 rounded-lg border border-slate-200 p-3'
                    >
                        <div className='grid grid-cols-2 items-end gap-2 sm:grid-cols-[minmax(0,3fr)_minmax(0,1fr)_minmax(0,1fr)_auto]'>
                            <label className='col-span-2 grid gap-1 sm:col-span-1'>
                                Tên linh kiện
                                <Input
                                    value={line.name}
                                    maxLength={160}
                                    onChange={(e) => changeLine(line.id, { name: e.target.value })}
                                />
                            </label>
                            <label className='grid gap-1'>
                                Đơn vị
                                <Input
                                    value={line.unit}
                                    maxLength={32}
                                    onChange={(e) => changeLine(line.id, { unit: e.target.value })}
                                />
                            </label>
                            <label className='grid gap-1'>
                                Theo biên bản
                                <InputNumber
                                    className='!w-full'
                                    value={line.expected}
                                    min={0}
                                    max={100000}
                                    precision={0}
                                    onChange={(n) => changeLine(line.id, { expected: n ?? 0 })}
                                />
                            </label>
                            {!closed && !saved.find((s) => s.id === line.id)?.allocations.length && (
                                <Button
                                    aria-label='Bỏ dòng linh kiện'
                                    title='Bỏ dòng linh kiện'
                                    icon={<Trash2 size={16} />}
                                    onClick={() => change(lines.filter((s) => s.id !== line.id))}
                                />
                            )}
                        </div>
                        <div className='grid gap-2 sm:grid-cols-2'>
                            <label className='grid gap-1'>
                                Dòng biên bản
                                <Input
                                    maxLength={40}
                                    value={line.sourceRow}
                                    onChange={(e) => changeLine(line.id, { sourceRow: e.target.value })}
                                />
                            </label>
                            <label className='grid gap-1'>
                                Tình trạng / ghi chú
                                <Input
                                    maxLength={500}
                                    value={line.note}
                                    onChange={(e) => changeLine(line.id, { note: e.target.value })}
                                />
                            </label>
                        </div>
                        <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-4'>
                            {[null, ...members.map((item) => item.id)].map((member) => {
                                const a = line.allocations.find((x) => x.borrowingId === member);
                                const item = member && memberMap.get(member);
                                return (
                                    <label
                                        key={member ?? 'shared'}
                                        className='grid min-w-0 gap-1 [overflow-wrap:anywhere]'
                                    >
                                        {item ? memberLabel(item) : 'Chưa phân bộ'}
                                        <InputNumber
                                            className='!min-h-11 !w-full'
                                            aria-label={`SL nhận ${line.name} - ${item ? memberLabel(item) : 'chưa phân bộ'}`}
                                            disabled={closed || Boolean(item && item.status === 'returned')}
                                            value={a?.quantity ?? 0}
                                            min={a?.returned ?? 0}
                                            max={100000}
                                            precision={0}
                                            onChange={(n) =>
                                                changeLine(line.id, {
                                                    allocations: [
                                                        ...line.allocations.filter((x) => x.borrowingId !== member),
                                                        {
                                                            borrowingId: member,
                                                            quantity: n ?? 0,
                                                            returned: a?.returned ?? 0,
                                                        },
                                                    ],
                                                })
                                            }
                                        />
                                    </label>
                                );
                            })}
                        </div>
                        <div className='flex flex-wrap gap-x-4 gap-y-1 text-sm'>
                            <span>
                                Đã nhận{' '}
                                <strong>
                                    {total(line, 'quantity')}/{line.expected}
                                </strong>
                            </span>
                            <span>
                                Còn thiếu <strong>{Math.max(0, line.expected - total(line, 'quantity'))}</strong>
                            </span>
                            <span>
                                Đã trả <strong>{total(line, 'returned')}</strong>
                            </span>
                            <span>
                                Còn giữ <strong>{total(line, 'quantity') - total(line, 'returned')}</strong>
                            </span>
                        </div>
                        {!closed && total(line, 'quantity') < line.expected && (
                            <div>
                                <Button
                                    className='!h-auto !min-h-11 !whitespace-normal'
                                    onClick={() => {
                                        const shared = line.allocations.find((a) => a.borrowingId === null);
                                        changeLine(line.id, {
                                            allocations: [
                                                ...line.allocations.filter((a) => a.borrowingId !== null),
                                                {
                                                    borrowingId: null,
                                                    quantity:
                                                        (shared?.quantity ?? 0) +
                                                        line.expected -
                                                        total(line, 'quantity'),
                                                    returned: shared?.returned ?? 0,
                                                },
                                            ],
                                        });
                                    }}
                                >
                                    Điền đủ vào phần chưa phân bộ
                                </Button>
                            </div>
                        )}
                    </fieldset>
                ))}
                {!closed && edit && (
                    <div className='sticky bottom-0 z-10 flex flex-wrap items-center gap-2 border-t border-slate-200 bg-white py-3'>
                        <DatePicker
                            aria-label='Thời điểm nhận'
                            value={receivedAt}
                            onChange={setReceivedAt}
                            showTime
                            format='DD/MM/YYYY HH:mm'
                            placeholder='Thời điểm nhận'
                        />
                        <Input
                            className='!w-full sm:!w-56'
                            aria-label='Ghi chú lần nhận'
                            placeholder='Ghi chú lần nhận'
                            maxLength={500}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                        />
                        <Button onClick={() => setEdit(undefined)} disabled={save.isPending}>
                            Bỏ sửa
                        </Button>
                        <Button
                            type='primary'
                            className='!min-h-11'
                            icon={<ClipboardCheck size={16} />}
                            loading={save.isPending}
                            disabled={invalid}
                            onClick={() =>
                                modal.confirm({
                                    title: 'Xác nhận số thực nhận và phân bộ?',
                                    content: 'Danh mục này sẽ được lưu vào hồ sơ lô và hồ sơ từng bộ máy.',
                                    okText: 'Xác nhận',
                                    cancelText: 'Quay lại',
                                    onOk: () => save.mutateAsync(),
                                })
                            }
                        >
                            Xác nhận nhận
                        </Button>
                        {invalid && (
                            <span className='text-sm text-red-700'>
                                Kiểm tra tên, đơn vị và số lượng trên biên bản.
                            </span>
                        )}
                    </div>
                )}
            </section>
            {!closed && !edit && saved.some((line) => total(line, 'quantity') > total(line, 'returned')) && (
                <section className='grid gap-3 bg-white p-4'>
                    <h2 className='m-0 text-base font-semibold'>Đối chiếu khi trả</h2>
                    {saved.flatMap((line) =>
                        line.allocations.map((a) => {
                            const remaining = a.quantity - a.returned;
                            if (!remaining) return null;
                            const key = keyFor(line.id, a.borrowingId);
                            const item = a.borrowingId ? memberMap.get(a.borrowingId) : undefined;
                            return (
                                <label
                                    key={key}
                                    className='grid grid-cols-[minmax(0,1fr)_6rem] items-center gap-2 border-b border-slate-100 py-2'
                                >
                                    <span className='min-w-0 [overflow-wrap:anywhere]'>
                                        {line.name} · {item ? memberLabel(item) : 'Phần chung'}
                                        <small className='block text-slate-500'>
                                            Còn giữ {remaining} {line.unit}
                                        </small>
                                    </span>
                                    <InputNumber
                                        className='!min-h-11 !w-full'
                                        min={0}
                                        max={remaining}
                                        precision={0}
                                        value={returnCounts[key] ?? 0}
                                        onChange={(n) => setReturnCounts((old) => ({ ...old, [key]: n ?? 0 }))}
                                    />
                                </label>
                            );
                        })
                    )}
                    <div className='flex flex-wrap gap-2'>
                        <DatePicker
                            aria-label='Thời điểm trả'
                            value={returnedAt}
                            onChange={setReturnedAt}
                            showTime
                            format='DD/MM/YYYY HH:mm'
                            placeholder='Thời điểm trả'
                        />
                        <Input
                            className='!w-full sm:!w-64'
                            aria-label='Ghi chú lần trả'
                            placeholder='Ghi chú lần trả'
                            maxLength={500}
                            value={note}
                            onChange={(e) => setNote(e.target.value)}
                        />
                        <Button
                            className='!min-h-11'
                            loading={returns.isPending}
                            disabled={!returnedAt || !checkedReturns.length}
                            onClick={() =>
                                modal.confirm({
                                    title: 'Ghi nhận đã trả linh kiện?',
                                    okText: 'Xác nhận',
                                    cancelText: 'Quay lại',
                                    onOk: () => returns.mutateAsync(),
                                })
                            }
                        >
                            Xác nhận trả linh kiện
                        </Button>
                    </div>
                </section>
            )}
            {Boolean(q.data?.history.length) && (
                <details className='bg-white p-4'>
                    <summary className='cursor-pointer font-semibold'>Lịch sử nhận / trả linh kiện</summary>
                    <ul className='mb-0 grid gap-2 pt-3 text-sm'>
                        {q.data?.history.map((event) => (
                            <li key={event.version}>
                                {dateText(event.happenedAt)} ·{' '}
                                {event.action === 'return' ? 'Trả linh kiện' : 'Cập nhật thực nhận / phân bộ'}
                                {event.actorName ? ` · ${event.actorName}` : ''}
                                {event.note ? ` · ${event.note}` : ''}
                            </li>
                        ))}
                    </ul>
                </details>
            )}
        </div>
    );
}
