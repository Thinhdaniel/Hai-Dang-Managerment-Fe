import api from '../lib/api';
import axiosInstance from '../lib/axios';

export type CostKind = 'received' | 'refund' | 'internal' | 'transfer';
export type CostMetric = CostKind | 'net' | 'issued' | 'unpriced' | 'legacy';
export type CostTotals = Record<CostMetric | 'count', number>;
export type CostPair = { current: CostTotals; previous: CostTotals };
export type CostRow = CostPair & { key: string; name: string; code: string };
export type CostEntry = {
    date: string;
    previous: boolean;
    kind: CostKind;
    reference: string;
    supplier: string;
    plantId: string;
    plant: string;
    sourceId: string;
    source: string;
    team: string;
    materialId: string;
    material: string;
    code: string;
    category: string;
    unit: string;
    quantity: number;
    stockUnit: string;
    stockQuantity: number;
    unitPrice?: number;
    vat?: number;
    amount: number;
    legacy: boolean;
    unpriced: boolean;
};
export type ExecutiveReport = {
    period: { month: string; previousMonth: string; partial: boolean; endDate: string; previousEnd: string };
    scope: string;
    options: { value: string; label: string }[];
    summary: CostPair;
    materials: CostRow[];
    plants: CostRow[];
    teams: CostRow[];
    categories: CostRow[];
    buyers: CostRow[];
    days: CostRow[];
    entries: CostEntry[];
};
type Filters = { month: string; plantId?: string };
const endpoint = '/materials/reports/executive';
export const executiveService = {
    get: (params: Filters): Promise<ExecutiveReport> => api.get<ExecutiveReport>(endpoint, { params }),
    async download(params: Filters) {
        const blob: Blob = await axiosInstance.get(endpoint, {
            params: { ...params, format: 'xlsx' },
            responseType: 'blob',
        });
        const link = document.createElement('a');
        link.href = URL.createObjectURL(blob);
        link.download = 'ChiPhiVatTu_' + params.month + '_' + (params.plantId || 'TongHop') + '.xlsx';
        link.click();
        setTimeout(() => URL.revokeObjectURL(link.href), 1000);
    },
};
