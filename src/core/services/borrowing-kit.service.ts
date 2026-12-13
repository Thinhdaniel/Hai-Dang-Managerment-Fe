import api from '../lib/api';

export type KitDocumentKind = 'receipt' | 'condition' | 'return';
export interface KitDocument {
    id: string;
    kind: KitDocumentKind;
    name: string;
    createdAt: string;
}

export interface KitLine {
    id: string;
    name: string;
    unit: string;
    expected: number;
    sourceRow?: string;
    note?: string;
    allocations: { borrowingId: string | null; quantity: number; returned: number }[];
}

export interface KitReceipt {
    version: number;
    lines: KitLine[];
    receivedAt?: string;
    updatedAt: string;
}

export interface BorrowingKit {
    receipt: KitReceipt | null;
    documents: KitDocument[];
    history: {
        version: number;
        action: 'save' | 'return';
        actorId: string;
        actorName?: string;
        happenedAt: string;
        note?: string;
    }[];
}

const endpoint = (batchId: string) => `/borrowings/batches/${batchId}/kit`;
export const borrowingKitService = {
    get: (batchId: string) => api.get<BorrowingKit>(endpoint(batchId)),
    save: (batchId: string, data: { version: number; lines: KitLine[]; receivedAt?: string; note?: string }) =>
        api.put<KitReceipt>(endpoint(batchId), data),
    returnParts: (
        batchId: string,
        data: {
            version: number;
            returnedAt: string;
            note?: string;
            entries: { lineId: string; borrowingId: string | null; quantity: number }[];
        }
    ) => api.post<KitReceipt>(`${endpoint(batchId)}/returns`, data),
    upload: (batchId: string, file: File, kind: KitDocumentKind) => {
        const data = new FormData();
        data.append('image', file);
        return api.post<KitDocument>(`${endpoint(batchId)}/documents`, data, {
            params: { kind },
            headers: { 'Content-Type': 'multipart/form-data' },
        });
    },
    image: (batchId: string, id: string) =>
        api.get<Blob>(`${endpoint(batchId)}/documents/${id}`, { responseType: 'blob' }),
    orderDocuments: (batchId: string, ids: string[]) => api.put<string[]>(`${endpoint(batchId)}/documents`, { ids }),
};
