import { useMemo, useRef, useState } from 'react';
import { Alert, App, Button, ConfigProvider, Drawer, Input, InputNumber, Spin, Tag } from 'antd';
import {
    CheckOutlined,
    DeleteOutlined,
    InboxOutlined,
    MinusOutlined,
    PlusOutlined,
    ReloadOutlined,
    SearchOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery } from '@tanstack/react-query';
import dayjs from 'dayjs';
import CustodyReferenceSelect from './material-custody/CustodyReferenceSelect';
import {
    distributionService,
    ISSUE_POLICY_LABEL,
    type Distribution,
    type QuickIssueMaterial,
    type QuickIssuePayload,
} from '../core/services/material.service';

type Props = { plantId: string; onClose: () => void; onSuccess: (record: Distribution) => void };
type Row = QuickIssuePayload['items'][number] & { name: string; code?: string };
const fmt = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const money = (n: number) => n.toLocaleString('vi-VN', { maximumFractionDigits: 2 }) + ' đ';
const fold = (s: string) =>
    s
        .toLowerCase()
        .normalize('NFD')
        .replace(/[\u0300-\u036f]/g, '')
        .replace(/đ/g, 'd')
        .trim();

function gross(row: Row) {
    const net = Number((row.quantity * row.unitPrice).toFixed(2));
    return net + Number(((net * row.vatRate) / 100).toFixed(2));
}

function rowError(row: Row, material?: QuickIssueMaterial) {
    if (!material) return 'Không còn trong kho';
    if (material.unit !== row.unit || material.issuePolicy !== row.issuePolicy)
        return 'Quy cách đã đổi. Xóa và chọn lại.';
    if (row.quantity <= 0) return 'Nhập số lượng';
    if (material.wholeOnly && !Number.isInteger(row.quantity)) return 'Chỉ cấp số nguyên';
    if (row.quantity > material.currentStock) return 'Vượt tồn kho';
    if (row.unitPrice < 0 || row.vatRate < 0 || row.vatRate > 100) return 'Kiểm tra giá và VAT';
    return '';
}

export default function QuickIssueDrawer({ plantId, onClose, onSuccess }: Props) {
    const { message, modal } = App.useApp();
    const [holderName, setHolder] = useState('');
    const [targetLine, setLine] = useState('');
    const [campaign, setCampaign] = useState<string>();
    const [rows, setRows] = useState<Row[]>([]);
    const [search, setSearch] = useState('');
    const [limit, setLimit] = useState(5);
    const [expanded, setExpanded] = useState<string>();
    const requestId = useRef<string | null>(null);
    const locked = useRef(false);
    const options = useQuery({
        queryKey: ['materials', 'inventory', 'quick-issue', plantId],
        queryFn: distributionService.quickOptions,
        refetchOnMount: 'always',
        retry: 1,
    });
    const inventory = useMemo(() => {
        const materials = options.data?.plantId === plantId ? options.data.materials : [];
        return new Map(materials.map((m) => [m.materialId, m]));
    }, [options.data, plantId]);
    const matches = useMemo(() => {
        const words = fold(search).split(/\s+/);
        return [...inventory.values()]
            .filter((m) => {
                const key = fold([m.code, m.name].join(' '));
                return words.every((word) => key.includes(word));
            })
            .sort(
                (a, b) =>
                    (b.lastIssuedAt || '').localeCompare(a.lastIssuedAt || '') || a.name.localeCompare(b.name, 'vi')
            );
    }, [search, inventory]);
    const selected = new Set(rows.map((r) => r.materialId));
    const needsReturn = rows.some((r) => r.issuePolicy === 'recoverable');
    const missing = rows.filter((r) => !r.unitPrice).length;
    const total = rows.reduce((sum, row) => sum + gross(row), 0);
    const invalid =
        !rows.length ||
        !holderName.trim() ||
        !targetLine.trim() ||
        (needsReturn && !campaign) ||
        rows.some((row) => rowError(row, inventory.get(row.materialId))) ||
        !options.isSuccess ||
        options.isFetching;

    const update = (id: string, change: Partial<Row>) =>
        setRows((prev) => prev.map((row) => (row.materialId === id ? { ...row, ...change } : row)));
    function add(m: QuickIssueMaterial) {
        const row: Row = {
            materialId: m.materialId,
            name: m.name,
            code: m.code,
            unit: m.unit,
            issuePolicy: m.issuePolicy,
            quantity: Math.min(1, m.currentStock),
            unitPrice: 0,
            vatRate: 0,
        };
        setRows((prev) => (prev.some((x) => x.materialId === row.materialId) ? prev : [...prev, row]));
        setSearch('');
        setLimit(5);
    }
    function remove(id: string) {
        const rest = rows.filter((row) => row.materialId !== id);
        setRows(rest);
        if (!rest.some((row) => row.issuePolicy === 'recoverable')) setCampaign(undefined);
        if (expanded === id) setExpanded(undefined);
    }

    const issue = useMutation({
        mutationFn: distributionService.quickIssue,
        retry: false,
        onSuccess: (record) => {
            message.success('Đã cấp vật tư · ' + record.distributionCode);
            onSuccess(record);
        },
        onError: (err) => {
            locked.current = false;
            message.error(err.message || 'Chưa xác nhận được giao dịch. Kiểm tra lại danh sách phiếu.');
            void options.refetch();
        },
    });
    function confirm() {
        if (invalid || locked.current) return;
        const payload: QuickIssuePayload = {
            requestId: (requestId.current ??= crypto.randomUUID()),
            targetLine: targetLine.trim(),
            holderName: holderName.trim(),
            usageCampaignId: needsReturn ? campaign : undefined,
            items: rows.map(({ materialId, unit, issuePolicy, quantity, unitPrice, vatRate, note }) => ({
                materialId,
                unit,
                issuePolicy,
                quantity,
                unitPrice,
                vatRate,
                note: note?.trim() || undefined,
            })),
        };
        modal.confirm({
            title: 'Xác nhận xuất kho CS1',
            content: (
                <div className='break-words'>
                    <strong>
                        {payload.holderName} · {payload.targetLine}
                    </strong>
                    <div className='my-3 max-h-[35dvh] overflow-y-auto'>
                        {rows.map((row) => (
                            <div
                                key={row.materialId}
                                className='flex justify-between gap-3 border-b border-slate-100 py-1'
                            >
                                <span>
                                    {row.name}
                                    {row.issuePolicy === 'recoverable' && ' (thu hồi)'}
                                </span>
                                <b className='shrink-0'>
                                    {fmt(row.quantity)} {row.unit}
                                </b>
                            </div>
                        ))}
                    </div>
                    {missing > 0 && (
                        <div className='text-amber-800'>{missing} dòng chưa có giá, cần bổ sung sau khi cấp.</div>
                    )}
                    {missing < rows.length && (
                        <div>
                            Giá trị đã có giá (gồm VAT): <b>{money(total)}</b>
                        </div>
                    )}
                </div>
            ),
            okText: 'Xác nhận cấp',
            cancelText: 'Quay lại',
            onOk: () => {
                if (locked.current) return;
                locked.current = true;
                issue.mutate(payload);
            },
        });
    }
    const close = () => {
        if (locked.current) return;
        if (!rows.length) return onClose();
        modal.confirm({
            title: 'Bỏ phiếu cấp nhanh đang nhập?',
            okText: 'Bỏ phiếu',
            okButtonProps: { danger: true },
            cancelText: 'Tiếp tục nhập',
            onOk: onClose,
        });
    };

    return (
        <Drawer
            open
            title={
                <span className='flex items-center gap-2'>
                    <InboxOutlined className='text-emerald-700' /> Cấp nhanh · CS1
                </span>
            }
            size='min(100vw, 740px)'
            onClose={close}
            keyboard={!issue.isPending}
            styles={{ body: { padding: 0 }, footer: { padding: '12px 16px max(12px, env(safe-area-inset-bottom))' } }}
            footer={
                <div className='flex items-center justify-between gap-2'>
                    <div className='min-w-0 text-xs text-slate-600'>
                        {rows.length} dòng
                        {missing > 0 && <span className='font-medium text-amber-800'> · {missing} thiếu giá</span>}
                        <div className='mt-0.5 text-sm font-semibold text-slate-900'>
                            {!rows.length
                                ? 'Chưa có vật tư'
                                : missing === rows.length
                                  ? 'Chưa có đơn giá'
                                  : (missing ? 'Tạm tính ' : 'Gồm VAT ') + money(total)}
                        </div>
                    </div>
                    <Button
                        aria-label='Cấp vật tư'
                        className='!h-11 shrink-0'
                        type='primary'
                        icon={<CheckOutlined />}
                        loading={issue.isPending}
                        disabled={invalid}
                        onClick={confirm}
                    >
                        Cấp vật tư
                    </Button>
                </div>
            }
        >
            <ConfigProvider componentSize='large'>
                <div className='space-y-5 p-4 sm:p-6' inert={issue.isPending}>
                    <section>
                        <div className='grid grid-cols-[minmax(0,3fr)_minmax(0,2fr)] gap-3'>
                            <label className='text-sm font-medium'>
                                Tổ trưởng
                                <Input
                                    aria-label='Tổ trưởng'
                                    className='mt-1'
                                    maxLength={100}
                                    placeholder='Họ và tên'
                                    value={holderName}
                                    onChange={(e) => setHolder(e.target.value)}
                                />
                            </label>
                            <label className='text-sm font-medium'>
                                Tổ / chuyền
                                <Input
                                    aria-label='Tổ / chuyền'
                                    className='mt-1'
                                    maxLength={100}
                                    placeholder='Tên tổ'
                                    value={targetLine}
                                    onChange={(e) => setLine(e.target.value)}
                                />
                            </label>
                        </div>
                        {!!options.data?.teams.length && (
                            <div className='mt-2 flex gap-2 overflow-x-auto'>
                                {options.data.teams.map((team) => (
                                    <Button
                                        className='!h-10 shrink-0'
                                        size='middle'
                                        key={JSON.stringify(team)}
                                        type={
                                            team.holderName === holderName && team.targetLine === targetLine
                                                ? 'primary'
                                                : 'default'
                                        }
                                        onClick={() => {
                                            setHolder(team.holderName);
                                            setLine(team.targetLine);
                                        }}
                                    >
                                        {team.holderName} · {team.targetLine}
                                    </Button>
                                ))}
                            </div>
                        )}
                    </section>
                    <section className='border-t border-slate-200 pt-4'>
                        <div className='mb-2 flex items-center justify-between gap-2'>
                            <h3 className='!m-0 text-sm font-semibold'>Vật tư còn tồn ({inventory.size})</h3>
                            <Button
                                type='text'
                                aria-label='Làm mới tồn kho'
                                title='Làm mới tồn kho'
                                icon={<ReloadOutlined />}
                                loading={options.isFetching}
                                onClick={() => void options.refetch()}
                            />
                        </div>
                        <Input
                            prefix={<SearchOutlined className='text-slate-400' />}
                            allowClear
                            placeholder='Tìm tên hoặc mã vật tư'
                            value={search}
                            onChange={(e) => {
                                setSearch(e.target.value);
                                setLimit(5);
                            }}
                        />
                        {options.isError || (options.data && options.data.plantId !== plantId) ? (
                            <Alert className='mt-2' type='error' title='Không tải được kho CS1. Hãy làm mới tồn kho.' />
                        ) : options.isLoading ? (
                            <Spin className='!block py-5' />
                        ) : (
                            <>
                                {!matches.length && (
                                    <div className='py-4 text-center text-slate-500'>Không có vật tư phù hợp</div>
                                )}
                                <div className='max-h-52 divide-y divide-slate-100 overflow-y-auto'>
                                    {matches.slice(0, limit).map((m) => (
                                        <button
                                            key={m.materialId}
                                            type='button'
                                            disabled={selected.has(m.materialId)}
                                            className='flex min-h-14 w-full cursor-pointer items-center gap-3 rounded-sm px-1 py-2 text-left hover:bg-blue-50 disabled:cursor-default disabled:bg-emerald-50'
                                            onClick={() => add(m)}
                                        >
                                            <span className='min-w-0 flex-1'>
                                                <span className='block text-sm font-medium break-words text-slate-900'>
                                                    {m.name}
                                                </span>
                                                <span className='block text-xs break-words text-slate-500'>
                                                    {[m.code, ISSUE_POLICY_LABEL[m.issuePolicy]]
                                                        .filter(Boolean)
                                                        .join(' · ')}
                                                </span>
                                            </span>
                                            <span className='max-w-[34%] text-right text-sm font-semibold text-slate-700'>
                                                {fmt(m.currentStock)} {m.unit}
                                            </span>
                                            {selected.has(m.materialId) ? (
                                                <CheckOutlined className='text-emerald-700' />
                                            ) : (
                                                <PlusOutlined className='text-blue-600' />
                                            )}
                                        </button>
                                    ))}
                                    {matches.length > limit && (
                                        <Button type='link' block onClick={() => setLimit(limit + 25)}>
                                            Xem thêm ({matches.length - limit})
                                        </Button>
                                    )}
                                </div>
                            </>
                        )}
                    </section>
                    {rows.length > 0 && (
                        <section>
                            <h3 className='!mb-2 text-base font-semibold'>Đã chọn ({rows.length})</h3>
                            {needsReturn && (
                                <div className='mb-2 rounded-lg bg-blue-50 p-3'>
                                    <div className='mb-1 text-sm font-semibold text-blue-900'>
                                        Đợt mã hàng cần thu hồi *
                                    </div>
                                    <CustodyReferenceSelect
                                        plantId={plantId}
                                        kind='campaign'
                                        value={campaign}
                                        onChange={setCampaign}
                                    />
                                </div>
                            )}
                            <div className='divide-y divide-slate-200'>
                                {rows.map((row) => {
                                    const id = row.materialId;
                                    const m = inventory.get(id);
                                    const error = rowError(row, m);
                                    const last = m?.lastPrice;
                                    const editing = id === expanded;
                                    return (
                                        <div key={id} className='py-3'>
                                            <div className='flex items-start justify-between gap-2'>
                                                <div className='min-w-0 break-words'>
                                                    <div className='text-sm font-semibold'>
                                                        {row.name}{' '}
                                                        <span className='font-normal text-slate-500'>{row.code}</span>
                                                    </div>
                                                    <Tag
                                                        className='!mt-1'
                                                        color={
                                                            row.issuePolicy === 'recoverable'
                                                                ? 'blue'
                                                                : row.issuePolicy === 'replacement'
                                                                  ? 'gold'
                                                                  : 'default'
                                                        }
                                                    >
                                                        {ISSUE_POLICY_LABEL[row.issuePolicy]}
                                                    </Tag>
                                                </div>
                                                <Button
                                                    type='text'
                                                    danger
                                                    title='Xóa dòng'
                                                    aria-label={'Xóa ' + row.name}
                                                    className='!size-11'
                                                    icon={<DeleteOutlined />}
                                                    onClick={() => remove(id)}
                                                />
                                            </div>
                                            <div className='mt-2 flex flex-wrap items-center justify-between gap-2'>
                                                <div className='flex items-center gap-1'>
                                                    <Button
                                                        className='!size-11'
                                                        aria-label={'Giảm ' + row.name}
                                                        icon={<MinusOutlined />}
                                                        disabled={row.quantity <= 1}
                                                        onClick={() =>
                                                            update(id, {
                                                                quantity: Number((row.quantity - 1).toFixed(6)),
                                                            })
                                                        }
                                                    />
                                                    <InputNumber
                                                        className='!w-24'
                                                        aria-label={'Số lượng ' + row.name}
                                                        controls={false}
                                                        min={0}
                                                        status={error ? 'error' : undefined}
                                                        value={row.quantity || null}
                                                        onChange={(v) => update(id, { quantity: v ?? 0 })}
                                                    />
                                                    <Button
                                                        className='!size-11'
                                                        aria-label={'Tăng ' + row.name}
                                                        icon={<PlusOutlined />}
                                                        disabled={!m || row.quantity + 1 > m.currentStock}
                                                        onClick={() =>
                                                            update(id, {
                                                                quantity: Number((row.quantity + 1).toFixed(6)),
                                                            })
                                                        }
                                                    />
                                                    <span className='ml-1 text-xs text-slate-600'>{row.unit}</span>
                                                </div>
                                                {error ? (
                                                    <span role='alert' className='text-sm text-red-700'>
                                                        {error}
                                                    </span>
                                                ) : (
                                                    <span className='text-sm text-emerald-800'>
                                                        Sau cấp:{' '}
                                                        <b>
                                                            {fmt(
                                                                Number(
                                                                    ((m?.currentStock ?? 0) - row.quantity).toFixed(6)
                                                                )
                                                            )}{' '}
                                                            {row.unit}
                                                        </b>
                                                    </span>
                                                )}
                                            </div>
                                            <div className='mt-1 flex flex-wrap items-center justify-between gap-x-3 text-sm'>
                                                <Button
                                                    type='link'
                                                    className='!px-0'
                                                    size='middle'
                                                    aria-expanded={editing}
                                                    onClick={() => setExpanded(editing ? undefined : id)}
                                                >
                                                    {editing ? 'Thu gọn' : 'Giá, VAT & ghi chú'}
                                                </Button>
                                                {row.unitPrice ? (
                                                    <strong>{money(gross(row))}</strong>
                                                ) : (
                                                    <span className='text-amber-800'>Chưa có giá</span>
                                                )}
                                            </div>
                                            {editing && (
                                                <div className='space-y-2 pt-1'>
                                                    {last && (
                                                        <Button
                                                            block
                                                            size='middle'
                                                            className='!h-auto !py-2 !whitespace-normal'
                                                            onClick={() =>
                                                                update(id, {
                                                                    unitPrice: last.unitPrice,
                                                                    vatRate: last.vatRate,
                                                                })
                                                            }
                                                        >
                                                            Dùng giá cấp{' '}
                                                            {last.date ? dayjs(last.date).format('DD/MM/YY') : 'trước'}:{' '}
                                                            {money(last.unitPrice)}/{row.unit} · VAT {last.vatRate}%
                                                        </Button>
                                                    )}
                                                    <div className='grid grid-cols-[minmax(0,2fr)_minmax(0,1fr)] gap-2'>
                                                        <label>
                                                            Đơn giá / {row.unit}
                                                            <InputNumber
                                                                aria-label={'Đơn giá ' + row.name}
                                                                className='!w-full'
                                                                controls={false}
                                                                min={0}
                                                                placeholder='Chưa VAT'
                                                                value={row.unitPrice || null}
                                                                onChange={(v) => update(id, { unitPrice: v ?? 0 })}
                                                            />
                                                        </label>
                                                        <label>
                                                            VAT (%)
                                                            <InputNumber
                                                                aria-label={'VAT ' + row.name}
                                                                className='!w-full'
                                                                controls={false}
                                                                min={0}
                                                                max={100}
                                                                value={row.vatRate}
                                                                onChange={(v) => update(id, { vatRate: v ?? 0 })}
                                                            />
                                                        </label>
                                                    </div>
                                                    <Input
                                                        maxLength={500}
                                                        value={row.note || ''}
                                                        placeholder={
                                                            row.issuePolicy === 'replacement'
                                                                ? 'Lý do thay (không bắt buộc)'
                                                                : 'Ghi chú'
                                                        }
                                                        onChange={(e) => update(id, { note: e.target.value })}
                                                    />
                                                </div>
                                            )}
                                            {!editing && row.note && (
                                                <div className='text-xs break-words text-slate-600'>{row.note}</div>
                                            )}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    )}
                </div>
            </ConfigProvider>
        </Drawer>
    );
}
