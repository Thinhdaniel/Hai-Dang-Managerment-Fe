import React, { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import CustodyReferenceSelect from '../components/material-custody/CustodyReferenceSelect';
import ReusableStockActions from '../components/material-custody/ReusableStockActions';
import dayjs, { type Dayjs } from 'dayjs';
import {
    Alert,
    App,
    Button,
    Checkbox,
    DatePicker,
    Descriptions,
    Drawer,
    Empty,
    Form,
    Input,
    InputNumber,
    Modal,
    Popconfirm,
    Pagination,
    Progress,
    Segmented,
    Select,
    Space,
    Table,
    Tabs,
    Tag,
    Tooltip,
    Typography,
    type TableColumnsType,
} from 'antd';
import {
    CheckCircleOutlined,
    ClockCircleOutlined,
    DownloadOutlined,
    HistoryOutlined,
    InboxOutlined,
    PlusOutlined,
    ReloadOutlined,
    RetweetOutlined,
    RollbackOutlined,
    SearchOutlined,
    SwapOutlined,
    TeamOutlined,
    ToolOutlined,
    UploadOutlined,
    UserOutlined,
    WarningOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import PageHeader from '../components/shared/PageHeader';
import RecipientImportModal from '../components/material-custody/RecipientImportModal';
import { useAuth } from '../core/contexts/AuthContext';
import { isAdmin, isDirector } from '../core/lib/permissions';
import { plantService } from '../core/services';
import {
    materialCustodyService,
    type CustodyAssignmentStatus,
    type CustodyView,
    type CustodyCampaignStatus,
    type CustodyHolderType,
    type CustodyResolution,
    type MaterialCustodyAssignment,
    type MaterialRecipient,
    type MaterialUsageCampaign,
    type ReusableMaterialStock,
} from '../core/services/material-custody.service';

const { Text } = Typography;
const fmt = (value?: number) => Number(value || 0).toLocaleString('vi-VN', { maximumFractionDigits: 6 });
const money = (value?: number) => `${Math.round(Number(value || 0)).toLocaleString('vi-VN')} đ`;
const date = (value?: string) => (value ? new Date(value).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : 'Chưa đặt');

const endOfVietnamDay = (day: Dayjs) => new Date(day.format('YYYY-MM-DD') + 'T23:59:59.999+07:00').toISOString();

const ASSIGNMENT_STATUS: Record<CustodyAssignmentStatus, { label: string; color: string }> = {
    active: { label: 'Đang giữ', color: 'blue' },
    partial: { label: 'Đã xử lý một phần', color: 'gold' },
    recall_due: { label: 'Chờ thu hồi', color: 'orange' },
    resolved: { label: 'Đã xử lý đủ', color: 'green' },
};

const CAMPAIGN_STATUS: Record<CustodyCampaignStatus, { label: string; color: string }> = {
    active: { label: 'Đang sử dụng', color: 'blue' },
    recalling: { label: 'Đang thu hồi', color: 'orange' },
    closed: { label: 'Đã đóng', color: 'green' },
};

const RESOLUTION_OPTIONS: { label: string; value: CustodyResolution }[] = [
    { label: 'Còn tốt', value: 'usable' },
    { label: 'Cần sửa', value: 'repair' },
    { label: 'Hỏng', value: 'damaged' },
    { label: 'Mất', value: 'lost' },
];

const sourceLabel = (source: MaterialCustodyAssignment['sourceType']) => {
    if (source === 'opening_balance') return 'Số dư đầu kỳ';
    if (source === 'reusable_pool') return 'Cấp lại';
    if (source === 'custody_transfer') return 'Chuyển giữ';
    return 'Cấp mới';
};

type TargetFormValues = {
    referenceUnitPrice?: number;
    quantity: number;
    holderType: CustodyHolderType;
    recipientId?: string;
    holderName?: string;
    department?: string;
    lineName?: string;
    campaignId: string;
    dueAt?: Dayjs;
    note?: string;
};

type OpeningBalanceFormValues = TargetFormValues & {
    materialId: string;
    unitPrice?: number;
    issuedAt: Dayjs;
};

const MaterialCustodyPage: React.FC = () => {
    const { user, role } = useAuth();
    const { message } = App.useApp();
    const queryClient = useQueryClient();
    const canChoosePlant = isAdmin(role) || isDirector(role);
    const [searchParams, setSearchParams] = useSearchParams();
    const campaignFilter = searchParams.get('campaignId') || undefined;
    const [plantId, setPlantId] = useState(user?.plantId || undefined);
    const [assignmentSearch, setAssignmentSearch] = useState('');
    const [assignmentStatus, setAssignmentStatus] = useState<CustodyAssignmentStatus | undefined>();
    const [assignmentPage, setAssignmentPage] = useState(1);
    const [campaignPage, setCampaignPage] = useState(1);
    const [recipientPage, setRecipientPage] = useState(1);
    const [recipientSearch, setRecipientSearch] = useState('');
    const [campaignSearch, setCampaignSearch] = useState('');
    const [campaignStatus, setCampaignStatus] = useState<CustodyCampaignStatus | undefined>();
    const [resolveTarget, setResolveTarget] = useState<MaterialCustodyAssignment | null>(null);
    const [transferTarget, setTransferTarget] = useState<MaterialCustodyAssignment | null>(null);
    const [reissueTarget, setReissueTarget] = useState<ReusableMaterialStock | null>(null);
    const [historyTarget, setHistoryTarget] = useState<MaterialCustodyAssignment | null>(null);
    const [recallTarget, setRecallTarget] = useState<MaterialUsageCampaign | null>(null);
    const [recipientTarget, setRecipientTarget] = useState<MaterialRecipient | null | undefined>();
    const [campaignModalOpen, setCampaignModalOpen] = useState(false);
    const [recipientImportOpen, setRecipientImportOpen] = useState(false);
    const [openingBalanceOpen, setOpeningBalanceOpen] = useState(false);
    const [resolveForm] = Form.useForm<{ quantity: number; resolution: CustodyResolution; note?: string }>();
    const [transferForm] = Form.useForm<TargetFormValues>();
    const [reissueForm] = Form.useForm<TargetFormValues>();
    const [openingBalanceForm] = Form.useForm<OpeningBalanceFormValues>();
    const [recipientForm] = Form.useForm();
    const [campaignForm] = Form.useForm();
    const [recallForm] = Form.useForm<{ dueAt: Dayjs; note?: string }>();
    const transferHolderType = Form.useWatch('holderType', transferForm) || 'employee';
    const reissueHolderType = Form.useWatch('holderType', reissueForm) || 'employee';
    const openingBalanceHolderType = Form.useWatch('holderType', openingBalanceForm) || 'employee';

    const effectivePlantId = (canChoosePlant && searchParams.get('plantId')) || plantId || user?.plantId;
    const [activeTab, setActiveTab] = useState('assignments');
    const [view, setView] = useState<CustodyView>(campaignFilter ? 'outstanding' : 'all');
    const [searchInput, setSearchInput] = useState('');
    const [advanced, setAdvanced] = useState(false);
    const [checked, setChecked] = useState<string[]>([]);
    const [confirmRows, setConfirmRows] = useState<MaterialCustodyAssignment[]>([]);
    const resetLedger = (next: CustodyView) => {
        setAssignmentStatus(undefined);
        setSearchInput('');
        setAssignmentSearch('');
        setAssignmentPage(1);
        setChecked([]);
        setView(next);
    };
    const showCampaign = (row: MaterialUsageCampaign) => {
        resetLedger(row.openAssignments ? 'outstanding' : 'all');
        setActiveTab('assignments');
        setSearchParams({ plantId: row.plantId, campaignId: row.id });
    };
    useEffect(() => {
        setAssignmentPage(1);
        setCampaignPage(1);
        setRecipientPage(1);
    }, [effectivePlantId, campaignFilter]);
    const invalidate = async () => {
        await queryClient.invalidateQueries({ queryKey: ['material-custody'] });
    };

    const plantsQuery = useQuery({
        queryKey: ['plants'],
        queryFn: () => plantService.getAll(),
        enabled: canChoosePlant,
    });
    const summaryQuery = useQuery({
        queryKey: ['material-custody', 'summary', effectivePlantId],
        queryFn: () => materialCustodyService.getSummary(effectivePlantId),
        enabled: Boolean(effectivePlantId),
    });
    const assignmentsQuery = useQuery({
        queryKey: [
            'material-custody',
            'assignments',
            effectivePlantId,
            assignmentSearch,
            assignmentStatus,
            assignmentPage,
            view,
            campaignFilter,
        ],
        queryFn: () =>
            materialCustodyService.getAssignments({
                plantId: effectivePlantId,
                search: assignmentSearch || undefined,
                status: assignmentStatus,
                campaignId: campaignFilter,
                view,
                page: assignmentPage,
                limit: 15,
            }),
        enabled: Boolean(effectivePlantId),
    });
    const campaignsQuery = useQuery({
        queryKey: ['material-custody', 'campaigns', effectivePlantId, campaignStatus, campaignPage, campaignSearch],
        queryFn: () =>
            materialCustodyService.getCampaigns({
                plantId: effectivePlantId,
                status: campaignStatus,
                limit: 20,
                page: campaignPage,
                search: campaignSearch,
            }),
        enabled: Boolean(effectivePlantId),
    });
    const recipientsQuery = useQuery({
        queryKey: ['material-custody', 'recipients', effectivePlantId, recipientPage, recipientSearch],
        queryFn: () =>
            materialCustodyService.getRecipients({
                plantId: effectivePlantId,
                limit: 20,
                page: recipientPage,
                search: recipientSearch,
            }),
        enabled: Boolean(effectivePlantId),
    });
    const reusableQuery = useQuery({
        queryKey: ['material-custody', 'reusable-stock', effectivePlantId],
        queryFn: () => materialCustodyService.getReusableStock(effectivePlantId),
        enabled: Boolean(effectivePlantId),
    });
    const trackedMaterialsQuery = useQuery({
        queryKey: ['material-custody', 'tracked-materials'],
        queryFn: () => materialCustodyService.getTrackedMaterials(),
    });
    const productionItemsQuery = useQuery({
        queryKey: ['material-custody', 'production-items', effectivePlantId],
        queryFn: () => materialCustodyService.getProductionItems(effectivePlantId),
        enabled: Boolean(effectivePlantId),
    });
    const historyQuery = useQuery({
        queryKey: ['material-custody', 'movements', historyTarget?.id],
        queryFn: () => materialCustodyService.getAssignmentMovements(historyTarget!.id),
        enabled: Boolean(historyTarget),
    });

    const summary = summaryQuery.data;
    const assignments = assignmentsQuery.data?.data || [];
    const campaigns = campaignsQuery.data?.data || [];
    const recipients = recipientsQuery.data?.data || [];
    const reusableStock = reusableQuery.data || [];
    const ledger = assignmentsQuery.data?.summary;
    const selectedRows = assignments.filter(row => checked.includes(row.id) && row.outstandingQuantity > 0);
    const toggleRow = (id: string) => setChecked(prev => prev.includes(id)
        ? prev.filter(key => key !== id) : [...prev, id]);
    useEffect(() => {
        setChecked([]);
        setConfirmRows([]);
    }, [effectivePlantId, campaignFilter, view, assignmentSearch, assignmentStatus, assignmentPage, activeTab]);
    useEffect(() => {
        if (campaignFilter) setActiveTab('assignments');
    }, [campaignFilter]);
    useEffect(() => {
        if (assignmentsQuery.data && assignmentPage > assignmentsQuery.data.totalPages)
            setAssignmentPage(Math.max(1, assignmentsQuery.data.totalPages));
    }, [assignmentsQuery.data, assignmentPage]);

    const batchMutation = useMutation({
        mutationFn: () => materialCustodyService.returnUsableBatch({
            campaignId: confirmRows[0].campaignId,
            items: confirmRows.map(row => ({ id: row.id, quantity: row.outstandingQuantity })),
        }),
        onSuccess: async ({ count }) => {
            message.success(`Đã thu đủ ${count} dòng vào kho tái sử dụng`);
            setConfirmRows([]);
            setChecked([]);
            await invalidate();
        },
        onError: async (err) => {
            message.error(err.message || 'Không ghi nhận được đợt trả. Hãy kiểm tra sổ.');
            setConfirmRows([]);
            setChecked([]);
            await invalidate();
        },
    });

    const resolveMutation = useMutation({
        mutationFn: (values: { quantity: number; resolution: CustodyResolution; note?: string }) =>
            materialCustodyService.resolveAssignment(resolveTarget!.id, values),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã ghi nhận thu hồi và cập nhật sổ trách nhiệm');
            setResolveTarget(null);
            resolveForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể ghi nhận thu hồi'),
    });
    const transferMutation = useMutation({
        mutationFn: (values: TargetFormValues) =>
            materialCustodyService.transferAssignment(transferTarget!.id, {
                ...values,
                dueAt: values.dueAt ? endOfVietnamDay(values.dueAt) : undefined,
            }),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã chuyển người giữ hoặc mã hàng, không phát sinh thêm chi phí');
            setTransferTarget(null);
            transferForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể chuyển vật tư'),
    });
    const reissueMutation = useMutation({
        mutationFn: (values: TargetFormValues) =>
            materialCustodyService.reissue({
                ...values,
                plantId: effectivePlantId,
                materialId: reissueTarget!.materialId,
                dueAt: values.dueAt ? endOfVietnamDay(values.dueAt) : undefined,
            }),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã cấp lại từ kho tái sử dụng, chi phí không bị ghi nhận lần hai');
            setReissueTarget(null);
            reissueForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể cấp lại vật tư'),
    });
    const openingBalanceMutation = useMutation({
        mutationFn: (values: OpeningBalanceFormValues) =>
            materialCustodyService.createOpeningBalance({
                ...values,
                plantId: effectivePlantId,
                issuedAt: values.issuedAt.startOf('day').toISOString(),
                dueAt: values.dueAt ? endOfVietnamDay(values.dueAt) : undefined,
            }),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã ghi nhận số dư đang giữ đầu kỳ, không trừ kho và không phát sinh chi phí');
            setOpeningBalanceOpen(false);
            openingBalanceForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể ghi nhận số dư đầu kỳ'),
    });
    const recipientMutation = useMutation({
        mutationFn: (values: any) =>
            recipientTarget
                ? materialCustodyService.updateRecipient(recipientTarget.id, values)
                : materialCustodyService.createRecipient({ ...values, plantId: effectivePlantId }),
        onSuccess: async () => {
            await invalidate();
            message.success(recipientTarget ? 'Đã cập nhật người nhận' : 'Đã thêm người nhận');
            setRecipientTarget(undefined);
            recipientForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể lưu người nhận'),
    });
    const campaignMutation = useMutation({
        mutationFn: (values: any) => {
            const selected = (productionItemsQuery.data || []).find((item) => item.id === values.productionItemId);
            return materialCustodyService.createCampaign({
                ...values,
                plantId: effectivePlantId,
                itemCode: selected?.code || values.itemCode,
                itemName: selected?.name || values.itemName,
                startedAt: values.startedAt?.toISOString(),
            });
        },
        onSuccess: async () => {
            await invalidate();
            message.success('Đã mở đợt sử dụng vật tư cho mã hàng');
            setCampaignModalOpen(false);
            campaignForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể mở đợt mã hàng'),
    });
    const recallMutation = useMutation({
        mutationFn: (values: { dueAt: Dayjs; note?: string }) =>
            materialCustodyService.openRecall(recallTarget!.id, {
                dueAt: endOfVietnamDay(values.dueAt),
                note: values.note,
            }),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã mở thu hồi các dòng còn giữ');
            setRecallTarget(null);
            recallForm.resetFields();
        },
        onError: (error: any) => message.error(error?.message || 'Không thể mở thu hồi'),
    });
    const closeCampaignMutation = useMutation({
        mutationFn: (id: string) => materialCustodyService.closeCampaign(id),
        onSuccess: async () => {
            await invalidate();
            message.success('Đã đóng đợt thu hồi');
        },
        onError: (error: any) => message.error(error?.message || 'Chưa thể đóng đợt thu hồi'),
    });
    const exportMutation = useMutation({
        mutationFn: () =>
            materialCustodyService.exportReport({
                plantId: effectivePlantId,
                campaignId: campaignFilter,
                search: assignmentSearch || undefined,
                status: assignmentStatus,
                view,
            }),
        onSuccess: (blob) => {
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = `bao-cao-ccdc-thu-hoi-${dayjs().format('YYYYMMDD')}.xlsx`;
            document.body.appendChild(link);
            link.click();
            link.remove();
            URL.revokeObjectURL(url);
            message.success('Đã xuất báo cáo CCDC và thu hồi vật tư');
        },
        onError: (error: any) => message.error(error?.message || 'Không thể xuất báo cáo'),
    });

    const openResolve = (row: MaterialCustodyAssignment) => {
        resolveForm.resetFields();
        setResolveTarget(row);
        resolveForm.setFieldsValue({ quantity: row.outstandingQuantity, resolution: 'usable' });
    };
    const openTransfer = (row: MaterialCustodyAssignment) => {
        setTransferTarget(row);
        transferForm.setFieldsValue({ quantity: row.outstandingQuantity, holderType: 'employee' });
    };
    const openReissue = (row: ReusableMaterialStock) => {
        setReissueTarget(row);
        reissueForm.setFieldsValue({ quantity: Math.min(1, row.availableQuantity), holderType: 'employee' });
    };
    const openRecipient = (row?: MaterialRecipient) => {
        setRecipientTarget(row || null);
        recipientForm.setFieldsValue(row || { isActive: true });
    };

    const campaignActions = (row: MaterialUsageCampaign) => (
        <div className='flex flex-wrap gap-2'>
            <Button className='max-md:!h-11' onClick={() => showCampaign(row)}>
                {row.openAssignments ? 'Xem còn giữ' : 'Xem sổ'}
            </Button>
            {row.status === 'active' ? (
                <Button className='max-md:!h-11' icon={<RetweetOutlined />} onClick={() => {
                    recallForm.resetFields();
                    setRecallTarget(row);
                    recallForm.setFieldsValue({ dueAt: dayjs().add(3, 'day') });
                }}>Mở thu hồi</Button>
            ) : row.status === 'recalling' && row.openAssignments === 0 ? (
                <Popconfirm title='Đóng đợt thu hồi?' okText='Đóng đợt' cancelText='Quay lại'
                    onConfirm={() => closeCampaignMutation.mutate(row.id)}>
                    <Button className='max-md:!h-11' type='primary' icon={<CheckCircleOutlined />}>Đóng đợt</Button>
                </Popconfirm>
            ) : null}
        </div>
    );
    const campaignValue = (row: MaterialUsageCampaign) => (
        <div className='text-sm'>
            <strong>{row.openAssignments > 0 && row.openAssignments === row.missingPriceAssignments
                ? 'Chưa có giá' : money(row.outstandingValue)}</strong>
            {row.overdueAssignments > 0 && <div className='text-xs font-medium text-red-700'>{row.overdueAssignments} dòng quá hạn</div>}
            {row.missingPriceAssignments > 0 && <div className='text-xs text-amber-800'>{row.missingPriceAssignments} dòng thiếu giá</div>}
        </div>
    );
    const assignmentColumns: TableColumnsType<MaterialCustodyAssignment> = [
        {
            title: 'Vật tư',
            key: 'material',
            width: 230,
            render: (_, row) => (
                <div>
                    <div className='font-semibold text-slate-800'>{row.materialName}</div>
                    <div className='mt-1 flex flex-wrap gap-1'>
                        {row.materialCode ? <Text code>{row.materialCode}</Text> : null}
                        <Tag className='!m-0'>{sourceLabel(row.sourceType)}</Tag>
                    </div>
                </div>
            ),
        },
        {
            title: 'Người / tổ đang giữ',
            key: 'holder',
            width: 220,
            render: (_, row) => (
                <div>
                    <div className='font-medium text-slate-800'>{row.holderName}</div>
                    <div className='text-xs text-slate-500'>
                        {[row.holderCode, row.department, row.lineName].filter(Boolean).join(' · ') || '-'}
                    </div>
                </div>
            ),
        },
        {
            title: 'Mã hàng',
            key: 'campaign',
            width: 150,
            render: (_, row) => (
                <div>
                    <Text code>{row.itemCode}</Text>
                    <div className='text-xs text-slate-500'>{row.orderCode || '-'}</div>
                </div>
            ),
        },
        {
            title: 'Đã cấp / Còn giữ',
            key: 'quantity',
            width: 160,
            render: (_, row) => {
                const returned = row.quantityIssued - row.outstandingQuantity;
                const percent = row.quantityIssued > 0 ? Math.round((returned / row.quantityIssued) * 100) : 0;
                return (
                    <div>
                        <b>{fmt(row.quantityIssued)}</b> /{' '}
                        <b className='text-orange-600'>
                            {fmt(row.outstandingQuantity)} {row.unit}
                        </b>
                        <Progress percent={percent} size='small' showInfo={false} />
                        {row.outstandingQuantity > 0 && <div className='text-xs text-slate-600'>
                            {row.unitPrice ? money(row.outstandingValue) : <span className='text-amber-800'>Thiếu giá</span>}
                        </div>}
                    </div>
                );
            },
        },
        {
            title: 'Hạn / Trạng thái',
            key: 'status',
            width: 155,
            render: (_, row) => (
                <div>
                    <Tag color={row.overdue ? 'red' : ASSIGNMENT_STATUS[row.status].color}>
                        {row.overdue ? 'Quá hạn' : ASSIGNMENT_STATUS[row.status].label}
                    </Tag>
                    <div className='text-xs text-slate-500'>{date(row.dueAt)}</div>
                </div>
            ),
        },
        {
            title: '',
            key: 'actions',
            fixed: 'right',
            width: 120,
            render: (_, row) => (
                <Space size={2}>
                    {row.outstandingQuantity > 0 ? (
                        <Tooltip title='Thu hồi / xử lý'>
                            <Button type='text' icon={<RollbackOutlined />} onClick={() => openResolve(row)} />
                        </Tooltip>
                    ) : null}
                    {row.outstandingQuantity > 0 ? (
                        <Tooltip title='Chuyển người giữ / mã hàng'>
                            <Button type='text' icon={<SwapOutlined />} onClick={() => openTransfer(row)} />
                        </Tooltip>
                    ) : null}
                    <Tooltip title='Lịch sử'>
                        <Button type='text' icon={<HistoryOutlined />} onClick={() => setHistoryTarget(row)} />
                    </Tooltip>
                </Space>
            ),
        },
    ];

    const campaignColumns: TableColumnsType<MaterialUsageCampaign> = [
        {
            title: 'Đợt',
            key: 'campaign',
            render: (_, row) => (
                <div>
                    <Text code>{row.campaignCode}</Text>
                    <div className='mt-1 font-semibold text-slate-800'>
                        {row.itemCode} {row.itemName ? `· ${row.itemName}` : ''}
                    </div>
                    <div className='text-xs text-slate-500'>{row.orderCode || 'Không có mã đơn'}</div>
                </div>
            ),
        },
        {
            title: 'Phạm vi',
            key: 'scope',
            width: 175,
            render: (_, row) => (
                <div>
                    <b>{row.holderCount}</b> người/tổ
                    <div className='text-xs text-slate-500'>{row.assignmentCount} dòng theo dõi</div>
                    <div className='text-xs text-slate-500'>Cấp / đầu kỳ: {fmt(row.issuedQuantity)}</div>
                    <div className='text-xs text-slate-500'>Nhận chuyển: {fmt(row.transferredInQuantity)}</div>
                </div>
            ),
        },
        {
            title: 'Ngoài kho',
            width: 155,
            render: (_, row) => (
                <div>
                    <div className='text-xs text-slate-500'>{row.openAssignments} dòng còn giữ</div>
                    {campaignValue(row)}
                </div>
            ),
        },
        {
            title: 'Trạng thái',
            dataIndex: 'status',
            width: 130,
            render: (value: CustodyCampaignStatus) => (
                <Tag color={CAMPAIGN_STATUS[value].color}>{CAMPAIGN_STATUS[value].label}</Tag>
            ),
        },
        { title: 'Hạn thu', dataIndex: 'dueAt', width: 115, render: date },
        {
            title: '',
            key: 'actions',
            width: 260,
            render: (_, row) => campaignActions(row),
        },
    ];

    const recipientColumns: TableColumnsType<MaterialRecipient> = [
        { title: 'Mã CN', dataIndex: 'employeeCode', width: 120, render: (value) => <Text code>{value}</Text> },
        { title: 'Họ tên', dataIndex: 'fullName', render: (value) => <b>{value}</b> },
        {
            title: 'Bộ phận',
            key: 'location',
            render: (_, row) => [row.department, row.lineName].filter(Boolean).join(' · ') || '-',
        },
        {
            title: 'Trạng thái',
            dataIndex: 'isActive',
            width: 120,
            render: (value) => <Tag color={value ? 'green' : 'default'}>{value ? 'Đang làm việc' : 'Đã nghỉ'}</Tag>,
        },
        {
            title: '',
            width: 80,
            render: (_, row) => (
                <Button type='link' onClick={() => openRecipient(row)}>
                    Sửa
                </Button>
            ),
        },
    ];

    const targetFields = (holderType: CustodyHolderType) => (
        <>
            <Form.Item name='holderType' label='Đối tượng giữ' rules={[{ required: true }]}>
                <Segmented
                    block
                    options={[
                        { label: 'Công nhân', value: 'employee' },
                        { label: 'Tổ / chuyền', value: 'team' },
                    ]}
                />
            </Form.Item>
            {holderType === 'employee' ? (
                <Form.Item
                    name='recipientId'
                    label='Công nhân nhận'
                    rules={[{ required: true, message: 'Chọn công nhân nhận' }]}
                >
                    <CustodyReferenceSelect key={effectivePlantId} kind='recipient' plantId={effectivePlantId} />
                </Form.Item>
            ) : (
                <Form.Item
                    name='holderName'
                    label='Tên tổ / chuyền'
                    rules={[{ required: true, message: 'Nhập tổ/chuyền nhận' }]}
                >
                    <Input placeholder='Ví dụ: Chuyền CM1' />
                </Form.Item>
            )}
            <Form.Item name='campaignId' label='Đợt mã hàng' rules={[{ required: true, message: 'Chọn đợt mã hàng' }]}>
                <CustodyReferenceSelect key={effectivePlantId} kind='campaign' plantId={effectivePlantId} />
            </Form.Item>
            <Form.Item name='dueAt' label='Hạn dự kiến trả'>
                <DatePicker className='w-full' format='DD/MM/YYYY' />
            </Form.Item>
            <Form.Item name='note' label='Ghi chú'>
                <Input.TextArea rows={2} />
            </Form.Item>
        </>
    );

    const assignmentTab = (
        <div className='space-y-4'>
            {campaignFilter && (
                <Tag
                    closable
                    onClose={() =>
                        setSearchParams((params) => {
                            params.delete('campaignId');
                            return params;
                        })
                    }
                >
                        Đợt: {assignmentsQuery.data?.campaignLabel || 'Đang lọc theo mã hàng'}
                </Tag>
            )}
            <div className='flex flex-col justify-between gap-3 lg:flex-row'>
                <div className='flex flex-wrap gap-2 lg:flex-1'>
                    <Input.Search
                        allowClear
                        prefix={<SearchOutlined />}
                        value={searchInput}
                        onChange={(e) => setSearchInput(e.target.value)}
                        placeholder='Vật tư, tổ trưởng, chuyền, mã hàng...'
                        onSearch={(value) => {
                            setAssignmentSearch(value.trim());
                            setAssignmentPage(1);
                        }}
                        className='min-w-0 flex-1 sm:max-w-md'
                    />
                    <Button className='sm:!hidden' aria-expanded={advanced}
                        onClick={() => setAdvanced(!advanced)}>{advanced ? 'Gọn' : assignmentStatus ? 'Đang lọc' : 'Thêm'}</Button>
                    <Select
                        allowClear
                        placeholder='Mọi trạng thái'
                        value={assignmentStatus}
                        onChange={(value) => {
                            setAssignmentStatus(value);
                            if (value === 'resolved') setView('all');
                            setAssignmentPage(1);
                        }}
                        className={`w-full sm:w-52 ${advanced ? '' : 'max-sm:!hidden'}`}
                        options={Object.entries(ASSIGNMENT_STATUS).map(([value, item]) => ({
                            value,
                            label: item.label,
                        }))}
                    />
                </div>
                <Button
                    className={advanced ? '' : 'max-sm:!hidden'}
                    icon={<PlusOutlined />}
                    onClick={() => {
                        setOpeningBalanceOpen(true);
                        openingBalanceForm.setFieldsValue({
                            quantity: 1,
                            holderType: 'employee',
                            issuedAt: dayjs(),
                        } as OpeningBalanceFormValues);
                    }}
                >
                    Số dư đang giữ đầu kỳ
                </Button>
            </div>
            <div className='flex flex-wrap gap-2'>
                {([
                    ['all', 'Tất cả'], ['outstanding', 'Còn giữ'], ['overdue', 'Quá hạn'],
                    ['upcoming', 'Trong 48 giờ'], ['unpriced', 'Thiếu giá'],
                ] as const).map(([key, label]) => (
                    <Button key={key} type={view === key ? 'primary' : 'default'} aria-pressed={view === key}
                        className='max-md:!h-11 max-md:!px-3' onClick={() => {
                            setView(key);
                            setAssignmentPage(1);
                            if (key !== 'all' && assignmentStatus === 'resolved') setAssignmentStatus(undefined);
                        }}>
                        {label}
                    </Button>
                ))}
            </div>
            {ledger && <div className='flex flex-wrap items-center justify-between gap-2 rounded-md bg-slate-50 px-3 py-3'>
                <div className='text-sm text-slate-600'>
                    <strong className='text-slate-900'>{ledger.openAssignments} dòng còn giữ</strong>
                    {' · '}{ledger.activeHolderCount} người/tổ
                    <div className='mt-1'>
                        Giá trị đã biết: <b>{ledger.openAssignments && ledger.openAssignments === ledger.missingPriceAssignments
                            ? 'Chưa có giá' : money(ledger.outstandingValue)}</b>
                        {ledger.missingPriceAssignments > 0 && <span className='text-amber-800'> · {ledger.missingPriceAssignments} thiếu giá</span>}
                    </div>
                </div>
                {campaignFilter && ledger.openAssignments > 0 &&
                    <Button type='primary' className='max-md:!h-11' icon={<RollbackOutlined />}
                        disabled={!selectedRows.length || assignmentsQuery.isFetching} onClick={() => setConfirmRows(selectedRows)}>
                        Thu đủ hàng tốt ({selectedRows.length})
                    </Button>}
            </div>}
            <div className='hidden md:block'>
                <Table
                    rowKey='id'
                    columns={assignmentColumns}
                    rowSelection={campaignFilter ? {
                        selectedRowKeys: selectedRows.map(row => row.id),
                        onChange: (keys) => setChecked(keys.map(String)),
                        getCheckboxProps: row => ({ disabled: !row.outstandingQuantity, 'aria-label': 'Chọn ' + row.materialName }),
                    } : undefined}
                    dataSource={assignments}
                    loading={assignmentsQuery.isLoading}
                    scroll={{ x: 1050 }}
                    pagination={false}
                />
            </div>
            <div className='space-y-3 md:hidden'>
                {assignments.map((row) => (
                    <div key={row.id} className='rounded-md border border-slate-200 bg-white p-4 shadow-sm'>
                        <div className='flex items-start justify-between gap-2'>
                            {campaignFilter && row.outstandingQuantity > 0 && (
                                <Checkbox aria-label={'Chọn ' + row.materialName} className='!flex min-h-11 min-w-11 !items-center !justify-center'
                                    checked={checked.includes(row.id)} onChange={() => toggleRow(row.id)} />
                            )}
                            <div className='min-w-0 flex-1 break-words'>
                                <div className='font-semibold text-slate-900'>{row.materialName}</div>
                                <div className='text-xs text-slate-500'>
                                    {[row.holderName, row.lineName, row.itemCode].filter(Boolean).join(' · ')}
                                </div>
                            </div>
                            <Tag color={row.overdue ? 'red' : ASSIGNMENT_STATUS[row.status].color}>
                                {row.overdue ? 'Quá hạn' : ASSIGNMENT_STATUS[row.status].label}
                            </Tag>
                        </div>
                        <div className='mt-3 grid grid-cols-2 gap-3 text-sm'>
                            <div>
                                <div className='text-xs text-slate-500'>Đã cấp</div>
                                <b>
                                    {fmt(row.quantityIssued)} {row.unit}
                                </b>
                            </div>
                            <div>
                                <div className='text-xs text-slate-500'>Còn giữ</div>
                                <b className='text-orange-600'>
                                    {fmt(row.outstandingQuantity)} {row.unit}
                                </b>
                            </div>
                            <div>
                                <div className='text-xs text-slate-500'>Hạn thu</div>
                                <b>{date(row.dueAt)}</b>
                            </div>
                            <div>
                                <div className='text-xs text-slate-500'>Giá trị còn giữ</div>
                                <b>{row.outstandingQuantity && !row.unitPrice ? 'Thiếu giá' : money(row.outstandingValue)}</b>
                            </div>
                        </div>
                        <div className='mt-3 flex gap-2 [&_.ant-btn]:!h-11 [&_.ant-btn]:!min-w-11'>
                            {row.outstandingQuantity > 0 ? (
                                <Button block icon={<RollbackOutlined />} onClick={() => openResolve(row)}>
                                    Thu hồi
                                </Button>
                            ) : null}
                            {row.outstandingQuantity > 0 ? (
                                <Button aria-label='Chuyển người giữ' icon={<SwapOutlined />} onClick={() => openTransfer(row)} />
                            ) : null}
                            <Button aria-label='Lịch sử' icon={<HistoryOutlined />} onClick={() => setHistoryTarget(row)} />
                        </div>
                    </div>
                ))}
                {assignmentsQuery.isFetching && <div role='status'>Đang tải...</div>}
                {!assignments.length && !assignmentsQuery.isLoading ? (
                    <Empty description='Chưa có vật tư đang theo dõi' />
                ) : null}
            </div>
            <Pagination
                simple
                responsive
                current={assignmentPage}
                pageSize={15}
                total={assignmentsQuery.data?.total || 0}
                showSizeChanger={false}
                onChange={setAssignmentPage}
            />
        </div>
    );

    const campaignTab = (
        <div className='space-y-4'>
            <div className='flex flex-col justify-between gap-3 sm:flex-row'>
                <Select
                    allowClear
                    placeholder='Mọi trạng thái'
                    value={campaignStatus}
                    onChange={(value) => {
                        setCampaignStatus(value);
                        setCampaignPage(1);
                    }}
                    className='w-full sm:w-52'
                    options={Object.entries(CAMPAIGN_STATUS).map(([value, item]) => ({ value, label: item.label }))}
                />
                <Button
                    type='primary'
                    icon={<PlusOutlined />}
                    onClick={() => {
                        setCampaignModalOpen(true);
                        campaignForm.setFieldsValue({ startedAt: dayjs() });
                    }}
                >
                    Mở đợt mã hàng
                </Button>
            </div>
            <Input.Search
                allowClear
                placeholder='Tìm mã hàng, đợt sử dụng'
                onSearch={(value) => {
                    setCampaignSearch(value);
                    setCampaignPage(1);
                }}
            />
            <div className='hidden md:block'>
                <Table rowKey='id' columns={campaignColumns} dataSource={campaigns}
                    loading={campaignsQuery.isLoading} scroll={{ x: 1060 }} pagination={false} />
            </div>
            <div className='divide-y divide-slate-200 md:hidden'>
                {campaigns.map(row => (
                    <div key={row.id} className='space-y-3 py-4'>
                        <div className='flex flex-wrap justify-between gap-2'>
                            <b className='break-all'>{row.itemCode} · {row.campaignCode}</b>
                            <Tag color={CAMPAIGN_STATUS[row.status].color}>{CAMPAIGN_STATUS[row.status].label}</Tag>
                        </div>
                        <div className='text-sm text-slate-600'>
                            {row.holderCount} người/tổ · {row.openAssignments} dòng còn giữ
                            <div>Hạn thu: {date(row.dueAt)}</div>
                        </div>
                        {campaignValue(row)}
                        {campaignActions(row)}
                    </div>
                ))}
                {!campaigns.length && !campaignsQuery.isLoading && <Empty description='Không có đợt mã hàng' />}
            </div>
            <Pagination simple responsive current={campaignPage} pageSize={20} total={campaignsQuery.data?.total || 0}
                showSizeChanger={false} onChange={setCampaignPage} />
        </div>
    );

    const reusableTab = (
        <div>
            <Alert
                showIcon
                type='info'
                className='mb-4'
                message='Kho này tách khỏi tồn mua mới. Cấp lại từ đây không ghi thêm chi phí cấp phát.'
            />
            <div className='grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3'>
                {reusableStock.map((row) => (
                    <div key={row.id} className='rounded-md border border-slate-200 bg-white p-4'>
                        <div className='flex items-start justify-between gap-2'>
                            <div>
                                <div className='font-semibold text-slate-900'>{row.materialName}</div>
                                <Text code>{row.materialCode || row.materialId}</Text>
                            </div>
                            <Button
                                type='primary'
                                disabled={row.availableQuantity <= 0}
                                onClick={() => openReissue(row)}
                            >
                                Cấp lại
                            </Button>
                        </div>
                        <div className='mt-4 grid grid-cols-3 divide-x divide-slate-200 text-center'>
                            <div>
                                <b className='text-lg text-emerald-700'>{fmt(row.availableQuantity)}</b>
                                <div className='text-xs text-slate-500'>Dùng được</div>
                            </div>
                            <div>
                                <b className='text-lg text-amber-600'>{fmt(row.repairQuantity)}</b>
                                <div className='text-xs text-slate-500'>Chờ sửa</div>
                            </div>
                            <div>
                                <b className='text-lg text-red-600'>{fmt(row.damagedQuantity)}</b>
                                <div className='text-xs text-slate-500'>Hỏng</div>
                            </div>
                        </div>
                        <ReusableStockActions row={row} onSuccess={invalidate} />
                    </div>
                ))}
            </div>
            {!reusableStock.length && !reusableQuery.isLoading ? <Empty description='Chưa có vật tư thu hồi' /> : null}
        </div>
    );

    const recipientTab = (
        <div className='space-y-4'>
            <Input.Search
                allowClear
                placeholder='Tìm mã CN, họ tên, tổ/chuyền'
                onSearch={(value) => {
                    setRecipientSearch(value);
                    setRecipientPage(1);
                }}
            />
            <div className='flex flex-wrap justify-end gap-2'>
                <Button icon={<UploadOutlined />} onClick={() => setRecipientImportOpen(true)}>
                    Import Excel
                </Button>
                <Button type='primary' icon={<PlusOutlined />} onClick={() => openRecipient()}>
                    Thêm người nhận
                </Button>
            </div>
            <Table
                rowKey='id'
                columns={recipientColumns}
                dataSource={recipients}
                loading={recipientsQuery.isLoading}
                scroll={{ x: 680 }}
                pagination={{
                    current: recipientPage,
                    pageSize: 20,
                    total: recipientsQuery.data?.total || 0,
                    showSizeChanger: false,
                    onChange: setRecipientPage,
                    simple: true,
                }}
            />
        </div>
    );

    function focusLedger(next: CustodyView) {
        resetLedger(next);
        setActiveTab('assignments');
        setSearchParams(params => {
            params.delete('campaignId');
            return params;
        });
    }
    const statItems = [
        {
            label: 'Dòng còn giữ',
            select: () => focusLedger('outstanding'),
            value: summary?.openAssignments,
            detail: `${summary?.activeHolderCount || 0} người / tổ`,
            icon: <ToolOutlined />,
            tone: 'text-blue-700 bg-blue-50',
        },
        {
            label: 'Quá hạn',
            value: summary?.overdueAssignments,
            detail: summary?.overdueAssignments && !summary.overdueValue ? 'Chưa có giá' : money(summary?.overdueValue),
            select: () => focusLedger('overdue'),
            icon: <WarningOutlined />,
            tone: 'text-red-700 bg-red-50',
        },
        {
            label: 'Ngoài kho',
            value: summary?.openAssignments && summary.openAssignments === summary.missingPriceAssignments
                ? 'Thiếu giá' : money(summary?.outstandingValue),
            detail: summary?.missingPriceAssignments ? `${summary.missingPriceAssignments} dòng thiếu giá` : 'Giá trị chưa VAT',
            select: () => focusLedger(summary?.missingPriceAssignments ? 'unpriced' : 'outstanding'),
            icon: <ClockCircleOutlined />,
            tone: 'text-orange-700 bg-orange-50',
        },
        {
            label: 'Kho tái sử dụng',
            select: () => setActiveTab('reusable'),
            value: fmt(summary?.reusableAvailableQuantity),
            detail: `${summary?.reusableMaterialCount || 0} loại vật tư`,
            icon: <InboxOutlined />,
            tone: 'text-emerald-700 bg-emerald-50',
        },
        {
            label: 'Đợt thu hồi',
            select: () => {
                setCampaignPage(1);
                setCampaignStatus('recalling');
                setCampaignSearch('');
                setActiveTab('campaigns');
            },
            value: summary?.recallingCampaigns,
            detail: `${summary?.activeCampaigns || 0} đợt đang dùng`,
            icon: <RetweetOutlined />,
            tone: 'text-violet-700 bg-violet-50',
        },
        {
            label: 'Hạn trong 48h',
            value: summary?.upcomingAssignments,
            detail: 'Dòng sắp đến hạn',
            icon: <ClockCircleOutlined />,
            tone: 'text-amber-800 bg-amber-50',
            select: () => focusLedger('upcoming'),
        },
    ];

    return (
        <div className='space-y-4 pb-8'>
            {[summaryQuery, assignmentsQuery, campaignsQuery, recipientsQuery, reusableQuery].some(
                (query) => query.isError
            ) && (
                <Alert
                    type='error'
                    showIcon
                    message='Không tải được một phần dữ liệu. Vui lòng tải lại trước khi đối soát.'
                    action={<Button onClick={() => void invalidate()}>Tải lại</Button>}
                />
            )}
            <PageHeader
                title='CCDC & thu hồi'
                subtitle='Tổng quan toàn cơ sở · Giá trị tham chiếu của vật tư còn giữ, chưa VAT'
                actions={
                    <Space wrap>
                        {canChoosePlant ? (
                            <Select
                                value={effectivePlantId}
                                onChange={(value) => {
                                    setPlantId(value);
                                    setSearchParams({});
                                resetLedger('all');
                                }}
                                className='min-w-48'
                                options={(plantsQuery.data || []).map((plant) => ({
                                    value: plant.id,
                                    label: plant.name,
                                }))}
                            />
                        ) : null}
                        <Button
                            icon={<DownloadOutlined />}
                            loading={exportMutation.isPending}
                            onClick={() => exportMutation.mutate()}
                        >
                            Xuất Excel theo sổ
                        </Button>
                        <Button icon={<ReloadOutlined />} onClick={() => void invalidate()}>
                            Làm mới
                        </Button>
                    </Space>
                }
            />
            <div className='grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-6'>
                {statItems.map(item => (
                    <button key={item.label} onClick={item.select} type='button'
                        className='min-w-0 cursor-pointer rounded-md border border-slate-200 bg-white p-3 text-left hover:border-blue-500'>
                        <span className='flex items-center justify-between gap-1'>
                            <span className='text-xs font-semibold text-slate-600'>{item.label}</span>
                            <span className={`flex size-7 shrink-0 items-center justify-center rounded-md ${item.tone}`}>
                                {item.icon}
                            </span>
                        </span>
                        <span className='mt-1 block break-words text-lg font-bold text-slate-900'>{summary ? item.value : '...'}</span>
                        <span className='mt-1 block text-xs text-slate-500'>{summary ? item.detail : '...'}</span>
                    </button>
                ))}
            </div>
            <div className='rounded-md border border-slate-200 bg-white p-3 sm:p-5'>
                <Tabs activeKey={activeTab} onChange={setActiveTab}
                    items={[
                        {
                            key: 'assignments',
                            label: (
                                <span>
                                    <ToolOutlined /> Sổ đang giữ
                                </span>
                            ),
                            children: assignmentTab,
                        },
                        {
                            key: 'campaigns',
                            label: (
                                <span>
                                    <RetweetOutlined /> Đợt mã hàng
                                </span>
                            ),
                            children: campaignTab,
                        },
                        {
                            key: 'reusable',
                            label: (
                                <span>
                                    <InboxOutlined /> Kho tái sử dụng
                                </span>
                            ),
                            children: reusableTab,
                        },
                        {
                            key: 'recipients',
                            label: (
                                <span>
                                    <TeamOutlined /> Người nhận
                                </span>
                            ),
                            children: recipientTab,
                        },
                    ]}
                />
            </div>

            <Modal title='Thu đủ vật tư còn tốt' open={confirmRows.length > 0} okText='Nhập kho tái sử dụng'
                footer={(_, { OkBtn, CancelBtn }) => <div className='flex flex-col-reverse justify-end gap-2 sm:flex-row [&_.ant-btn]:!m-0 [&_.ant-btn]:!h-11'>
                    <CancelBtn /><OkBtn />
                </div>}
                cancelText='Quay lại' confirmLoading={batchMutation.isPending}
                onCancel={() => !batchMutation.isPending && setConfirmRows([])}
                onOk={() => batchMutation.mutate()}>
                <div className='mb-2 text-sm font-semibold'>Đợt {assignmentsQuery.data?.campaignLabel} · {confirmRows.length} dòng</div>
                <div className='max-h-[48dvh] divide-y divide-slate-200 overflow-y-auto'>
                    {confirmRows.map(row => (
                        <div key={row.id} className='flex justify-between gap-2 py-3'>
                            <div className='min-w-0 break-words'>
                                <b>{row.materialName} {row.materialCode}</b>
                                <div className='text-xs text-slate-600'>{[row.holderName, row.lineName].filter(Boolean).join(' · ')}</div>
                            </div>
                            <strong className='shrink-0'>{fmt(row.outstandingQuantity)} {row.unit}</strong>
                        </div>
                    ))}
                </div>
                <Alert type='info' title='Xác nhận đã nhận đủ, tất cả đều dùng được. Không cộng vào kho mua mới.' />
            </Modal>
            <Modal
                title={`Thu hồi · ${resolveTarget?.materialName || ''}`}
                open={Boolean(resolveTarget)}
                onCancel={() => setResolveTarget(null)}
                onOk={() => resolveForm.submit()}
                confirmLoading={resolveMutation.isPending}
                okText='Ghi nhận'
            >
                {resolveTarget ? (
                    <Alert
                        className='mb-4'
                        showIcon
                        type='info'
                        message={`${resolveTarget.holderName} đang giữ ${fmt(resolveTarget.outstandingQuantity)} ${resolveTarget.unit} · Mã hàng ${resolveTarget.itemCode}`}
                    />
                ) : null}
                <Form form={resolveForm} layout='vertical' onFinish={(values) => resolveMutation.mutate(values)}>
                    <Form.Item name='quantity' label='Số lượng xử lý' rules={[{ required: true }]}>
                        <InputNumber
                            min={0.000001}
                            max={resolveTarget?.outstandingQuantity}
                            precision={resolveTarget?.trackingMode === 'serialized' ? 0 : 6}
                            className='w-full'
                        />
                    </Form.Item>
                    <Form.Item name='resolution' label='Tình trạng' rules={[{ required: true }]}>
                        <Segmented block options={RESOLUTION_OPTIONS} />
                    </Form.Item>
                    <Form.Item name='note' label='Ghi chú / biên bản'>
                        <Input.TextArea rows={3} placeholder='Mô tả tình trạng hoặc lý do chênh lệch' />
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                title={`Chuyển vật tư · ${transferTarget?.materialName || ''}`}
                open={Boolean(transferTarget)}
                onCancel={() => setTransferTarget(null)}
                onOk={() => transferForm.submit()}
                confirmLoading={transferMutation.isPending}
                okText='Xác nhận chuyển'
            >
                <Alert
                    className='mb-4'
                    showIcon
                    type='warning'
                    message='Thao tác chuyển trách nhiệm trực tiếp, không trả kho và không ghi thêm chi phí.'
                />
                <Form form={transferForm} layout='vertical' onFinish={(values) => transferMutation.mutate(values)}>
                    <Form.Item
                        name='quantity'
                        label={`Số lượng chuyển (tối đa ${fmt(transferTarget?.outstandingQuantity)})`}
                        rules={[{ required: true }]}
                    >
                        <InputNumber
                            min={0.000001}
                            max={transferTarget?.outstandingQuantity}
                            precision={transferTarget?.trackingMode === 'serialized' ? 0 : 6}
                            className='w-full'
                        />
                    </Form.Item>
                    {targetFields(transferHolderType)}
                </Form>
            </Modal>

            <Modal
                title={`Cấp lại · ${reissueTarget?.materialName || ''}`}
                open={Boolean(reissueTarget)}
                onCancel={() => setReissueTarget(null)}
                onOk={() => reissueForm.submit()}
                confirmLoading={reissueMutation.isPending}
                okText='Xác nhận cấp lại'
            >
                <Alert
                    className='mb-4'
                    showIcon
                    type='success'
                    message={`Có thể cấp ${fmt(reissueTarget?.availableQuantity)} ${reissueTarget?.unit || ''} từ kho tái sử dụng.`}
                />
                <Form form={reissueForm} layout='vertical' onFinish={(values) => reissueMutation.mutate(values)}>
                    <Form.Item name='quantity' label='Số lượng cấp' rules={[{ required: true }]}>
                        <InputNumber
                            min={0.000001}
                            max={reissueTarget?.availableQuantity}
                            precision={reissueTarget?.trackingMode === 'serialized' ? 0 : 6}
                            className='w-full'
                        />
                    </Form.Item>
                    {targetFields(reissueHolderType)}
                    {reissueTarget?.availableReferenceValue === undefined && (
                        <Form.Item
                            name='referenceUnitPrice'
                            label='Đơn giá tham chiếu của toàn bộ số tồn dùng được (đ)'
                            rules={[{ required: true, message: 'Xác nhận đơn giá tồn cũ' }]}
                            extra='Chỉ dùng theo dõi giá trị đang giữ, không ghi thêm chi phí.'
                        >
                            <InputNumber min={0} className='w-full' />
                        </Form.Item>
                    )}
                </Form>
            </Modal>

            <Modal
                title='Ghi nhận vật tư đang giữ đầu kỳ'
                open={openingBalanceOpen}
                onCancel={() => {
                    setOpeningBalanceOpen(false);
                    openingBalanceForm.resetFields();
                }}
                onOk={() => openingBalanceForm.submit()}
                confirmLoading={openingBalanceMutation.isPending}
                okText='Ghi nhận đầu kỳ'
                width={620}
                destroyOnHidden
            >
                <Alert
                    className='mb-4'
                    showIcon
                    type='info'
                    message='Dùng cho vật tư đã cấp trước khi áp dụng chức năng này.'
                    description='Bản ghi chỉ mở sổ trách nhiệm đang giữ; không trừ tồn kho, không tạo phiếu cấp phát và không ghi nhận lại chi phí.'
                />
                <Form
                    form={openingBalanceForm}
                    layout='vertical'
                    onFinish={(values) => openingBalanceMutation.mutate(values)}
                >
                    <Form.Item
                        name='materialId'
                        label='Vật tư tái sử dụng'
                        rules={[{ required: true, message: 'Chọn vật tư cần theo dõi' }]}
                    >
                        <Select
                            showSearch
                            optionFilterProp='label'
                            loading={trackedMaterialsQuery.isLoading}
                            placeholder='Chọn vật tư đã cấp trước đây'
                            options={(trackedMaterialsQuery.data || []).map((material) => ({
                                value: material.id,
                                label: `${material.code ? `${material.code} · ` : ''}${material.name} · ${material.unit}`,
                            }))}
                        />
                    </Form.Item>
                    <div className='grid grid-cols-1 gap-x-4 sm:grid-cols-3'>
                        <Form.Item
                            name='quantity'
                            label='Số lượng đang giữ'
                            rules={[{ required: true, message: 'Nhập số lượng' }]}
                        >
                            <InputNumber min={0.000001} className='w-full' />
                        </Form.Item>
                        <Form.Item name='unitPrice' label='Đơn giá tham chiếu'>
                            <InputNumber min={0} className='w-full' addonAfter='đ' />
                        </Form.Item>
                        <Form.Item
                            name='issuedAt'
                            label='Ngày đã cấp'
                            rules={[{ required: true, message: 'Chọn ngày đã cấp' }]}
                        >
                            <DatePicker
                                className='w-full'
                                format='DD/MM/YYYY'
                                disabledDate={(current) => Boolean(current && current.isAfter(dayjs(), 'day'))}
                            />
                        </Form.Item>
                    </div>
                    {targetFields(openingBalanceHolderType)}
                </Form>
            </Modal>

            <Modal
                title={recipientTarget ? 'Cập nhật người nhận' : 'Thêm người nhận'}
                open={recipientTarget !== undefined}
                onCancel={() => setRecipientTarget(undefined)}
                onOk={() => recipientForm.submit()}
                confirmLoading={recipientMutation.isPending}
                okText='Lưu'
            >
                <Form form={recipientForm} layout='vertical' onFinish={(values) => recipientMutation.mutate(values)}>
                    <div className='grid grid-cols-1 gap-x-4 sm:grid-cols-2'>
                        <Form.Item name='employeeCode' label='Mã công nhân' rules={[{ required: true }]}>
                            <Input prefix={<UserOutlined />} />
                        </Form.Item>
                        <Form.Item name='fullName' label='Họ tên' rules={[{ required: true }]}>
                            <Input />
                        </Form.Item>
                        <Form.Item name='department' label='Bộ phận'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='lineName' label='Chuyền / tổ'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='phone' label='Số điện thoại'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='isActive' label='Trạng thái'>
                            <Segmented
                                block
                                options={[
                                    { label: 'Đang làm việc', value: true },
                                    { label: 'Đã nghỉ', value: false },
                                ]}
                            />
                        </Form.Item>
                    </div>
                </Form>
            </Modal>

            <Modal
                title='Mở đợt sử dụng vật tư'
                open={campaignModalOpen}
                onCancel={() => setCampaignModalOpen(false)}
                onOk={() => campaignForm.submit()}
                confirmLoading={campaignMutation.isPending}
                okText='Mở đợt'
            >
                <Form form={campaignForm} layout='vertical' onFinish={(values) => campaignMutation.mutate(values)}>
                    <Form.Item name='productionItemId' label='Mã hàng trong hệ thống'>
                        <Select
                            allowClear
                            showSearch
                            optionFilterProp='label'
                            placeholder='Chọn mã hàng nếu đã khai báo'
                            options={(productionItemsQuery.data || []).map((item) => ({
                                value: item.id,
                                label: `${item.code}${item.name ? ` · ${item.name}` : ''}`,
                            }))}
                        />
                    </Form.Item>
                    <Alert
                        className='mb-4'
                        type='info'
                        showIcon
                        message='Nếu mã hàng chưa có trong hệ thống sản xuất, có thể nhập tay bên dưới.'
                    />
                    <div className='grid grid-cols-1 gap-x-4 sm:grid-cols-2'>
                        <Form.Item name='itemCode' label='Mã hàng nhập tay'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='orderCode' label='Mã đơn / lô'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='itemName' label='Tên mã hàng'>
                            <Input />
                        </Form.Item>
                        <Form.Item name='startedAt' label='Ngày bắt đầu'>
                            <DatePicker className='w-full' format='DD/MM/YYYY' />
                        </Form.Item>
                    </div>
                    <Form.Item name='note' label='Ghi chú'>
                        <Input.TextArea rows={2} />
                    </Form.Item>
                </Form>
            </Modal>

            <Modal
                title={`Mở thu hồi · ${recallTarget?.itemCode || ''}`}
                open={Boolean(recallTarget)}
                onCancel={() => setRecallTarget(null)}
                onOk={() => recallForm.submit()}
                confirmLoading={recallMutation.isPending}
                okText='Mở thu hồi'
            >
                <Alert
                    className='mb-4'
                    type='warning'
                    showIcon
                    title={`Đợt ${recallTarget?.campaignCode} còn ${recallTarget?.openAssignments || 0} dòng tại ${recallTarget?.holderCount || 0} người/tổ. Hệ thống sẽ gửi thông báo cho quản lý.`}
                />
                <Form form={recallForm} layout='vertical' onFinish={(values) => recallMutation.mutate(values)}>
                    <Form.Item name='dueAt' label='Hạn phải thu hồi' rules={[{ required: true }]}>
                        <DatePicker className='w-full' format='DD/MM/YYYY' />
                    </Form.Item>
                    <Form.Item name='note' label='Yêu cầu thu hồi'>
                        <Input.TextArea rows={3} />
                    </Form.Item>
                </Form>
            </Modal>

            <Drawer
                title='Lịch sử trách nhiệm vật tư'
                open={Boolean(historyTarget)}
                onClose={() => setHistoryTarget(null)}
                size={560}
            >
                {historyTarget ? (
                    <Descriptions
                        size='small'
                        bordered
                        column={1}
                        items={[
                            { key: 'material', label: 'Vật tư', children: historyTarget.materialName },
                            { key: 'holder', label: 'Người giữ', children: historyTarget.holderName },
                            { key: 'campaign', label: 'Mã hàng', children: historyTarget.itemCode },
                            {
                                key: 'outstanding',
                                label: 'Còn giữ',
                                children: `${fmt(historyTarget.outstandingQuantity)} ${historyTarget.unit}`,
                            },
                        ]}
                    />
                ) : null}
                <div className='mt-5 space-y-3'>
                    {(historyQuery.data?.movements || []).map((movement) => (
                        <div key={movement.id} className='border-l-2 border-blue-500 pl-4'>
                            <div className='flex items-center justify-between gap-2'>
                                <b>
                                    {movement.type === 'issue'
                                        ? 'Cấp / nhận giữ'
                                        : movement.type === 'return'
                                          ? `Thu hồi · ${RESOLUTION_OPTIONS.find((item) => item.value === movement.resolution)?.label || ''}`
                                          : movement.type === 'loss'
                                            ? 'Ghi nhận mất'
                                            : movement.type === 'transfer_out'
                                              ? 'Chuyển trách nhiệm'
                                              : movement.type}
                                </b>
                                <span className='text-xs text-slate-500'>
                                    {dayjs(movement.occurredAt).format('DD/MM/YYYY HH:mm')}
                                </span>
                            </div>
                            <div className='text-sm text-slate-600'>
                                {fmt(movement.quantity)} {historyTarget?.unit}
                                {movement.note ? ` · ${movement.note}` : ''}
                            </div>
                        </div>
                    ))}
                </div>
            </Drawer>
            <RecipientImportModal
                open={recipientImportOpen}
                plantId={effectivePlantId}
                onClose={() => setRecipientImportOpen(false)}
                onSuccess={() => {
                    setRecipientImportOpen(false);
                    void invalidate();
                }}
            />
        </div>
    );
};

export default MaterialCustodyPage;
