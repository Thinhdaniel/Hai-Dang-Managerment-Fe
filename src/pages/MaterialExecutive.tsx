import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
    Alert,
    App,
    Button,
    DatePicker,
    Drawer,
    Empty,
    Input,
    Pagination,
    Segmented,
    Select,
    Skeleton,
    Tooltip,
} from 'antd';
import {
    ArrowDownOutlined,
    ArrowUpOutlined,
    DownloadOutlined,
    ReloadOutlined,
    RightOutlined,
    SearchOutlined,
    ShoppingCartOutlined,
    SwapOutlined,
    UndoOutlined,
    WalletOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import EChart, { type EChartsCoreOption } from '../components/charts/EChart';
import {
    executiveService,
    type CostEntry,
    type CostMetric,
    type CostRow,
    type ExecutiveReport,
} from '../core/services/material-executive.service';
import './MaterialExecutive.css';

type Breakdown = 'materials' | 'plants' | 'buyers' | 'teams' | 'categories';
type Measure = 'net' | 'issued';
type Focus = { label: string; metric: CostMetric; group?: Breakdown; key?: string; day?: string };
const labels = {
    received: 'Mua thực nhận',
    refund: 'Trả nhà cung cấp',
    internal: 'Cấp nội bộ',
    transfer: 'Cấp cơ sở',
    net: 'Mua thuần',
    issued: 'Giá trị cấp',
    unpriced: 'Dòng giá trị 0',
    legacy: 'Dữ liệu cũ',
};
const groups = {
    materials: 'Vật tư',
    plants: 'Nơi hưởng',
    buyers: 'Nơi mua',
    teams: 'Tổ trưởng',
    categories: 'Nhóm chi phí',
};
const fmt = new Intl.NumberFormat('vi-VN', { maximumFractionDigits: 2 });
const money = (v: number) => fmt.format(v) + ' đ';
const diff = (a: number, b: number) => (Math.round(a * 100) - Math.round(b * 100)) / 100;
const plus = (v: number) => (v > 0 ? '+' : '') + money(v);
const local = (date: string | number) => new Date(+new Date(date) + 7 * 3600000).toISOString().slice(0, 19);
const stamp = (date: string, partial: boolean) =>
    dayjs(local(date)).format(partial ? 'DD/MM/YYYY HH:mm' : 'DD/MM/YYYY');
const matches = (e: CostEntry, f: Focus) => {
    if (f.day && e.date.slice(-2) !== f.day) return false;
    if (f.group === 'teams' && (e.kind !== 'internal' || e.plantId + ':' + e.team !== f.key)) return false;
    if (f.group === 'plants' && e.plantId !== f.key) return false;
    if (f.group === 'buyers' && e.sourceId !== f.key) return false;
    if (f.group === 'materials' && e.materialId !== f.key) return false;
    if (f.group === 'categories' && e.category !== f.key) return false;
    if (f.metric === 'net') return e.kind === 'received' || e.kind === 'refund';
    if (f.metric === 'issued') return e.kind === 'internal' || e.kind === 'transfer';
    if (f.metric === 'unpriced' || f.metric === 'legacy') return e[f.metric];
    return f.metric === e.kind;
};

function Delta({ a, b }: { a: number; b: number }) {
    const delta = diff(a, b);
    const rate = b > 0 ? fmt.format(Math.abs((delta / b) * 100)) + '%' : a > 0 && !b ? 'Mới' : 'Không so %';
    return (
        <span className={'mx-delta ' + (delta > 0 ? 'up' : delta < 0 ? 'down' : '')}>
            {delta > 0 ? <ArrowUpOutlined /> : delta < 0 ? <ArrowDownOutlined /> : null}
            {delta === 0 ? 'Không đổi' : rate}
        </span>
    );
}

function Journal({ data, focus, close }: { data: ExecutiveReport; focus: Focus; close: () => void }) {
    const [search, setSearch] = useState('');
    const [page, setPage] = useState(1);
    const list = useMemo(
        () =>
            data.entries.filter(
                (e) =>
                    matches(e, focus) &&
                    [e.material, e.code, e.reference, e.team, e.supplier, e.source, e.plant, e.date, labels[e.kind]]
                        .join(' ')
                        .toLowerCase()
                        .includes(search.trim().toLowerCase())
            ),
        [data, focus, search]
    );
    const subtotal = (previous: boolean) => {
        const rows = list.filter((e) => e.previous === previous);
        if (focus.metric === 'unpriced' || focus.metric === 'legacy') return rows.length + ' dòng';
        return money(
            rows.reduce(
                (s, e) => s + Math.round(e.amount * 100) * (e.kind === 'refund' && focus.metric === 'net' ? -1 : 1),
                0
            ) / 100
        );
    };
    return (
        <Drawer open onClose={close} title={focus.label} size='min(580px,100vw)' className='mx-journal'>
            <div className='mx-muted'>
                {data.scope} · {labels[focus.metric]}
            </div>
            <div className='mx-pair'>
                <div>
                    Đến {stamp(data.period.endDate, data.period.partial)}
                    <strong>{subtotal(false)}</strong>
                </div>
                <div>
                    Đến {stamp(data.period.previousEnd, data.period.partial)}
                    <strong>{subtotal(true)}</strong>
                </div>
            </div>
            <Input
                allowClear
                prefix={<SearchOutlined />}
                placeholder='Tìm chứng từ, vật tư, nhà cung cấp…'
                value={search}
                onChange={(e) => {
                    setSearch(e.target.value);
                    setPage(1);
                }}
            />
            {!list.length && <Empty description='Không có dòng phù hợp' />}
            {list.slice((page - 1) * 12, page * 12).map((e, i) => (
                <article key={i}>
                    <div className='mx-flex'>
                        <span>
                            {dayjs(e.date).format('DD/MM/YYYY')} · {labels[e.kind]}
                        </span>
                        <b>{money(e.kind === 'refund' && focus.metric === 'net' ? -e.amount : e.amount)}</b>
                    </div>
                    <strong>
                        {e.material}
                        {e.code && ' · ' + e.code}
                    </strong>
                    <div>
                        {e.reference} · {e.source && e.source !== e.plant ? e.source + ' → ' : ''}
                        {e.plant}
                    </div>
                    {(e.supplier || e.team) && <div>{e.supplier || e.team}</div>}
                    <div>
                        {fmt.format(e.quantity)} {e.unit}
                        {e.stockQuantity !== e.quantity && ' = ' + fmt.format(e.stockQuantity) + ' ' + e.stockUnit}
                        {e.unitPrice != null && ' · ' + money(e.unitPrice) + '/' + e.unit}
                        {e.vat != null && ' · VAT ' + fmt.format(e.vat) + '%'}
                    </div>
                    {e.unpriced && <em>Giá trị 0, cần đối chiếu. </em>}
                    {e.legacy && <em>Dữ liệu cũ, kiểm tra chứng từ gốc.</em>}
                </article>
            ))}
            <Pagination simple hideOnSinglePage current={page} total={list.length} pageSize={12} onChange={setPage} />
        </Drawer>
    );
}

function Daily({ data, metric, open }: { data: ExecutiveReport; metric: Measure; open: (focus: Focus) => void }) {
    const option = useMemo<EChartsCoreOption>(() => {
        const { endDate, previousEnd, month, previousMonth } = data.period;
        const end = Number(local(endDate).slice(8, 10)),
            prev = Number(local(previousEnd).slice(8, 10));
        const days = Array.from({ length: Math.max(end, prev) }, (_, i) => String(i + 1).padStart(2, '0'));
        const amounts = new Map(data.days.map((d) => [d.key, d]));
        const series = (previous: boolean) => ({
            name: dayjs((previous ? previousMonth : month) + '-01').format('MM/YYYY'),
            type: 'bar',
            itemStyle: { color: previous ? '#b6c8dc' : '#087e79', borderRadius: [2, 2, 0, 0] },
            barMaxWidth: 24,
            data: days.map((d, i) =>
                i >= (previous ? prev : end) ? null : (amounts.get(d)?.[previous ? 'previous' : 'current'][metric] ?? 0)
            ),
        });
        return {
            animationDuration: 300,
            legend: { right: 0, top: 0, itemWidth: 12, itemHeight: 10, selectedMode: false },
            grid: { left: 5, right: 10, top: 46, bottom: 3, containLabel: true },
            tooltip: {
                trigger: 'axis',
                confine: true,
                axisPointer: { type: 'shadow' },
                valueFormatter: (v: number) => (v == null ? '—' : money(v)),
            },
            xAxis: {
                type: 'category',
                data: days,
                axisTick: { show: false },
                axisLine: { lineStyle: { color: '#cfdae4' } },
                axisLabel: { color: '#54677e' },
            },
            yAxis: {
                type: 'value',
                axisLabel: {
                    color: '#54677e',
                    formatter: (n: number) => new Intl.NumberFormat('vi-VN', { notation: 'compact' }).format(n),
                },
                splitLine: { lineStyle: { color: '#e6edf3', type: 'dashed' } },
            },
            series: [series(false), series(true)],
        };
    }, [metric, data]);
    return (
        <EChart
            option={option}
            height={222}
            onEvents={{
                click: (p) => {
                    const day = (p as { name: string }).name;
                    open({ day, metric, label: labels[metric] + ' · Ngày ' + day });
                },
            }}
        />
    );
}

function Board({ data }: { data: ExecutiveReport }) {
    const [metric, setMetric] = useState<Measure>('net');
    const [group, setGroup] = useState<Breakdown>('materials');
    const [focus, open] = useState<Focus>();
    const [page, setPage] = useState(1);
    const [search, setSearch] = useState('');
    const [sort, setSort] = useState<'increase' | 'amount' | 'decrease'>('increase');
    const { current: a, previous: b } = data.summary;
    const { endDate, previousEnd, partial } = data.period;
    const rows = useMemo(
        () =>
            data[group]
                .filter((r) => (r.name + ' ' + r.code).toLowerCase().includes(search.toLowerCase().trim()))
                .sort((x, y) => {
                    const gap =
                        diff(y.current[metric], y.previous[metric]) - diff(x.current[metric], x.previous[metric]);
                    return (
                        (sort === 'amount' ? 0 : sort === 'increase' ? gap : -gap) ||
                        y.current[metric] - x.current[metric] ||
                        x.name.localeCompare(y.name, 'vi')
                    );
                }),
        [data, group, metric, sort, search]
    );
    const selectRow = (r: CostRow, by: Breakdown) => open({ group: by, key: r.key, label: r.name, metric });
    const inspect = (key: CostMetric) => open({ metric: key, label: labels[key] });
    const cards = [
        ['net', WalletOutlined, 'Thực nhận trừ trả NCC'],
        ['received', ShoppingCartOutlined, 'Theo ngày nhập thực tế'],
        ['refund', UndoOutlined, 'Theo ngày trả hàng'],
        ['issued', SwapOutlined, 'Không cộng vào tiền mua'],
    ] as const;
    const top = data.materials
        .filter((r) => diff(r.current[metric], r.previous[metric]) > 0)
        .sort((x, y) => diff(y.current[metric], y.previous[metric]) - diff(x.current[metric], x.previous[metric]))
        .slice(0, 4);
    return (
        <>
            <div className='mx-period'>
                Từ đầu tháng đến {stamp(endDate, partial)} · So với đầu tháng đến {stamp(previousEnd, partial)} · Giờ
                Việt Nam
            </div>
            <div className='mx-kpis'>
                {cards.map(([k, Icon, hint]) => (
                    <button type='button' key={k} onClick={() => inspect(k)}>
                        <span>
                            <Icon /> {labels[k]}
                        </span>
                        <strong>{money(a[k])}</strong>
                        <div className='mx-flex'>
                            <Delta a={a[k]} b={b[k]} />
                            <small>{plus(diff(a[k], b[k]))}</small>
                        </div>
                        <small>{hint}</small>
                    </button>
                ))}
            </div>
            <div className='mx-extra'>
                <button onClick={() => inspect('internal')}>
                    Cấp nội bộ <b>{money(a.internal)}</b>
                </button>
                <button onClick={() => inspect('transfer')}>
                    Cấp cơ sở <b>{money(a.transfer)}</b>
                </button>
                {(['unpriced', 'legacy'] as const).map(
                    (k) =>
                        a[k] + b[k] > 0 && (
                            <button className='mx-review' key={k} onClick={() => inspect(k)}>
                                {labels[k]}: {a[k]} · Kỳ trước: {b[k]} <RightOutlined />
                            </button>
                        )
                )}
            </div>
            {!a.count && (
                <Alert type='info' showIcon title='Kỳ này chưa có phát sinh. Các dòng so sánh thuộc kỳ trước.' />
            )}
            <div className='mx-flex mx-view'>
                <h2>Biến động theo ngày</h2>
                <Segmented
                    value={metric}
                    options={[
                        { label: labels.net, value: 'net' },
                        { label: labels.issued, value: 'issued' },
                    ]}
                    onChange={(v) => {
                        setMetric(v as Measure);
                        setPage(1);
                        if ((v === 'net' && group === 'teams') || (v === 'issued' && group === 'buyers')) {
                            setGroup('materials');
                            setSearch('');
                        }
                    }}
                />
            </div>
            <div className='mx-overview'>
                <div className='mx-chart'>
                    <Daily data={data} metric={metric} open={open} />
                </div>
                <div className='mx-top'>
                    <h3>Vật tư tăng nhiều nhất</h3>
                    <div className='mx-muted'>{labels[metric]} · Chênh lệch so với kỳ trước</div>
                    {!top.length && <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Không có vật tư tăng' />}
                    {top.map((r) => (
                        <button key={r.key} onClick={() => selectRow(r, 'materials')}>
                            <span>{r.name}</span>
                            <b>{plus(diff(r.current[metric], r.previous[metric]))}</b>
                            <i
                                style={{
                                    width:
                                        (100 * diff(r.current[metric], r.previous[metric])) /
                                            diff(top[0].current[metric], top[0].previous[metric]) +
                                        '%',
                                }}
                            />
                        </button>
                    ))}
                </div>
            </div>
            <div className='mx-flex mx-view'>
                <h2>Đối chiếu · {group === 'teams' ? 'Cấp nội bộ' : labels[metric]}</h2>
                <div className='mx-tabs'>
                    {(Object.keys(groups) as Breakdown[]).map((g) => (
                        <button
                            key={g}
                            aria-pressed={group === g}
                            onClick={() => {
                                setGroup(g);
                                setSearch('');
                                setPage(1);
                                if (g === 'teams') setMetric('issued');
                                if (g === 'buyers') setMetric('net');
                            }}
                        >
                            {groups[g]}
                        </button>
                    ))}
                </div>
            </div>
            {group === 'teams' && (
                <p className='mx-muted'>
                    Chỉ tính phiếu cấp nội bộ. Phiếu không ghi tổ trưởng được tách riêng theo cơ sở.
                </p>
            )}
            {group === 'categories' && <p className='mx-muted'>Phân loại theo danh mục vật tư hiện tại.</p>}
            {group === 'buyers' && <p className='mx-muted'>Theo kho mua trên đơn · Nơi hưởng: {data.scope}</p>}
            <div className='mx-tools'>
                <Input
                    prefix={<SearchOutlined />}
                    placeholder={'Tìm ' + groups[group].toLowerCase()}
                    allowClear
                    value={search}
                    onChange={(e) => {
                        setSearch(e.target.value);
                        setPage(1);
                    }}
                />
                <Select
                    aria-label='Sắp xếp'
                    value={sort}
                    onChange={(v) => {
                        setSort(v);
                        setPage(1);
                    }}
                    options={[
                        { value: 'increase', label: 'Tăng nhiều nhất' },
                        { value: 'amount', label: 'Giá trị cao nhất' },
                        { value: 'decrease', label: 'Giảm nhiều nhất' },
                    ]}
                />
            </div>
            <div className='mx-grid mx-head'>
                <span>{groups[group]}</span>
                <span>Kỳ này</span>
                <span>Kỳ trước</span>
                <span>Chênh lệch</span>
                <span>Thay đổi</span>
            </div>
            {!rows.length && <Empty description='Không có dữ liệu phù hợp' />}
            {rows.slice((page - 1) * 10, page * 10).map((r) => (
                <button className='mx-grid mx-row' key={r.key} onClick={() => selectRow(r, group)}>
                    <span>
                        <b>{r.name}</b>
                        {r.code && <small>{r.code}</small>}
                    </span>
                    <span>
                        <small>Kỳ này</small>
                        <b>{money(r.current[metric])}</b>
                    </span>
                    <span>
                        <small>Kỳ trước</small>
                        {money(r.previous[metric])}
                    </span>
                    <span>
                        <small>Chênh lệch</small>
                        {plus(diff(r.current[metric], r.previous[metric]))}
                    </span>
                    <span>
                        <Delta a={r.current[metric]} b={r.previous[metric]} />
                    </span>
                    <RightOutlined />
                </button>
            ))}
            <Pagination
                align='end'
                simple
                hideOnSinglePage
                current={page}
                total={rows.length}
                pageSize={10}
                onChange={setPage}
            />
            {focus && <Journal data={data} focus={focus} close={() => open(undefined)} />}
        </>
    );
}

export default function MaterialExecutive() {
    const { message } = App.useApp();
    const today = local(Date.now()).slice(0, 7);
    const [month, setMonth] = useState(today);
    const [plantId, setPlant] = useState<string>();
    const filters = { month, plantId };
    const query = useQuery({
        queryKey: ['material-report-executive', filters],
        queryFn: () => executiveService.get(filters),
        retry: 1,
    });
    const [exporting, setExporting] = useState(false);
    const download = async () => {
        setExporting(true);
        try {
            await executiveService.download(filters);
        } catch {
            message.error('Không xuất được báo cáo. Vui lòng thử lại.');
        } finally {
            setExporting(false);
        }
    };
    return (
        <section className='mx-report'>
            <header className='mx-flex'>
                <div>
                    <h1>Chi phí vật tư</h1>
                    <div className='mx-muted'>Theo cơ sở hưởng / nhận cấp · Giá trị gồm VAT</div>
                </div>
                <div className='mx-controls'>
                    <DatePicker
                        picker='month'
                        format='MM/YYYY'
                        value={dayjs(month + '-01')}
                        allowClear={false}
                        maxDate={dayjs(today + '-01').endOf('month')}
                        inputReadOnly
                        onChange={(d) => d && setMonth(d.format('YYYY-MM'))}
                    />
                    <Select
                        aria-label='Cơ sở hưởng'
                        placeholder='Tất cả cơ sở'
                        allowClear
                        value={plantId}
                        options={query.data?.options}
                        onChange={setPlant}
                        loading={query.isLoading}
                    />
                    <Tooltip title='Cập nhật số liệu'>
                        <Button
                            aria-label='Cập nhật số liệu'
                            loading={query.isFetching}
                            icon={<ReloadOutlined />}
                            onClick={() => query.refetch()}
                        />
                    </Tooltip>
                    <Button
                        type='primary'
                        icon={<DownloadOutlined />}
                        onClick={download}
                        loading={exporting}
                        disabled={!query.data || query.isError || query.isFetching}
                    >
                        Xuất Excel
                    </Button>
                </div>
            </header>
            {query.isLoading ? (
                <Skeleton active paragraph={{ rows: 9 }} />
            ) : query.isError || !query.data ? (
                <Alert
                    type='error'
                    showIcon
                    title='Không tải được báo cáo'
                    action={<Button onClick={() => query.refetch()}>Thử lại</Button>}
                />
            ) : !query.data.entries.length ? (
                <Empty description='Cả hai kỳ chưa có giao dịch vật tư' />
            ) : (
                <Board data={query.data} key={month + plantId} />
            )}
        </section>
    );
}
