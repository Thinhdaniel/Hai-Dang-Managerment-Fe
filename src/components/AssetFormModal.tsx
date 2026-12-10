import React, { useEffect, useMemo } from 'react';
import { App, Button, Card, DatePicker, Form, Input, InputNumber, Modal, Select, Tooltip, Typography } from 'antd';
import {
    AppstoreOutlined,
    EnvironmentOutlined,
    FileTextOutlined,
    NumberOutlined,
    ThunderboltOutlined,
    ToolOutlined,
} from '@ant-design/icons';
import dayjs from 'dayjs';
import { ASSET_OWNERSHIP_OPTIONS } from '../core/constants';
import { assetService } from '../core/services/asset.service';
import { AssetOwnershipType, AssetStatus } from '../core/types';
import type { Asset, Brand, Plant } from '../core/types';
import CloudinaryImagesField from './shared/CloudinaryImagesField';

const { Text } = Typography;

type AssetFormValues = {
    name: string;
    machineCode?: string;
    legacyTagNumber?: string;
    typeCode?: string;
    serial?: string;
    type: string;
    model: string;
    brandId: string;
    plantId: string;
    area?: string;
    status: AssetStatus;
    ownershipType: AssetOwnershipType;
    purchaseDate?: ReturnType<typeof dayjs>;
    purchasePrice?: number;
    specificationsText?: string;
    note?: string;
    verificationImages?: string[];
};

interface AssetFormModalProps {
    open: boolean;
    onClose: () => void;
    initialValues?: Asset | null;
    onSubmit: (values: Omit<Asset, 'id' | 'createdAt' | 'updatedAt'> & { typeCode?: string }) => Promise<void>;
    plants: Plant[];
    brands: Brand[];
}

const statusOptions: { value: AssetStatus; label: string }[] = [
    { value: AssetStatus.ACTIVE, label: 'Đang hoạt động' },
    { value: AssetStatus.MAINTENANCE, label: 'Đang bảo trì' },
    { value: AssetStatus.BROKEN, label: 'Lỗi / hỏng' },
    { value: AssetStatus.BORROWING, label: 'Đang mượn' },
    { value: AssetStatus.STORAGE, label: 'Tồn kho' },
    { value: AssetStatus.RETURNED_TO_PARTNER, label: 'Đã trả đối tác' },
];

const SectionTitle = ({ icon, title, description }: { icon: React.ReactNode; title: string; description: string }) => (
    <div className='mb-4 flex items-start gap-3'>
        <div className='flex h-9 w-9 items-center justify-center rounded-xl bg-slate-900 text-white'>{icon}</div>
        <div>
            <div className='text-sm font-bold tracking-wide text-slate-900 uppercase'>{title}</div>
            <Text type='secondary' className='text-xs'>
                {description}
            </Text>
        </div>
    </div>
);

const AssetFormModal: React.FC<AssetFormModalProps> = ({ open, onClose, initialValues, onSubmit, plants, brands }) => {
    const [form] = Form.useForm<AssetFormValues>();
    const { message } = App.useApp();
    const [submitting, setSubmitting] = React.useState(false);
    const [suggesting, setSuggesting] = React.useState(false);
    const [typeCodeIsNew, setTypeCodeIsNew] = React.useState(false);
    const [showTypeCode, setShowTypeCode] = React.useState(false);
    const isEditing = Boolean(initialValues);

    useEffect(() => {
        if (!open) return;
        setTypeCodeIsNew(false);
        setShowTypeCode(false);

        if (!initialValues) {
            form.resetFields();
            form.setFieldsValue({ status: AssetStatus.ACTIVE, ownershipType: AssetOwnershipType.OWNED });
            return;
        }

        form.setFieldsValue({
            name: initialValues.name,
            machineCode: initialValues.machineCode,
            legacyTagNumber: initialValues.legacyTagNumber,
            serial: initialValues.serial,
            type: initialValues.type,
            model: initialValues.model || initialValues.type,
            brandId: initialValues.brandId,
            plantId: initialValues.plantId,
            area: initialValues.area,
            status: initialValues.status,
            ownershipType: initialValues.ownershipType ?? AssetOwnershipType.OWNED,
            purchaseDate: initialValues.purchaseDate ? dayjs(initialValues.purchaseDate) : undefined,
            purchasePrice: initialValues.purchasePrice,
            specificationsText:
                initialValues.specifications && Object.keys(initialValues.specifications).length > 0
                    ? JSON.stringify(initialValues.specifications, null, 2)
                    : undefined,
            note: initialValues.note,
            verificationImages: initialValues.verificationImages ?? [],
        });
    }, [open, initialValues, form]);

    const brandOptions = useMemo(() => brands.map((brand) => ({ label: brand.name, value: brand.id })), [brands]);

    const plantOptions = useMemo(
        () =>
            plants.map((plant) => ({
                label: plant.code ? `${plant.name} (${plant.code})` : plant.name,
                value: plant.id,
            })),
        [plants]
    );

    const handleSuggestCode = async () => {
        const type = form.getFieldValue('type')?.trim();
        const brandId = form.getFieldValue('brandId');
        const ownershipType = form.getFieldValue('ownershipType');
        const typeCode = form.getFieldValue('typeCode')?.trim();

        if (!type || !brandId) {
            message.warning('Nhập "Loại máy" và chọn "Nhãn hiệu" trước khi đề xuất mã');
            return;
        }

        try {
            setSuggesting(true);
            const result = await assetService.suggestCode({ type, brandId, ownershipType, typeCode });
            form.setFieldsValue({ machineCode: result.code, typeCode: result.typeCode });
            setTypeCodeIsNew(result.typeCodeIsNew);
            setShowTypeCode(true);
            message.success(`Đã đề xuất mã: ${result.code}`);
        } finally {
            setSuggesting(false);
        }
    };

    const handleSubmit = async () => {
        try {
            const values = await form.validateFields();
            setSubmitting(true);

            let specifications: Record<string, string | number> | undefined;
            if (values.specificationsText?.trim()) {
                try {
                    specifications = JSON.parse(values.specificationsText);
                } catch {
                    form.setFields([
                        {
                            name: 'specificationsText',
                            errors: ['Thông số kỹ thuật phải là JSON hợp lệ'],
                        },
                    ]);
                    return;
                }
            }

            await onSubmit({
                name: values.name.trim(),
                machineCode: values.machineCode?.trim() || '',
                legacyTagNumber: values.legacyTagNumber?.trim() ?? '',
                typeCode: values.typeCode?.trim() || undefined,
                serial: values.serial?.trim(),
                type: values.type.trim(),
                model: values.model.trim(),
                brandId: values.brandId,
                plantId: values.plantId,
                area: values.area?.trim(),
                status: values.status,
                ownershipType: values.ownershipType,
                purchaseDate: values.purchaseDate ? values.purchaseDate.format('YYYY-MM-DD') : undefined,
                purchasePrice: values.purchasePrice,
                specifications,
                note: values.note?.trim(),
                verificationImages: values.verificationImages?.length ? values.verificationImages : undefined,
            } as Omit<Asset, 'id' | 'createdAt' | 'updatedAt'> & { typeCode?: string });

            message.success(isEditing ? 'Đã cập nhật thông tin máy' : 'Đã thêm máy mới');
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            open={open}
            title={
                <div className='flex items-center gap-3'>
                    <div className='flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-600 text-white'>
                        <AppstoreOutlined />
                    </div>
                    <div>
                        <div className='text-lg font-bold text-slate-900'>
                            {isEditing ? 'Chỉnh sửa thông tin máy' : 'Thêm máy mới'}
                        </div>
                        <Text type='secondary' className='text-sm'>
                            Quản lý định danh, vị trí, trạng thái và thông số kỹ thuật của máy.
                        </Text>
                    </div>
                </div>
            }
            onOk={handleSubmit}
            onCancel={onClose}
            confirmLoading={submitting}
            width={920}
            okText={isEditing ? 'Cập nhật máy' : 'Tạo máy'}
            cancelText='Hủy'
            mask={{ closable: false }}
            destroyOnHidden
        >
            <Form
                form={form}
                layout='vertical'
                size='large'
                variant='outlined'
                requiredMark='optional'
                scrollToFirstError={{ focus: true }}
                clearOnDestroy
                initialValues={{ status: AssetStatus.ACTIVE, ownershipType: AssetOwnershipType.OWNED }}
                validateTrigger='onBlur'
                className='mt-6'
            >
                <div className='grid grid-cols-1 gap-4'>
                    <Card variant='outlined'>
                        <SectionTitle
                            icon={<NumberOutlined />}
                            title='Định danh máy'
                            description='Các mã nhận diện cần nhất quán với hồ sơ và tem máy ngoài thực tế.'
                        />
                        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                            <Form.Item
                                name='name'
                                label='Tên máy'
                                rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập tên máy' }]}
                            >
                                <Input allowClear placeholder='Ví dụ: Máy may 1 kim điện tử Juki' />
                            </Form.Item>
                            <div>
                                <Form.Item
                                    name='machineCode'
                                    label='Mã máy'
                                    rules={
                                        isEditing
                                            ? [{ required: true, whitespace: true, message: 'Vui lòng nhập mã máy' }]
                                            : []
                                    }
                                    extra={isEditing ? undefined : 'Để trống để hệ thống tự sinh, hoặc bấm Đề xuất mã'}
                                    className='!mb-2'
                                >
                                    <Input
                                        allowClear
                                        placeholder='VD: 1K-HIKARI-HD-001 (hoặc để trống)'
                                        addonAfter={
                                            <Tooltip title='Đề xuất mã theo Loại - Nhãn - Nguồn - STT'>
                                                <Button
                                                    type='text'
                                                    size='small'
                                                    icon={<ThunderboltOutlined />}
                                                    loading={suggesting}
                                                    onClick={handleSuggestCode}
                                                    className='!px-1'
                                                >
                                                    Đề xuất
                                                </Button>
                                            </Tooltip>
                                        }
                                    />
                                </Form.Item>
                                {showTypeCode ? (
                                    <Form.Item
                                        name='typeCode'
                                        label='Mã viết tắt loại máy'
                                        extra={
                                            typeCodeIsNew
                                                ? 'Loại máy này chưa có mã — sửa nếu cần rồi bấm "Đề xuất" lại; mã sẽ được ghi nhớ.'
                                                : 'Đang dùng mã đã lưu cho loại này. Sửa rồi bấm "Đề xuất" lại để cập nhật mã.'
                                        }
                                        className='!mb-0'
                                    >
                                        <Input allowClear placeholder='VD: VS4C' />
                                    </Form.Item>
                                ) : null}
                            </div>
                            <Form.Item name='serial' label='Số serial'>
                                <Input allowClear placeholder='Ví dụ: DDL-8000A-2024' />
                            </Form.Item>
                            <Form.Item name='legacyTagNumber' label='Số thẻ treo cũ'>
                                <Input allowClear maxLength={64} placeholder='Ví dụ: 227 hoặc 0227' />
                            </Form.Item>
                            <Form.Item
                                name='brandId'
                                label='Nhãn hiệu'
                                rules={[{ required: true, message: 'Vui lòng chọn nhãn hiệu' }]}
                            >
                                <Select
                                    allowClear
                                    showSearch={{ optionFilterProp: 'label' }}
                                    options={brandOptions}
                                    placeholder='Chọn nhãn hiệu'
                                />
                            </Form.Item>
                            <Form.Item
                                name='verificationImages'
                                label='Ảnh xác thực máy'
                                className='md:col-span-2'
                                extra='Chụp toàn thân máy + điểm đặc trưng (tem hãng, vết riêng). Máy KHÔNG có serial bắt buộc chụp — đây là căn cứ nhận diện khi mất tem QR.'
                                dependencies={['serial']}
                                rules={[
                                    {
                                        validator: async (_, value: string[] | undefined) => {
                                            const serial = form.getFieldValue('serial')?.trim();
                                            // Chỉ ép khi tạo mới — sửa máy cũ không bị chặn vì thiếu ảnh
                                            if (!isEditing && !serial && !value?.length) {
                                                throw new Error(
                                                    'Máy không có số serial — cần ít nhất 1 ảnh xác thực để truy xuất khi mất tem'
                                                );
                                            }
                                        },
                                    },
                                ]}
                            >
                                <CloudinaryImagesField
                                    folder='asset-verification'
                                    max={3}
                                    emptyHint='Chụp/tải tối đa 3 ảnh'
                                />
                            </Form.Item>
                        </div>
                    </Card>

                    <Card variant='outlined'>
                        <SectionTitle
                            icon={<ToolOutlined />}
                            title='Phân loại và model'
                            description='Dùng để lọc, thống kê và lập kế hoạch bảo trì theo nhóm máy.'
                        />
                        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                            <Form.Item
                                name='type'
                                label='Loại máy'
                                rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập loại máy' }]}
                            >
                                <Input allowClear placeholder='Ví dụ: Máy may 1 kim' />
                            </Form.Item>
                            <Form.Item
                                name='model'
                                label='Model'
                                rules={[{ required: true, whitespace: true, message: 'Vui lòng nhập model máy' }]}
                            >
                                <Input allowClear placeholder='Ví dụ: Juki DDL-8000A' />
                            </Form.Item>
                        </div>
                    </Card>

                    <Card variant='outlined'>
                        <SectionTitle
                            icon={<EnvironmentOutlined />}
                            title='Vị trí và trạng thái'
                            description='Cơ sở lấy từ dữ liệu hệ thống; không cố định trong giao diện.'
                        />
                        <div className='grid grid-cols-1 gap-4 md:grid-cols-4'>
                            <Form.Item
                                name='plantId'
                                label='Cơ sở'
                                rules={[{ required: true, message: 'Vui lòng chọn cơ sở' }]}
                            >
                                <Select
                                    allowClear
                                    showSearch={{ optionFilterProp: 'label' }}
                                    options={plantOptions}
                                    placeholder='Chọn cơ sở'
                                />
                            </Form.Item>
                            <Form.Item name='area' label='Khu vực / xưởng'>
                                <Input allowClear placeholder='Ví dụ: Xưởng May 1 - Chuyền 02' />
                            </Form.Item>
                            <Form.Item
                                name='status'
                                label='Trạng thái'
                                rules={[{ required: true, message: 'Vui lòng chọn trạng thái' }]}
                            >
                                <Select options={statusOptions} placeholder='Chọn trạng thái' />
                            </Form.Item>
                            <Form.Item
                                name='ownershipType'
                                label='Nguồn gốc máy'
                                rules={[{ required: true, message: 'Vui lòng chọn nguồn gốc máy' }]}
                            >
                                <Select options={ASSET_OWNERSHIP_OPTIONS} placeholder='Chọn nguồn gốc' />
                            </Form.Item>
                        </div>
                    </Card>

                    <Card variant='outlined'>
                        <SectionTitle
                            icon={<FileTextOutlined />}
                            title='Tài sản và thông số'
                            description='Bổ sung ngày mua, giá trị, thông số JSON và ghi chú vận hành nếu có.'
                        />
                        <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                            <Form.Item name='purchaseDate' label='Ngày nhập / mua'>
                                <DatePicker className='w-full' format='DD/MM/YYYY' placeholder='Chọn ngày' />
                            </Form.Item>
                            <Form.Item name='purchasePrice' label='Giá trị (VNĐ)'>
                                <InputNumber<number>
                                    className='w-full'
                                    min={0}
                                    placeholder='Nhập giá trị'
                                    formatter={(value) => `${value ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                                    parser={(value) => Number(String(value ?? '').replace(/,/g, ''))}
                                    suffix='đ'
                                />
                            </Form.Item>
                            <Form.Item
                                name='specificationsText'
                                label='Thông số kỹ thuật (JSON)'
                                tooltip='Ví dụ: {"tocDo": "5000 mũi/phút", "congSuat": 15}'
                                className='md:col-span-2'
                            >
                                <Input.TextArea
                                    rows={5}
                                    placeholder='{"tocDo": "5000 mũi/phút", "congSuat": 15}'
                                    autoSize={{ minRows: 4, maxRows: 8 }}
                                />
                            </Form.Item>
                            <Form.Item name='note' label='Ghi chú' className='md:col-span-2'>
                                <Input.TextArea
                                    rows={4}
                                    placeholder='Nhập các thông tin cần lưu ý thêm về máy...'
                                    autoSize={{ minRows: 3, maxRows: 6 }}
                                />
                            </Form.Item>
                        </div>
                    </Card>
                </div>
            </Form>
        </Modal>
    );
};

export default AssetFormModal;
