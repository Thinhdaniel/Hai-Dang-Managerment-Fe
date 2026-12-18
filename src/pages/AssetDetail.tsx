import {operates,stages} from '../components/transfer/workflow';
import React, { lazy, useMemo, useRef, useState } from 'react';
import {
    Alert,
    App,
    Button,
    Card,
    Dropdown,
    Empty,
    Modal,
    Select,
    Spin,
    Tag,
    Tabs,
    Timeline,
    Tooltip,
    Typography,
} from 'antd';
import {
    ArrowLeftOutlined,
    EditOutlined,
    EnvironmentOutlined,
    FileDoneOutlined,
    HistoryOutlined,
    QrcodeOutlined,
    RollbackOutlined,
    SwapOutlined,
    ToolOutlined,
} from '@ant-design/icons';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Link, useNavigate, useParams } from 'react-router-dom';
import dayjs from 'dayjs';
import { ChevronRight, MapPin, MoreHorizontal, QrCode } from 'lucide-react';
import type { MenuProps } from 'antd';
import AssetPhotoGallery from '../components/AssetPhotoGallery';
import AppBreadcrumb from '../components/navigation/AppBreadcrumb';
import LazyBoundary from '../components/shared/LazyBoundary';
import TransferHistorySection from '../components/transfer/TransferHistorySection';
import TransactionStatusBadge from '../components/transactions/TransactionStatusBadge';
import TransactionTypeBadge from '../components/transactions/TransactionTypeBadge';
import { useAuth } from '../core/contexts/AuthContext';
import { can, hasManagerAccess } from '../core/lib/permissions';
import { brandService, plantService } from '../core/services';
import { assetService } from '../core/services/asset.service';
import { borrowingService } from '../core/services/borrowing.service';
import { maintenanceService } from '../core/services/maintenance.service';
import { qrScanLogService } from '../core/services/qr-scan-log.service';
import { transferService } from '../core/services/transfer.service';
import {
    ASSET_OWNERSHIP_LABEL,
    MAINTENANCE_TYPE_LABEL,
    isAssetInDisposalFlow,
    isReturnedToPartner,
} from '../core/constants';
import '../styles/asset-profile.css';
import {
    AssetStatus,
    BorrowingDirection,
    BorrowingStatus,
    type Asset,
    type AssetDisposalItem,
    type Borrowing,
    type CreateTransferPayload,
    type Maintenance,
    type Transfer,
} from '../core/types';

const AssetFormModal = lazy(() => import('../components/AssetFormModal'));
const MaintenanceFormModal = lazy(() => import('../components/MaintenanceFormModal'));
const TransferModal = lazy(() => import('../components/transfer/TransferModal'));
const HandoverModal = lazy(() => import('../components/transfer/HandoverModal'));

const { Text, Title } = Typography;

const STATUS_CFG: Record<AssetStatus, { label: string; color: string; badge: string }> = {
    pending_disposal: { label: 'Chuẩn bị thanh lý', color: 'orange', badge: 'warning' },
    disposed: { label: 'Đã thanh lý', color: 'default', badge: 'default' },
    active: { label: 'Đang hoạt động', color: 'green', badge: 'success' },
    maintenance: { label: 'Đang bảo trì', color: 'gold', badge: 'warning' },
    broken: { label: 'Lỗi / hỏng', color: 'red', badge: 'error' },
    borrowing: { label: 'Đang mượn', color: 'purple', badge: 'processing' },
    loaned_out: { label: 'Đang cho đối tác mượn', color: 'cyan', badge: 'processing' },
    in_transit: { label: 'Đang vận chuyển', color: 'blue', badge: 'default' },
    awaiting_installation: { label: 'Chờ lắp', color: 'orange', badge: 'default' },
    inspection: { label: 'Chờ kiểm tra', color: 'orange', badge: 'default' },
    storage: { label: 'Tồn kho', color: 'default', badge: 'default' },
    returned_to_partner: { label: 'Đã trả đối tác', color: 'default', badge: 'default' },
};

const MAINT_LABEL: Record<string, string> = {
    cancelled: 'Đã hủy',
    completed: 'Hoàn thành',
    overdue: 'Quá hạn',
    in_progress: 'Đang làm',
    pending: 'Chờ xử lý',
};

const QR_SCAN_ACTION_LABEL: Record<string, string> = {
    open_profile: 'Mở hồ sơ',
    quick_update: 'Cập nhật nhanh',
    stocktake: 'Kiểm kê',
    transfer_scan: 'Quét điều chuyển',
    maintenance_quick_create: 'Tạo bảo trì',
    maintenance_quick_create_success: 'Tạo bảo trì thành công',
};

const QR_SCAN_RESULT_LABEL: Record<string, { label: string; color: string }> = {
    resolved: { label: 'Nhận diện', color: 'blue' },
    not_found: { label: 'Không tìm thấy', color: 'red' },
    ambiguous: { label: 'Trùng nhiều máy', color: 'orange' },
    duplicate: { label: 'Quét trùng', color: 'default' },
    present: { label: 'Có mặt', color: 'green' },
    wrong_area: { label: 'Sai khu vực', color: 'orange' },
    wrong_plant: { label: 'Sai cơ sở', color: 'red' },
    success: { label: 'Thành công', color: 'green' },
    failed: { label: 'Không hợp lệ', color: 'red' },
};

const DISPOSAL_BATCH_STATUS_LABEL: Record<string, { label: string; color: string }> = {
    draft: { label: 'Nháp', color: 'default' },
    scanning: { label: 'Đang rà soát', color: 'blue' },
    reviewing: { label: 'Chờ duyệt', color: 'gold' },
    approved: { label: 'Đã duyệt', color: 'green' },
    completed: { label: 'Hoàn tất', color: 'default' },
    cancelled: { label: 'Đã hủy', color: 'red' },
};

const DISPOSAL_ITEM_STATUS_LABEL: Record<string, { label: string; color: string }> = {
    pending: { label: 'Chờ rà soát', color: 'default' },
    checked: { label: 'Đã rà soát', color: 'blue' },
    approved: { label: 'Đã duyệt', color: 'green' },
    disposed: { label: 'Đã thanh lý', color: 'default' },
    kept: { label: 'Giữ lại', color: 'purple' },
    cancelled: { label: 'Đã hủy', color: 'red' },
};

const DISPOSAL_SOURCE_LABEL: Record<string, string> = {
    asset: 'Máy trong hệ thống',
    external: 'Máy ngoài hệ thống',
    qr_only: 'Tem QR tạm',
};

const DISPOSAL_CONDITION_LABEL: Record<string, string> = {
    usable: 'Còn dùng được',
    minor_fault: 'Lỗi nhẹ',
    major_fault: 'Hỏng nặng',
    missing_parts: 'Thiếu linh kiện',
    scrap: 'Phế liệu',
    unknown: 'Chưa rõ',
};

const DISPOSAL_ACTION_LABEL: Record<string, string> = {
    sell: 'Bán thanh lý',
    part_out: 'Tháo linh kiện',
    scrap: 'Bán phế liệu',
    keep: 'Giữ lại',
    repair: 'Sửa lại',
    unknown: 'Chưa đề xuất',
};

const formatDate = (value?: string) => (value ? dayjs(value).format('DD/MM/YYYY') : '-');
const formatDateTime = (value?: string) => (value ? dayjs(value).format('DD/MM/YYYY HH:mm') : '-');
const formatMoney = (value?: number) => (value ? `${value.toLocaleString('vi-VN')} đ` : '-');
const renderArea = (value?: string) => value || 'Chưa chỉ định khu vực';
const HISTORY_FILTERS = [
    { value: 'all', label: 'Tất cả hoạt động' },
    { value: 'maintenance', label: 'Bảo trì' },
    { value: 'transfer', label: 'Điều chuyển' },
    { value: 'borrowing', label: 'Mượn / trả' },
    { value: 'disposal', label: 'Thanh lý' },
    { value: 'qr-scan', label: 'Quét QR (20 gần nhất)' },
] as const;

type HistoryFilter = (typeof HISTORY_FILTERS)[number]['value'];

const getTransferAssets = (transfer: Transfer) => {
    if (transfer.assets?.length) return transfer.assets;
    return transfer.asset ? [transfer.asset] : [];
};

const getTransferAssetLabel = (transfer: Transfer) => {
    const assets = getTransferAssets(transfer);
    if (assets.length === 1) return assets[0].name;
    if (assets.length > 1) return `${assets.length} máy`;
    return 'Máy';
};

const getDisposalRecordDate = (record: AssetDisposalItem) =>
    record.disposedAt || record.checkedAt || record.updatedAt || record.createdAt;

type ProfileQuery = { isLoading: boolean; isError: boolean; refetch: () => Promise<unknown> };

function ProfileQueryNotice({ sources }: { sources: { label: string; query: ProfileQuery }[] }) {
    const failed = sources.filter(({ query }) => query.isError);
    if (failed.length) {
        return (
            <Alert
                showIcon
                type='warning'
                className='mb-3'
                title={`Không tải được ${failed.map(({ label }) => label).join(', ')}`}
                action={
                    <Button size='small' onClick={() => failed.forEach(({ query }) => void query.refetch())}>
                        Thử lại
                    </Button>
                }
            />
        );
    }
    return sources.some(({ query }) => query.isLoading) ? (
        <div role='status' className='mb-3 flex items-center gap-2 text-sm text-slate-600'>
            <Spin size='small' /> Đang tải dữ liệu
        </div>
    ) : null;
}

const AssetDetailProfile: React.FC<{ id: string }> = ({ id }) => {
    const navigate = useNavigate();
    const { role,user } = useAuth();
    const queryClient = useQueryClient();
    const { message } = App.useApp();
    const canManage = hasManagerAccess(role);
    const canEdit = can(role, 'asset.write');
    const canTransfer = can(role, 'transfer.write');
    const canBorrow = can(role, 'borrowing.write');
    const canCreateMaintenance = can(role, 'maintenance.create');
    const canViewQrLog = can(role, 'qrscanlog.view');
    const canUpdateStatus = can(role, 'asset.status');

    const [isFormOpen, setIsFormOpen] = useState(false);
    const [isMaintenanceOpen, setIsMaintenanceOpen] = useState(false);
    const [isTransferOpen, setIsTransferOpen] = useState(false);
    const [statusDraft, setStatusDraft] = useState<AssetStatus | undefined>();
    const [statusError, setStatusError] = useState<string>();
    const [approvingId, setApprovingId] = useState<string | null>(null);
    const [completingId, setCompletingId] = useState<string | null>(null);
    const [handoverTransfer, setHandoverTransfer] = useState<Transfer | null>(null);
    const [tab, setTab] = useState('overview');
    const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('all');
    const tabsStart = useRef<HTMLDivElement>(null);

    const openTab = (nextTab: string) => {
        setTab(nextTab);
        tabsStart.current?.scrollIntoView({ block: 'start' });
    };

    const assetQuery = useQuery({
        queryKey: ['asset', id],
        queryFn: () => assetService.getById(id),
        enabled: Boolean(id),
    });
    const { data: plants = [] } = useQuery({ queryKey: ['plants'], queryFn: () => plantService.getAll() });
    const { data: brands = [] } = useQuery({ queryKey: ['brands'], queryFn: () => brandService.getAll() });
    const maintenanceQuery = useQuery({
        queryKey: ['maintenances', 'asset', id],
        queryFn: () => maintenanceService.getByAsset(id),
        enabled: Boolean(id),
    });
    const transferQuery = useQuery({
        queryKey: ['transfers', 'asset', id],
        queryFn: () => transferService.getByAsset(id),
        enabled: Boolean(id),
    });
    const borrowingQuery = useQuery({
        queryKey: ['borrowings', 'asset', id],
        queryFn: () => borrowingService.getByAsset(id),
        enabled: Boolean(id),
    });
    const qrQuery = useQuery({
        queryKey: ['qr-scan-logs', 'asset', id],
        queryFn: () => qrScanLogService.getAll({ assetId: id, page: 1, limit: 20 }),
        enabled: Boolean(id && canViewQrLog),
    });
    const { data: asset, isLoading } = assetQuery;
    const { data: maintenances = [] } = maintenanceQuery;
    const { data: transfers = [] } = transferQuery;
    const { data: borrowings = [] } = borrowingQuery;
    const { data: qrScanLogResponse } = qrQuery;

    const invalidateAsset = () => {
        queryClient.invalidateQueries({ queryKey: ['asset', id] });
        queryClient.invalidateQueries({ queryKey: ['assets'] });
    };

    const updateMutation = useMutation({
        mutationFn: (payload: { id: string; data: Partial<Asset> }) => assetService.update(payload.id, payload.data),
        onSuccess: () => {
            invalidateAsset();
            queryClient.invalidateQueries({ queryKey: ['asset-models'] });
        },
    });

    const statusMutation = useMutation({
        mutationFn: ({ nextStatus, note }: { nextStatus: AssetStatus; note?: string }) =>
            assetService.updateStatus(id, nextStatus, note),
        onSuccess: (updatedAsset) => {
            queryClient.setQueryData(['asset', id], (current: Asset | undefined) =>
                current ? { ...current, status: updatedAsset.status } : updatedAsset
            );
            invalidateAsset();
        },
    });

    const createTransferMutation = useMutation({
        mutationFn: transferService.create,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['transfers', 'asset', id] });
            queryClient.invalidateQueries({ queryKey: ['transfers'] });
            invalidateAsset();
        },
    });

    const createMaintenanceMutation = useMutation({
        mutationFn: maintenanceService.create,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['maintenances', 'asset', id] });
            queryClient.invalidateQueries({ queryKey: ['maintenances'] });
            queryClient.invalidateQueries({ queryKey: ['dashboard'] });
            invalidateAsset();
        },
    });

    const approveTransferMutation = useMutation({
        mutationFn: transferService.approve,
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['transfers', 'asset', id] });
            queryClient.invalidateQueries({ queryKey: ['transfers'] });
            invalidateAsset();
        },
    });

    const completeTransferMutation = useMutation({
        mutationFn: ({
            transferId,
            payload,
        }: {
            transferId: string;
            payload: { receivedBy: string; handoverImages?: string[]; kitPartsConfirmed?: boolean };
        }) => transferService.complete(transferId, payload),
        onSuccess: () => {
            queryClient.invalidateQueries({ queryKey: ['transfers', 'asset', id] });
            queryClient.invalidateQueries({ queryKey: ['transfers'] });
            invalidateAsset();
        },
    });

    const historyItems = useMemo(() => {
        const disposalRecords = asset?.disposalRecords ?? [];
        const maintenanceItems = maintenances.map((item: Maintenance) => ({
            kind: 'maintenance' as const,
            href: `/maintenances?maintenance=${encodeURIComponent(item.id)}`,
            key: `m-${item.id}`,
            date: (item.status === 'completed' && item.endDate) || item.createdAt || item.startDate,
            color: item.status === 'completed' ? 'green' : item.status === 'overdue' ? 'red' : 'orange',
            title: `Bảo trì ${(MAINTENANCE_TYPE_LABEL[item.type] || '').toLocaleLowerCase('vi')}`.trim(),
            description: item.description,
            meta: item.technician ? `Kỹ thuật viên: ${item.technician}` : undefined,
        }));
        const transferItems = transfers.map((item: Transfer) => ({
            kind: 'transfer' as const,
            href: `/transfers/${item.id}`,
            key: `t-${item.id}`,
            date: item.completedAt || item.cancelledAt || item.approvedAt || item.createdAt || item.transferDate,
            color: item.status === 'completed' ? 'blue' : item.status === 'rejected' ? 'red' : 'gray',
            title: `Điều chuyển: ${item.fromPlant?.name || '?'} → ${item.toPlant?.name || '?'}`,
            description: item.reason,
            meta: getTransferAssetLabel(item),
        }));
        const borrowingItems = borrowings.map((item: Borrowing) => ({
            kind: 'borrowing' as const,
            href:
                item.direction === BorrowingDirection.OUTBOUND && (item.batchId || item.batch?.id)
                    ? `/borrowings/outbound/${item.batchId || item.batch?.id}`
                    : `/borrowings/${item.id}`,
            key: `b-${item.id}`,
            date: (item.status === BorrowingStatus.RETURNED && item.returnTime) || item.borrowTime,
            color: item.status === 'returned' ? 'green' : 'gold',
            title: item.status === 'returned' ? 'Đã trả máy' : `Giao dịch ${item.type}`,
            description: item.purpose || item.partnerName || '',
            meta: item.borrowerName ? `Người mượn: ${item.borrowerName}` : undefined,
        }));
        const disposalItems = disposalRecords.flatMap((item: AssetDisposalItem) => {
            const batchCode = item.batch?.code ? `Đợt ${item.batch.code}` : 'Đợt thanh lý';
            const itemStatus = DISPOSAL_ITEM_STATUS_LABEL[item.status] ?? { label: item.status, color: 'gray' };
            const entries = [
                {
                    key: `d-${item.id}`,
                    date: item.checkedAt || item.createdAt,
                    color: item.status === 'disposed' ? 'gray' : 'orange',
                    title: `${batchCode}: ${itemStatus.label}`,
                    description:
                        item.reason ||
                        item.batch?.reason ||
                        DISPOSAL_ACTION_LABEL[item.suggestedAction || 'unknown'] ||
                        undefined,
                    meta: item.checkedByName ? `Người rà soát: ${item.checkedByName}` : undefined,
                },
            ];

            if (item.batch?.approvedAt) {
                entries.push({
                    key: `d-approved-${item.id}`,
                    date: item.batch.approvedAt,
                    color: 'green',
                    title: `${batchCode}: Đã duyệt thanh lý`,
                    description: item.batch.approvalNote || item.batch.reason,
                    meta: item.batch.approvedByName ? `Người duyệt: ${item.batch.approvedByName}` : undefined,
                });
            }

            if (item.disposedAt || item.batch?.completedAt) {
                entries.push({
                    key: `d-completed-${item.id}`,
                    date: item.disposedAt || item.batch?.completedAt || item.updatedAt,
                    color: 'gray',
                    title: `${batchCode}: Hoàn tất thanh lý`,
                    description: item.finalValue ? `Giá chốt: ${formatMoney(item.finalValue)}` : item.note,
                    meta: item.batch?.completedByName ? `Người hoàn tất: ${item.batch.completedByName}` : undefined,
                });
            }

            return entries.map((entry) => ({
                ...entry,
                kind: 'disposal' as const,
                href: item.batchId && canManage ? `/assets/disposals/${item.batchId}` : undefined,
            }));
        });

        const qrItems = (qrScanLogResponse?.data ?? []).map((log) => ({
            key: `qr-${log.id}`,
            kind: 'qr-scan' as const,
            href: undefined,
            date: log.createdAt,
            color: QR_SCAN_RESULT_LABEL[log.result]?.color ?? 'gray',
            title: QR_SCAN_ACTION_LABEL[log.action] ?? 'Quét QR',
            description: QR_SCAN_RESULT_LABEL[log.result]?.label,
            meta: log.actor?.name,
        }));

        return [...maintenanceItems, ...transferItems, ...borrowingItems, ...disposalItems, ...qrItems].sort(
            (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime()
        );
    }, [asset?.disposalRecords, borrowings, canManage, maintenances, qrScanLogResponse, transfers]);

    const handleUpdate = async (values: Omit<Asset, 'id' | 'createdAt' | 'updatedAt'>) => {
        await updateMutation.mutateAsync({ id, data: values });
        message.success('Đã cập nhật máy');
        setIsFormOpen(false);
    };

    const handleCreateTransfer = async (payload: CreateTransferPayload) => {
        await createTransferMutation.mutateAsync(payload);
        message.success('Đã tạo lệnh điều chuyển');
        setIsTransferOpen(false);
    };

    const handleCreateMaintenance = async (payload: Parameters<typeof maintenanceService.create>[0]) => {
        await createMaintenanceMutation.mutateAsync(payload);
        message.success('Đã tạo phiếu bảo trì');
        setIsMaintenanceOpen(false);
    };

    const handleStatusChange = async () => {
        if (!statusDraft || statusMutation.isPending) return;
        setStatusError(undefined);
        try {
            await statusMutation.mutateAsync({ nextStatus: statusDraft });
            message.success('Đã cập nhật trạng thái');
            setStatusDraft(undefined);
        } catch (error) {
            const detail =
                error && typeof error === 'object' && 'message' in error && typeof error.message === 'string'
                    ? error.message
                    : '';
            setStatusError(detail || 'Không cập nhật được trạng thái. Kiểm tra kết nối và thử lại.');
        }
    };

    const handleApprove = async (transfer: Transfer) => {
        try {
            setApprovingId(transfer.id);
            await approveTransferMutation.mutateAsync(transfer.id);
            message.success('Đã duyệt lệnh điều chuyển');
        } finally {
            setApprovingId(null);
        }
    };

    const handleHandover = async (payload: {
        receivedBy: string;
        handoverImages?: string[];
        kitPartsConfirmed?: boolean;
    }) => {
        if (!handoverTransfer) return;
        try {
            setCompletingId(handoverTransfer.id);
            await completeTransferMutation.mutateAsync({ transferId: handoverTransfer.id, payload });
            message.success('Đã hoàn tất điều chuyển');
            setHandoverTransfer(null);
        } finally {
            setCompletingId(null);
        }
    };

    if (isLoading) {
        return (
            <div className='flex min-h-[50vh] items-center justify-center'>
                <Spin size='large' />
            </div>
        );
    }

    if (!asset) {
        const error = assetQuery.error;
        if (assetQuery.isError && !(error && 'status' in error && error.status === 404)) {
            return <ProfileQueryNotice sources={[{ label: 'hồ sơ máy', query: assetQuery }]} />;
        }
        return <Empty description='Không tìm thấy máy' className='py-20' />;
    }

    const status = STATUS_CFG[asset.status] ?? { label: 'Chưa xác định', color: 'default' };
    const openTransfer = transfers.find((transfer: Transfer) => (!transfer.openAssetIds||transfer.openAssetIds.includes(asset.id))&&['pending', 'approved'].includes(transfer.status));
    const hasOpenTransfer = asset.hasOpenTransfer || Boolean(openTransfer);
    const returnedToPartner = isReturnedToPartner(asset.status);
    const loanedOut = asset.status === AssetStatus.LOANED_OUT;
    const inDisposalFlow = isAssetInDisposalFlow(asset.status);
    const activeOutboundBorrowing = borrowings.find(
        (item) => item.direction === BorrowingDirection.OUTBOUND && item.status === BorrowingStatus.ACTIVE
    );
    const activeOutboundBatchId = activeOutboundBorrowing?.batchId || activeOutboundBorrowing?.batch?.id;
    const borrowingActionPath = loanedOut
        ? activeOutboundBatchId
            ? `/borrowings/outbound/${activeOutboundBatchId}`
            : '/borrowings'
        : `/borrowings/new?assetId=${asset.id}`;
    const disposalRecords = asset.disposalRecords ?? [];
    const latestDisposalRecord = disposalRecords[0];
    const operationDisabledReason = returnedToPartner
        ? 'Máy đã trả đối tác, không thể tạo nghiệp vụ mới'
        : loanedOut
          ? 'Máy đang ở đối tác; nhận lại trong lô cho mượn trước khi tạo nghiệp vụ khác'
          : inDisposalFlow
            ? 'Máy đang/đã nằm trong hồ sơ thanh lý, chỉ nên xử lý trong module thanh lý'
            : '';
    const transferDisabledReason = returnedToPartner
        ? 'Máy đã trả đối tác, không thể điều chuyển'
        : loanedOut
          ? 'Máy đang được cho đối tác mượn, không thể điều chuyển'
          : inDisposalFlow
            ? 'Máy đang/đã nằm trong hồ sơ thanh lý, không thể điều chuyển'
            : hasOpenTransfer
              ? 'Máy đang có lệnh điều chuyển chưa hoàn tất'
              : '';
    const ownershipLabel = ASSET_OWNERSHIP_LABEL[asset.ownershipType] || ASSET_OWNERSHIP_LABEL.owned;

    const overdueMaintenance = maintenances.filter((item) => item.status === 'overdue');
    const nextMaintenance = asset.nextMaintenanceDate ? dayjs(asset.nextMaintenanceDate) : undefined;
    const maintenancePastDue = nextMaintenance?.isValid() && nextMaintenance.isBefore(dayjs(), 'day');
    const canChangeStatus = canUpdateStatus && !loanedOut && !inDisposalFlow;
    const statusOptions = Object.entries(STATUS_CFG)
        .filter(
            ([value]) =>
                ![AssetStatus.LOANED_OUT, AssetStatus.PENDING_DISPOSAL, AssetStatus.DISPOSED].includes(
                    value as AssetStatus
                ) &&
                (!isReturnedToPartner(value as AssetStatus) || returnedToPartner)
        )
        .map(([value, config]) => ({ value: value as AssetStatus, label: config.label }));

    const actionItems: MenuProps['items'] = [
        ...(canCreateMaintenance
            ? [
                  {
                      key: 'maintenance',
                      icon: <ToolOutlined />,
                      label: 'Tạo phiếu bảo trì',
                      disabled: Boolean(operationDisabledReason),
                      title: operationDisabledReason,
                  },
              ]
            : []),
        ...(canTransfer
            ? [
                  {
                      key: 'transfer',
                      icon: <SwapOutlined />,
                      label: 'Tạo lệnh điều chuyển',
                      disabled: Boolean(transferDisabledReason),
                      title: transferDisabledReason,
                  },
              ]
            : []),
        ...(canBorrow
            ? [
                  {
                      key: 'borrowing',
                      icon: <RollbackOutlined />,
                      label: loanedOut ? 'Mở lô cho mượn' : 'Tạo giao dịch mượn / thuê',
                      disabled: !loanedOut && Boolean(operationDisabledReason),
                      title: loanedOut ? undefined : operationDisabledReason,
                  },
              ]
            : []),
        ...(canChangeStatus ? [{ key: 'status', label: 'Cập nhật trạng thái' }] : []),
    ];

    const lastSeen = asset.lastSeen;
    const locationMismatch = asset.locationMismatch;
    const lastSeenPlant = locationMismatch?.actualPlantName || lastSeen?.plantName;
    const lastSeenAt = locationMismatch?.scannedAt || lastSeen?.scannedAt;
    const hasCoordinates = typeof lastSeen?.lat === 'number' && typeof lastSeen.lng === 'number';
    const hasActiveWork = !!asset.pendingInstallTransferId || hasOpenTransfer || loanedOut || overdueMaintenance.length > 0 || inDisposalFlow;
    const canOpenDisposalBatch = Boolean(latestDisposalRecord?.batchId && canManage);
    const historyOptions = HISTORY_FILTERS.filter(({ value }) => value !== 'qr-scan' || canViewQrLog);
    const selectedHistory =
        historyFilter === 'all' ? historyItems : historyItems.filter((item) => item.kind === historyFilter);
    const activitySources = [
        { kind: 'maintenance', label: 'bảo trì', query: maintenanceQuery },
        { kind: 'transfer', label: 'điều chuyển', query: transferQuery },
        { kind: 'borrowing', label: 'mượn / trả', query: borrowingQuery },
        ...(canViewQrLog ? [{ kind: 'qr-scan', label: 'lượt quét QR', query: qrQuery }] : []),
    ];
    const historySources = activitySources.filter(({ kind }) => historyFilter === 'all' || historyFilter === kind);
    const sourcesReady = (sources: typeof activitySources) =>
        sources.every(({ query }) => !query.isLoading && !query.isError);
    const tabLabel = (label: string, query: ProfileQuery, count: number) =>
        query.isLoading || query.isError ? label : `${label} (${count})`;

    const overviewContent = (
        <div className='asset-profile-overview'>
            {asset.borrowingKit && (
                <section className='grid gap-3 border-b border-slate-200 bg-white p-4' aria-label='Linh kiện đi kèm'>
                    <div className='flex flex-wrap items-center justify-between gap-2'>
                        <h2 className='m-0 text-base font-semibold'>Linh kiện đi kèm</h2>
                        {asset.borrowingKit.canOpenBatch ? (
                            <Link to={`/borrowings/batches/${asset.borrowingKit.batchId}`}>Mở lô và biên bản gốc</Link>
                        ) : (
                            <span className='text-sm text-slate-500'>{asset.borrowingKit.batchCode}</span>
                        )}
                    </div>
                    {asset.borrowingKit.parts.map((part) => (
                        <div
                            key={part.id}
                            className='flex flex-wrap justify-between gap-x-4 gap-y-1 border-t border-slate-100 py-2'
                        >
                            <div className='min-w-0 [overflow-wrap:anywhere]'>
                                <strong>{part.name}</strong>
                                {part.note && <div className='text-sm text-slate-500'>{part.note}</div>}
                            </div>
                            <span className='text-sm'>
                                Nhận {part.received} · Trả {part.returned} ·{' '}
                                <strong>
                                    Còn giữ {part.onHand} {part.unit}
                                </strong>
                            </span>
                        </div>
                    ))}
                    {!asset.borrowingKit.parts.length && (
                        <p className='m-0 text-sm text-slate-500'>Chưa có linh kiện phân cho bộ này.</p>
                    )}
                </section>
            )}
            <section className='asset-profile-identification' aria-labelledby='asset-identification-title'>
                <div className='asset-profile-identity'>
                    <h2 id='asset-identification-title'>Nhận diện máy</h2>
                    <dl className='asset-profile-facts'>
                        <div>
                            <dt>Serial</dt>
                            <dd className='font-mono'>{asset.serial || 'Chưa ghi nhận'}</dd>
                        </div>
                        <div>
                            <dt>Model</dt>
                            <dd>{asset.model || 'Chưa ghi nhận'}</dd>
                        </div>
                        <div>
                            <dt>Nhãn hiệu</dt>
                            <dd>{asset.brand?.name || 'Chưa ghi nhận'}</dd>
                        </div>
                        <div>
                            <dt>Loại máy</dt>
                            <dd>{asset.type || 'Chưa ghi nhận'}</dd>
                        </div>
                        <div>
                            <dt>Nguồn gốc</dt>
                            <dd>{ownershipLabel}</dd>
                        </div>
                        <div>
                            <dt>Định danh QR</dt>
                            <dd>
                                {asset.publicId ? (
                                    <span className='inline-flex min-w-0 items-center gap-1.5'>
                                        <QrCode size={16} className='shrink-0' aria-hidden='true' />
                                        <span className='font-mono [overflow-wrap:anywhere]'>{asset.publicId}</span>
                                    </span>
                                ) : (
                                    'Chưa có mã QR'
                                )}
                            </dd>
                        </div>
                    </dl>
                </div>
                <AssetPhotoGallery
                    key={asset.id}
                    asset={asset}
                    onAddPhoto={canEdit ? () => setIsFormOpen(true) : undefined}
                />
            </section>

            {(hasActiveWork || !sourcesReady(activitySources.filter(({ kind }) => kind !== 'qr-scan'))) && (
                <section className='asset-profile-section' aria-labelledby='asset-active-work-title'>
                    <h2 id='asset-active-work-title'>Việc đang diễn ra</h2>
                    <ProfileQueryNotice sources={activitySources.filter(({ kind }) => kind !== 'qr-scan')} />
                    <div className='asset-profile-rows'>
                        {asset.pendingInstallTransferId&&!hasOpenTransfer&&operates(user,asset.plantId)&&<Button type="primary" style={{minHeight:44}} onClick={()=>navigate('/transfers/'+asset.pendingInstallTransferId+'?asset='+asset.id)}>Xác nhận đã lắp</Button>}
                        {hasOpenTransfer && (
                            <div className='asset-profile-row'>
                                <div>
                                    <h3>Điều chuyển chưa hoàn tất</h3>
                                    <p>
                                        {openTransfer
                                            ? `${openTransfer.fromPlant?.name || 'Cơ sở đi'} → ${openTransfer.toPlant?.name || 'Cơ sở đến'}`
                                            : 'Máy có lệnh điều chuyển đang mở.'}
                                    </p>
                                </div>
                                <div className='asset-profile-row-actions'>
                                    {openTransfer && (
                                        <Tag color='gold'>
                                            {openTransfer.progress?stages[openTransfer.progress.stage]:openTransfer.status === 'approved' ? 'Đã duyệt' : 'Chờ duyệt'}
                                        </Tag>
                                    )}
                                    {openTransfer ? (
                                        <Link to={`/transfers/${openTransfer.id}`}>Mở lệnh</Link>
                                    ) : (
                                        <Button type='link' onClick={() => openTab('transfer')}>
                                            Xem điều chuyển
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                        {loanedOut && (
                            <div className='asset-profile-row'>
                                <div>
                                    <h3>Đang cho đối tác mượn</h3>
                                    <p>
                                        {activeOutboundBorrowing?.partnerName ||
                                            activeOutboundBorrowing?.borrowerName ||
                                            'Nhận lại máy qua lô cho mượn để khôi phục trạng thái và vị trí.'}
                                    </p>
                                </div>
                                {activeOutboundBatchId && canBorrow ? (
                                    <Link to={borrowingActionPath}>Mở lô cho mượn</Link>
                                ) : (
                                    <Button type='link' onClick={() => openTab('borrowing')}>
                                        Xem giao dịch
                                    </Button>
                                )}
                            </div>
                        )}
                        {overdueMaintenance.length > 0 && (
                            <div className='asset-profile-row'>
                                <div>
                                    <h3>{overdueMaintenance.length} phiếu bảo trì quá hạn</h3>
                                    <p>{overdueMaintenance[0].description}</p>
                                </div>
                                <div className='asset-profile-row-actions'>
                                    <Tag color='red'>Quá hạn</Tag>
                                    {overdueMaintenance.length === 1 ? (
                                        <Link
                                            to={`/maintenances?maintenance=${encodeURIComponent(overdueMaintenance[0].id)}`}
                                        >
                                            Mở phiếu
                                        </Link>
                                    ) : (
                                        <Button type='link' onClick={() => openTab('maintenance')}>
                                            Xem bảo trì
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                        {inDisposalFlow && (
                            <div className='asset-profile-row'>
                                <div>
                                    <h3>{status.label}</h3>
                                    <p>{latestDisposalRecord?.reason || latestDisposalRecord?.batch?.reason}</p>
                                </div>
                                <div className='asset-profile-row-actions'>
                                    {latestDisposalRecord?.batch?.code && <Tag>{latestDisposalRecord.batch.code}</Tag>}
                                    {canOpenDisposalBatch ? (
                                        <Link to={`/assets/disposals/${latestDisposalRecord?.batchId}`}>Mở hồ sơ</Link>
                                    ) : (
                                        <Button type='link' onClick={() => openTab('disposal')}>
                                            Xem thanh lý
                                        </Button>
                                    )}
                                </div>
                            </div>
                        )}
                    </div>
                </section>
            )}

            <div className='asset-profile-columns'>
                <section className='asset-profile-section' aria-labelledby='asset-location-title'>
                    <h2 id='asset-location-title'>Vị trí và kiểm kê</h2>
                    {locationMismatch && (
                        <Alert
                            showIcon
                            type='warning'
                            title='Lần quét gần nhất ghi nhận máy ở cơ sở khác'
                            className='mb-3'
                        />
                    )}
                    <dl className='asset-profile-facts asset-profile-facts-single'>
                        <div>
                            <dt>Vị trí quản lý</dt>
                            <dd>
                                {asset.plant?.name || locationMismatch?.officialPlantName || 'Chưa ghi nhận'}
                                <br />
                                {renderArea(asset.area)}
                            </dd>
                        </div>
                        <div>
                            <dt>Vị trí ghi nhận lần cuối</dt>
                            <dd>
                                {lastSeenPlant || (lastSeenAt ? 'Chưa xác định cơ sở' : 'Chưa có ghi nhận GPS')}
                                {lastSeenAt && (
                                    <p className='mt-1 text-xs font-normal text-slate-600'>
                                        GPS khi quét QR · {formatDateTime(lastSeenAt)}
                                        {lastSeen?.scannedByName ? ` · ${lastSeen.scannedByName}` : ''}
                                    </p>
                                )}
                                {typeof lastSeen?.accuracy === 'number' && (
                                    <p className='mt-1 text-xs font-normal text-slate-600'>
                                        Sai số GPS ±{lastSeen.accuracy} m
                                    </p>
                                )}
                                {hasCoordinates && (
                                    <a
                                        className='mt-2 inline-flex items-center gap-1.5 text-sm'
                                        href={`https://www.google.com/maps?q=${lastSeen.lat},${lastSeen.lng}`}
                                        target='_blank'
                                        rel='noreferrer'
                                    >
                                        <MapPin size={15} aria-hidden='true' /> Xem bản đồ
                                    </a>
                                )}
                            </dd>
                        </div>
                    </dl>
                    {locationMismatch && canTransfer && (
                        <Button
                            className='mt-3'
                            size='small'
                            disabled={Boolean(transferDisabledReason)}
                            title={transferDisabledReason}
                            onClick={() => setIsTransferOpen(true)}
                        >
                            Tạo lệnh điều chuyển
                        </Button>
                    )}
                </section>
                <section className='asset-profile-section' aria-labelledby='asset-record-title'>
                    <h2 id='asset-record-title'>Thông tin hồ sơ</h2>
                    <dl className='asset-profile-facts'>
                        <div>
                            <dt>Bảo trì kế tiếp</dt>
                            <dd>
                                {maintenancePastDue ? (
                                    <Tag color='red'>{formatDate(asset.nextMaintenanceDate)} · Đã qua lịch</Tag>
                                ) : (
                                    formatDate(asset.nextMaintenanceDate)
                                )}
                            </dd>
                        </div>
                        <div>
                            <dt>Ngày mua</dt>
                            <dd>{formatDate(asset.purchaseDate)}</dd>
                        </div>
                        <div>
                            <dt>Giá trị</dt>
                            <dd>{formatMoney(asset.purchasePrice)}</dd>
                        </div>
                        <div>
                            <dt>Ngày nhập hệ thống</dt>
                            <dd>{formatDate(asset.createdAt)}</dd>
                        </div>
                        {asset.note && (
                            <div className='col-span-full'>
                                <dt>Ghi chú</dt>
                                <dd className='whitespace-pre-wrap'>{asset.note}</dd>
                            </div>
                        )}
                    </dl>
                </section>
            </div>

            <section className='asset-profile-section' aria-labelledby='asset-recent-title'>
                <div className='flex flex-wrap items-center justify-between gap-2'>
                    <h2 id='asset-recent-title'>Hoạt động gần đây</h2>
                    {historyItems.length > 0 && (
                        <Button
                            type='link'
                            onClick={() => {
                                setHistoryFilter('all');
                                openTab('history');
                            }}
                        >
                            Xem lịch sử
                        </Button>
                    )}
                </div>
                {historyItems.length ? (
                    <ul className='asset-profile-rows m-0 list-none p-0'>
                        {historyItems.slice(0, 3).map((item) => (
                            <li className='asset-profile-row' key={item.key}>
                                <div>
                                    <h3>{item.href ? <Link to={item.href}>{item.title}</Link> : item.title}</h3>
                                    {item.description && <p>{item.description}</p>}
                                </div>
                                <time dateTime={item.date} className='text-xs text-slate-600'>
                                    {formatDate(item.date)}
                                </time>
                            </li>
                        ))}
                    </ul>
                ) : sourcesReady(activitySources) ? (
                    <p className='mb-0 text-sm text-slate-600'>Chưa có hoạt động được ghi nhận.</p>
                ) : null}
                <ProfileQueryNotice sources={activitySources.filter(({ kind }) => kind === 'qr-scan')} />
            </section>

            <section className='asset-profile-section' aria-labelledby='asset-specs-title'>
                <h2 id='asset-specs-title'>Thông số kỹ thuật</h2>
                {asset.specifications && Object.keys(asset.specifications).length ? (
                    <dl className='asset-profile-facts asset-profile-specs'>
                        {Object.entries(asset.specifications).map(([key, value]) => (
                            <div key={key}>
                                <dt>{key}</dt>
                                <dd>{String(value)}</dd>
                            </div>
                        ))}
                    </dl>
                ) : (
                    <p className='mb-0 text-sm text-slate-600'>Chưa có thông số kỹ thuật.</p>
                )}
            </section>
        </div>
    );

    const maintenanceContent = (
        <Card variant='outlined' title='Lịch sử bảo trì' extra={<Tag>{maintenances.length} lần</Tag>}>
            {maintenances.length ? (
                <div className='divide-y divide-slate-100'>
                    {maintenances.map((item: Maintenance) => (
                        <div
                            key={item.id}
                            className='flex flex-col gap-3 py-4 md:flex-row md:items-start md:justify-between'
                        >
                            <div className='flex flex-col gap-1'>
                                <div className='flex flex-wrap items-center gap-2'>
                                    <Text strong>{item.description || item.type}</Text>
                                    <Tag
                                        color={
                                            item.status === 'completed'
                                                ? 'green'
                                                : item.status === 'overdue'
                                                  ? 'red'
                                                  : 'gold'
                                        }
                                    >
                                        {MAINT_LABEL[item.status || 'pending'] || item.status}
                                    </Tag>
                                </div>
                                {item.technician ? (
                                    <Text type='secondary'>Kỹ thuật viên: {item.technician}</Text>
                                ) : null}
                                {item.cost ? <Text strong>{formatMoney(item.cost)}</Text> : null}
                                {item.note ? <Text type='secondary'>{item.note}</Text> : null}
                            </div>
                            <div className='text-left md:text-right'>
                                <Text strong>{formatDate(item.startDate)}</Text>
                                {item.endDate ? (
                                    <div>
                                        <Text type='secondary'>→ {formatDate(item.endDate)}</Text>
                                    </div>
                                ) : null}
                            </div>
                        </div>
                    ))}
                </div>
            ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa có lịch sử bảo trì' />
            )}
        </Card>
    );

    const borrowingContent = (
        <Card
            variant='outlined'
            title='Lịch sử giao dịch'
            extra={
                canManage ? (
                    <Button
                        size='small'
                        icon={<RollbackOutlined />}
                        disabled={!loanedOut && Boolean(operationDisabledReason)}
                        onClick={() => navigate(borrowingActionPath)}
                    >
                        {loanedOut ? 'Mở lô cho mượn' : 'Tạo giao dịch'}
                    </Button>
                ) : null
            }
        >
            {borrowings.length ? (
                <div className='divide-y divide-slate-100'>
                    {borrowings.map((item: Borrowing) => (
                        <button
                            key={item.id}
                            type='button'
                            className='flex w-full cursor-pointer flex-col gap-3 py-4 text-left transition-colors hover:bg-slate-50 md:flex-row md:items-start md:justify-between'
                            onClick={() =>
                                navigate(
                                    item.direction === BorrowingDirection.OUTBOUND && (item.batchId || item.batch?.id)
                                        ? `/borrowings/outbound/${item.batchId || item.batch?.id}`
                                        : `/borrowings/${item.id}`
                                )
                            }
                        >
                            <div className='flex flex-col gap-1 px-1'>
                                <div className='flex flex-wrap items-center gap-2'>
                                    <Text strong>{item.borrowerName || item.partnerName || '-'}</Text>
                                    <TransactionTypeBadge type={item.type} direction={item.direction} />
                                    <TransactionStatusBadge status={item.status} direction={item.direction} />
                                </div>
                                {item.purpose ? <Text type='secondary'>{item.purpose}</Text> : null}
                                {item.location ? <Text type='secondary'>Vị trí: {item.location}</Text> : null}
                            </div>
                            <div className='px-1 text-left md:text-right'>
                                <Text strong>{formatDate(item.borrowTime)}</Text>
                                {item.returnTime ? (
                                    <div>
                                        <Text type='secondary'>→ {formatDate(item.returnTime)}</Text>
                                    </div>
                                ) : null}
                            </div>
                        </button>
                    ))}
                </div>
            ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa có giao dịch nào' />
            )}
        </Card>
    );

    const qrScanLogs = qrScanLogResponse?.data ?? [];
    const qrScanContent = (
        <Card variant='outlined' title='Lịch sử quét QR' extra={<Tag>{qrScanLogs.length} gần nhất</Tag>}>
            {qrScanLogs.length ? (
                <div className='divide-y divide-slate-100'>
                    {qrScanLogs.map((log) => {
                        const result = QR_SCAN_RESULT_LABEL[log.result] ?? { label: log.result, color: 'default' };
                        return (
                            <div
                                key={log.id}
                                className='flex flex-col gap-2 py-3 md:flex-row md:items-start md:justify-between'
                            >
                                <div className='min-w-0'>
                                    <div className='flex flex-wrap items-center gap-2'>
                                        <Text strong>{QR_SCAN_ACTION_LABEL[log.action] ?? log.action}</Text>
                                        <Tag color={result.color} className='!m-0'>
                                            {result.label}
                                        </Tag>
                                        {log.publicId ? <Tag className='!m-0 font-mono'>{log.publicId}</Tag> : null}
                                    </div>
                                    <div className='mt-1 text-xs text-slate-500'>
                                        {log.actor?.name || log.actor?.email || log.actorRole || 'Không rõ người quét'}
                                        {log.source ? ` · ${log.source}` : ''}
                                    </div>
                                </div>
                                <Text type='secondary' className='shrink-0 text-xs'>
                                    {formatDateTime(log.createdAt)}
                                </Text>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa có lịch sử quét QR' />
            )}
        </Card>
    );

    const disposalContent = (
        <Card variant='outlined' title='Hồ sơ thanh lý' extra={<Tag>{disposalRecords.length} bản ghi</Tag>}>
            {disposalRecords.length ? (
                <div className='divide-y divide-slate-100'>
                    {disposalRecords.map((item) => {
                        const itemStatus = DISPOSAL_ITEM_STATUS_LABEL[item.status] ?? {
                            label: item.status,
                            color: 'default',
                        };
                        const batchStatus = item.batch
                            ? (DISPOSAL_BATCH_STATUS_LABEL[item.batch.status] ?? {
                                  label: item.batch.status,
                                  color: 'default',
                              })
                            : undefined;

                        return (
                            <div key={item.id} className='asset-detail-disposal-record py-4'>
                                <div className='flex flex-col gap-3 md:flex-row md:items-start md:justify-between'>
                                    <div className='min-w-0 space-y-2'>
                                        <div className='flex flex-wrap items-center gap-2'>
                                            <Text strong>{item.batch?.code || item.batchId}</Text>
                                            <Tag color={itemStatus.color} className='!m-0'>
                                                {itemStatus.label}
                                            </Tag>
                                            {batchStatus ? (
                                                <Tag color={batchStatus.color} className='!m-0'>
                                                    {batchStatus.label}
                                                </Tag>
                                            ) : null}
                                            <Tag className='!m-0'>
                                                {DISPOSAL_SOURCE_LABEL[item.sourceType] || item.sourceType}
                                            </Tag>
                                        </div>
                                        <div className='grid gap-2 text-sm text-slate-600 sm:grid-cols-2'>
                                            <span>
                                                Tình trạng:{' '}
                                                <strong>
                                                    {DISPOSAL_CONDITION_LABEL[item.condition || 'unknown'] || '-'}
                                                </strong>
                                            </span>
                                            <span>
                                                Đề xuất:{' '}
                                                <strong>
                                                    {DISPOSAL_ACTION_LABEL[item.suggestedAction || 'unknown'] || '-'}
                                                </strong>
                                            </span>
                                            <span>Giá ước tính: {formatMoney(item.estimatedValue)}</span>
                                            <span>Giá chốt: {formatMoney(item.finalValue)}</span>
                                            <span>Người rà soát: {item.checkedByName || '-'}</span>
                                            <span>Ngày rà soát: {formatDateTime(item.checkedAt)}</span>
                                        </div>
                                        {item.reason || item.batch?.reason ? (
                                            <div className='text-sm text-slate-600'>
                                                <strong>Lý do:</strong> {item.reason || item.batch?.reason}
                                            </div>
                                        ) : null}
                                        {item.note ? <div className='text-sm text-slate-500'>{item.note}</div> : null}
                                    </div>
                                    <div className='flex shrink-0 flex-col gap-2 md:items-end'>
                                        {item.publicId ? (
                                            <Tag icon={<QrcodeOutlined />} className='!m-0 w-fit font-mono'>
                                                {item.publicId}
                                            </Tag>
                                        ) : null}
                                        <Text type='secondary' className='text-xs'>
                                            {formatDateTime(getDisposalRecordDate(item))}
                                        </Text>
                                        {item.batchId ? (
                                            <Button
                                                size='small'
                                                icon={<FileDoneOutlined />}
                                                onClick={() => navigate(`/assets/disposals/${item.batchId}`)}
                                            >
                                                Mở hồ sơ
                                            </Button>
                                        ) : null}
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            ) : (
                <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description='Chưa có hồ sơ thanh lý' />
            )}
        </Card>
    );

    const historyContent = (
        <section className='asset-profile-section' aria-labelledby='asset-history-title'>
            <div className='mb-4 flex flex-wrap items-center justify-between gap-3'>
                <h2 id='asset-history-title'>Lịch sử hoạt động</h2>
                <Select<HistoryFilter>
                    aria-label='Lọc lịch sử hoạt động'
                    virtual={false}
                    value={historyFilter}
                    onChange={setHistoryFilter}
                    options={historyOptions.map((option) => ({ ...option }))}
                    className='w-48 max-w-full'
                />
            </div>
            <ProfileQueryNotice sources={historySources} />
            {selectedHistory.length ? (
                <Timeline
                    items={selectedHistory.map((item) => ({
                        key: item.key,
                        color: item.color,
                        children: (
                            <div className='min-w-0 pb-2 [overflow-wrap:anywhere]'>
                                <Text type='secondary' className='text-xs'>
                                    {formatDateTime(item.date)}
                                </Text>
                                <div className='mt-1 font-semibold text-slate-900'>
                                    {item.href ? (
                                        <Link to={item.href}>
                                            {item.title}{' '}
                                            <ChevronRight size={14} className='inline' aria-hidden='true' />
                                        </Link>
                                    ) : (
                                        item.title
                                    )}
                                </div>
                                {item.description && <div className='text-sm text-slate-600'>{item.description}</div>}
                                {item.meta && <div className='mt-1 text-xs text-slate-600'>{item.meta}</div>}
                            </div>
                        ),
                    }))}
                />
            ) : sourcesReady(historySources) ? (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={historyFilter === 'all' ? 'Chưa có lịch sử' : 'Chưa có hoạt động thuộc nhóm này'}
                />
            ) : null}
        </section>
    );

    return (
        <div className='asset-detail-page flex w-full max-w-full flex-col gap-6 overflow-hidden'>
            <header className='asset-profile-header'>
                <div className='asset-profile-nav'>
                    <Button type='text' icon={<ArrowLeftOutlined />} onClick={() => navigate('/assets')}>
                        Danh sách máy
                    </Button>
                    <div className='hidden sm:block'>
                        <AppBreadcrumb />
                    </div>
                </div>
                <div className='asset-profile-heading'>
                    <div className='min-w-0'>
                        <Title level={3} className='asset-profile-title'>
                            {asset.name}
                        </Title>
                        <div className='asset-profile-meta'>
                            <Text
                                code
                                copyable={
                                    asset.machineCode
                                        ? { text: asset.machineCode, tooltips: ['Sao chép mã máy', 'Đã sao chép'] }
                                        : false
                                }
                            >
                                {asset.machineCode || 'Chưa có mã máy'}
                            </Text>
                            {asset.legacyTagNumber && (
                                <Tag className='max-w-full [overflow-wrap:anywhere] whitespace-normal'>
                                    Thẻ cũ: {asset.legacyTagNumber}
                                </Tag>
                            )}
                            <Tag color={status.color}>{status.label}</Tag>
                        </div>
                        <p className='asset-profile-header-location'>
                            <MapPin size={16} className='shrink-0' aria-hidden='true' />
                            <span>
                                {asset.plant?.name || 'Chưa ghi nhận cơ sở'}
                                {asset.area ? ` · ${asset.area}` : ''}
                            </span>
                        </p>
                    </div>
                    <div className='asset-profile-actions'>
                        {canEdit && (
                            <Button type='primary' icon={<EditOutlined />} onClick={() => setIsFormOpen(true)}>
                                Chỉnh sửa
                            </Button>
                        )}
                        {actionItems.length > 0 && (
                            <Dropdown
                                trigger={['click']}
                                placement='bottomRight'
                                menu={{
                                    items: actionItems,
                                    onClick: ({ key }) => {
                                        if (key === 'maintenance') setIsMaintenanceOpen(true);
                                        if (key === 'transfer') setIsTransferOpen(true);
                                        if (key === 'borrowing') navigate(borrowingActionPath);
                                        if (key === 'status') {
                                            setStatusError(undefined);
                                            setStatusDraft(asset.status);
                                        }
                                    },
                                }}
                            >
                                <Button
                                    aria-label='Thao tác máy'
                                    title='Thao tác máy'
                                    icon={<MoreHorizontal size={19} aria-hidden='true' />}
                                />
                            </Dropdown>
                        )}
                    </div>
                </div>
            </header>

            <div ref={tabsStart} className='min-w-0 scroll-mt-20'>
                <Tabs
                    className='asset-detail-tabs'
                    activeKey={tab}
                    onChange={setTab}
                    destroyOnHidden
                    items={[
                        { key: 'overview', label: 'Tổng quan', children: overviewContent },
                        {
                            key: 'maintenance',
                            label: tabLabel('Bảo trì', maintenanceQuery, maintenances.length),
                            children: maintenanceQuery.data ? (
                                maintenanceContent
                            ) : (
                                <ProfileQueryNotice
                                    sources={activitySources.filter(({ kind }) => kind === 'maintenance')}
                                />
                            ),
                        },
                        {
                            key: 'transfer',
                            label: tabLabel('Điều chuyển', transferQuery, transfers.length),
                            children: transferQuery.data ? (
                                <TransferHistorySection
                                    transfers={transfers}
                                    loading={
                                        createTransferMutation.isPending ||
                                        approveTransferMutation.isPending ||
                                        completeTransferMutation.isPending
                                    }
                                    approvingTransferId={approvingId}
                                    completingTransferId={completingId}
                                    onView={(transfer) => navigate(`/transfers/${transfer.id}?asset=${asset.id}`)}
                                    onCreate={
                                        canTransfer && !transferDisabledReason
                                            ? () => setIsTransferOpen(true)
                                            : undefined
                                    }
                                    onApprove={canManage ? handleApprove : undefined}
                                    onComplete={canManage ? setHandoverTransfer : undefined}
                                />
                            ) : (
                                <ProfileQueryNotice
                                    sources={activitySources.filter(({ kind }) => kind === 'transfer')}
                                />
                            ),
                        },
                        {
                            key: 'borrowing',
                            label: tabLabel('Giao dịch', borrowingQuery, borrowings.length),
                            children: borrowingQuery.data ? (
                                borrowingContent
                            ) : (
                                <ProfileQueryNotice
                                    sources={activitySources.filter(({ kind }) => kind === 'borrowing')}
                                />
                            ),
                        },
                        {
                            key: 'disposal',
                            label: `Thanh lý (${disposalRecords.length})`,
                            children: disposalContent,
                        },
                        ...(canViewQrLog
                            ? [
                                  {
                                      key: 'qr-scan',
                                      label: tabLabel('QR', qrQuery, qrScanLogs.length),
                                      children: qrQuery.data ? (
                                          qrScanContent
                                      ) : (
                                          <ProfileQueryNotice
                                              sources={activitySources.filter(({ kind }) => kind === 'qr-scan')}
                                          />
                                      ),
                                  },
                              ]
                            : []),
                        {
                            key: 'history',
                            label: (
                                <span className='inline-flex items-center gap-1.5'>
                                    <HistoryOutlined />
                                    Lịch sử
                                </span>
                            ),
                            children: historyContent,
                        },
                    ]}
                />
            </div>

            <Modal
                title='Cập nhật trạng thái máy'
                open={canChangeStatus && statusDraft !== undefined}
                okText='Lưu trạng thái'
                cancelText='Hủy'
                confirmLoading={statusMutation.isPending}
                okButtonProps={{ disabled: statusDraft === asset.status }}
                mask={{ closable: !statusMutation.isPending }}
                closable={!statusMutation.isPending}
                keyboard={!statusMutation.isPending}
                cancelButtonProps={{ disabled: statusMutation.isPending }}
                onCancel={() => {
                    if (!statusMutation.isPending) setStatusDraft(undefined);
                }}
                onOk={handleStatusChange}
            >
                <Select<AssetStatus>
                    aria-label='Trạng thái máy'
                    virtual={false}
                    className='w-full'
                    value={statusDraft}
                    options={statusOptions}
                    onChange={setStatusDraft}
                    disabled={statusMutation.isPending}
                />
                {statusError && <Alert type='error' showIcon title={statusError} className='mt-3' />}
            </Modal>

            {isFormOpen ? (
                <LazyBoundary mode='overlay'>
                    <AssetFormModal
                        open
                        onClose={() => setIsFormOpen(false)}
                        initialValues={asset}
                        onSubmit={handleUpdate}
                        plants={plants}
                        brands={brands}
                    />
                </LazyBoundary>
            ) : null}

            {isTransferOpen ? (
                <LazyBoundary mode='overlay'>
                    <TransferModal
                        open
                        asset={asset}
                        plants={plants}
                        submitting={createTransferMutation.isPending}
                        onClose={() => setIsTransferOpen(false)}
                        onSubmit={handleCreateTransfer}
                    />
                </LazyBoundary>
            ) : null}

            {isMaintenanceOpen ? (
                <LazyBoundary mode='overlay'>
                    <MaintenanceFormModal
                        open
                        assets={[asset]}
                        initialAssetId={asset.id}
                        submitting={createMaintenanceMutation.isPending}
                        onClose={() => setIsMaintenanceOpen(false)}
                        onSubmit={handleCreateMaintenance}
                    />
                </LazyBoundary>
            ) : null}

            {handoverTransfer ? (
                <LazyBoundary mode='overlay'>
                    <HandoverModal
                        open
                        assetName={getTransferAssetLabel(handoverTransfer)}
                        kits={handoverTransfer.sourceSnapshots}
                        submitting={completeTransferMutation.isPending}
                        onClose={() => setHandoverTransfer(null)}
                        onSubmit={handleHandover}
                    />
                </LazyBoundary>
            ) : null}
        </div>
    );
};

export default function AssetDetail() {
    const { id = '' } = useParams();
    return <AssetDetailProfile key={id} id={id} />;
}
