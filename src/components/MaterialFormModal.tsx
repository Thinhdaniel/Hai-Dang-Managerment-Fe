import React, { useEffect, useMemo, useState } from 'react';
import { App, Form, Input, InputNumber, Modal, Select, Switch } from 'antd';
import { DatabaseOutlined } from '@ant-design/icons';
import { issuePolicyOptions, type IssuePolicy, type Material, type MaterialPayload } from '../core/services/material.service';

type MaterialFormValues = {
    name: string;
    code: string;
    category?: string;
    unit: string;
    minStockLevel?: number;
    description?: string;
    isActive?: boolean;
    issuePolicy: IssuePolicy;
    usePack: boolean;
    packUnit?: string;
    packSize?: number;
    reuseTrackingMode?: 'none' | 'quantity' | 'serialized';
    defaultReturnDays?: number;
    conditionCheckRequired?: boolean;
};

type MaterialFormModalProps = {
    open: boolean;
    onClose: () => void;
    onSubmit: (values: MaterialPayload) => Promise<void>;
    initialValues?: Material | null;
};

const sanitizeValue = (value?: string | null) => (value || '').trim().replace(/\s+/g, ' ');
const normalizeCodeValue = (value?: string | null) => sanitizeValue(value).toUpperCase();

const MaterialFormModal: React.FC<MaterialFormModalProps> = ({ open, onClose, onSubmit, initialValues }) => {
    const [form] = Form.useForm<MaterialFormValues>();
    const { message } = App.useApp();
    const [submitting, setSubmitting] = useState(false);
    const policy = Form.useWatch('issuePolicy', form);
    const usePack = Form.useWatch('usePack', form);
    const stockUnit = Form.useWatch('unit', form);
    const packUnit = Form.useWatch('packUnit', form);
    const packSize = Form.useWatch('packSize', form);

    useEffect(() => {
        if (!open) {
            return;
        }

        if (initialValues) {
            form.setFieldsValue({
                name: initialValues.name,
                code: initialValues.code,
                category: initialValues.category,
                unit: initialValues.unit,
                minStockLevel: initialValues.minStockLevel ?? 0,
                description: initialValues.description,
                isActive: initialValues.isActive,
                issuePolicy: initialValues.issuePolicy ||
                    (initialValues.reuseTrackingMode && initialValues.reuseTrackingMode !== 'none' ? 'recoverable' : 'consumable'),
                usePack: !!initialValues.purchasePack,
                packUnit: initialValues.purchasePack?.unit,
                packSize: initialValues.purchasePack?.size,
                reuseTrackingMode: initialValues.reuseTrackingMode === 'serialized' ? 'serialized' : 'quantity',
                defaultReturnDays: initialValues.defaultReturnDays ?? 0,
                conditionCheckRequired: initialValues.conditionCheckRequired === true,
            });
            return;
        }

        form.resetFields();
        form.setFieldsValue({
            minStockLevel: 0,
            isActive: true,
            issuePolicy: 'consumable',
            usePack: false,
            reuseTrackingMode: 'quantity',
            defaultReturnDays: 0,
            conditionCheckRequired: false,
        });
    }, [form, initialValues, open]);

    const isEditMode = useMemo(() => Boolean(initialValues), [initialValues]);

    const handleSubmit = async () => {
        const values = await form.validateFields();
        const payload: MaterialPayload = {
            name: sanitizeValue(values.name),
            code: normalizeCodeValue(values.code),
            category: sanitizeValue(values.category) || undefined,
            unit: sanitizeValue(values.unit),
            minStockLevel: values.minStockLevel ?? 0,
            description: sanitizeValue(values.description) || undefined,
            isActive: values.isActive !== false,
            issuePolicy: values.issuePolicy,
            purchasePack: values.usePack ? { unit: sanitizeValue(values.packUnit), size: values.packSize! } : null,
            reuseTrackingMode: values.issuePolicy === 'recoverable' ? values.reuseTrackingMode || 'quantity' : 'none',
            defaultReturnDays: values.issuePolicy === 'recoverable' ? values.defaultReturnDays ?? 0 : 0,
            conditionCheckRequired: values.issuePolicy === 'recoverable' && values.conditionCheckRequired === true,
        };

        try {
            setSubmitting(true);
            await onSubmit(payload);
            message.success(isEditMode ? 'Cập nhật vật tư thành công' : 'Tạo vật tư thành công');
            onClose();
        } finally {
            setSubmitting(false);
        }
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            onOk={handleSubmit}
            confirmLoading={submitting}
            title={
                <div className='flex items-center gap-2 border-b border-slate-100 pb-2'>
                    <div className='flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600'>
                        <DatabaseOutlined />
                    </div>
                    <span className='text-lg font-bold text-slate-800'>
                        {isEditMode ? 'Chỉnh sửa vật tư' : 'Thêm vật tư'}
                    </span>
                </div>
            }
            okText={isEditMode ? 'Cập nhật' : 'Tạo mới'}
            cancelText='Hủy'
            width={680}
            styles={{ body: { maxHeight: 'calc(100dvh - 190px)', overflowY: 'auto', paddingInline: 3 } }}
            centered
            okButtonProps={{ style: { minHeight: 44 } }}
            cancelButtonProps={{ style: { minHeight: 44 } }}
            destroyOnHidden
            mask={{ closable: false }}
            className='[&_.ant-modal-content]:rounded-2xl [&_.ant-modal-content]:p-6'
        >
            <Form
                form={form}
                layout='vertical'
                scrollToFirstError={{ block: 'center', focus: true }}
                initialValues={{
                    minStockLevel: 0,
                    isActive: true,
                }}
                className='mt-3 [&_.ant-form-item]:!mb-0 [&_.ant-form-item]:min-w-0 [&_.ant-input-number]:!w-full [&_.ant-select]:!w-full'
            >
                <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                    <Form.Item
                        name='name'
                        label='Tên vật tư'
                        rules={[{ required: true, message: 'Vui lòng nhập tên vật tư' }]}
                    >
                        <Input placeholder='Ví dụ: Dầu máy Juki' size='large' maxLength={160} />
                    </Form.Item>

                    <Form.Item
                        name='code'
                        label='Mã vật tư'
                        getValueFromEvent={(event) => normalizeCodeValue(event?.target?.value)}
                        rules={[{ required: true, message: 'Vui lòng nhập mã vật tư' }]}
                    >
                        <Input placeholder='Ví dụ: OIL-JUKI-01' size='large' maxLength={60} />
                    </Form.Item>

                    <Form.Item name='category' label='Nhóm vật tư'>
                        <Input placeholder='Ví dụ: Dầu nhớt' size='large' maxLength={120} />
                    </Form.Item>

                    <Form.Item
                        name='unit'
                        label='Đơn vị tồn và cấp'
                        rules={[{ required: true, message: 'Vui lòng nhập đơn vị tính' }]}
                    >
                        <Input placeholder='Ví dụ: Chai, Cuộn, Cái' size='large' maxLength={60} />
                    </Form.Item>

                    <Form.Item name='minStockLevel' label='Ngưỡng tồn kho tối thiểu'>
                        <InputNumber<number>
                            min={0}
                            className='w-full'
                            size='large'
                            formatter={(value) => `${value ?? ''}`.replace(/\B(?=(\d{3})+(?!\d))/g, ',')}
                            parser={(value) => Number(String(value ?? '').replace(/,/g, ''))}
                        />
                    </Form.Item>

                    <Form.Item
                        name='isActive'
                        label='Trạng thái'
                        valuePropName='checked'
                    >
                        <Switch checkedChildren='Hoạt động' unCheckedChildren='Ngừng' />
                    </Form.Item>

                    <div className='grid min-w-0 gap-3 border-t border-slate-200 pt-3 md:col-span-2'>
                        <label className='flex min-h-11 items-center justify-between gap-3 text-sm font-medium text-slate-800'>
                            Mua theo quy cách đóng gói
                            <Form.Item name='usePack' valuePropName='checked' noStyle>
                                <Switch aria-label='Mua theo quy cách đóng gói' />
                            </Form.Item>
                        </label>
                        {usePack && (
                            <>
                                <div className='grid min-w-0 grid-cols-1 gap-3 sm:grid-cols-2'>
                                    <Form.Item name='packUnit' label='Đơn vị mua' dependencies={['unit']}
                                        rules={[{ required: true, whitespace: true, message: 'Nhập đơn vị mua' },
                                            { validator: (_, value) => value && sanitizeValue(value).toLowerCase() === sanitizeValue(stockUnit).toLowerCase()
                                                ? Promise.reject(new Error('Phải khác đơn vị tồn')) : Promise.resolve() }]}>
                                        <Input size='large' maxLength={60} placeholder='Hộp' />
                                    </Form.Item>
                                    <Form.Item name='packSize' label={stockUnit && packUnit ? `Số ${stockUnit} trong 1 ${packUnit}` : 'Hệ số quy đổi'}
                                        rules={[{ required: true, type: 'integer', min: 1, message: 'Nhập số nguyên dương' }]}>
                                        <InputNumber min={1} size='large' className='w-full' placeholder='10' />
                                    </Form.Item>
                                </div>
                                {packUnit && stockUnit && !!packSize && (
                                    <div className='break-words rounded-md bg-blue-50 px-3 py-2 font-medium text-blue-800'>
                                        1 {packUnit} = {packSize} {stockUnit}
                                    </div>
                                )}
                            </>
                        )}
                        <Form.Item name='issuePolicy' label='Chính sách cấp phát' rules={[{ required: true }]}>
                            <Select size='large' options={issuePolicyOptions} />
                        </Form.Item>
                        {policy === 'recoverable' ? (
                            <>
                                <Form.Item name='reuseTrackingMode' label='Hình thức thu hồi'>
                                    <Select size='large' options={[
                                        { label: 'Theo số lượng', value: 'quantity' },
                                        { label: 'Theo từng chiếc', value: 'serialized' },
                                    ]} />
                                </Form.Item>
                                <div className='grid grid-cols-1 gap-4 md:grid-cols-2'>
                                    <Form.Item name='defaultReturnDays' label='Số ngày dự kiến thu hồi'>
                                        <InputNumber min={0} max={3650} precision={0} className='w-full' size='large' />
                                    </Form.Item>
                                    <Form.Item
                                        name='conditionCheckRequired'
                                        label='Kiểm tra tình trạng khi trả'
                                        valuePropName='checked'
                                        className='rounded-lg border border-slate-200 bg-white px-4 py-3'
                                    >
                                        <Switch checkedChildren='Bắt buộc' unCheckedChildren='Không bắt buộc' />
                                    </Form.Item>
                                </div>
                            </>
                        ) : null}
                    </div>

                    <Form.Item name='description' label='Mô tả' className='md:col-span-2'>
                        <Input.TextArea
                            rows={2}
                            placeholder='Nhập mô tả hoặc ghi chú thêm cho vật tư...'
                            maxLength={500}
                            showCount
                            className='!rounded-lg'
                        />
                    </Form.Item>
                </div>
            </Form>
        </Modal>
    );
};

export default MaterialFormModal;
