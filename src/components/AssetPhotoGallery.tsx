import { useId, useState } from 'react';
import { Button, Image } from 'antd';
import { Camera, ImageOff, RotateCw, ZoomIn } from 'lucide-react';
import type { Asset } from '../core/types';

type Props = {
    asset: Pick<Asset, 'name' | 'imageUrl' | 'verificationImages'>;
    onAddPhoto?: () => void;
};

export default function AssetPhotoGallery({ asset, onAddPhoto }: Props) {
    const headingId = useId();
    const [failedUrls, setFailedUrls] = useState(() => new Set<string>());
    const [attempt, setAttempt] = useState(0);
    const [previewUrl, setPreviewUrl] = useState<string | null>(null);
    const urls = [...new Set([asset.imageUrl, ...(asset.verificationImages ?? [])].map((url) => url?.trim()))].filter(
        (url): url is string => Boolean(url)
    );
    const photos = urls
        .map((src, index) => ({
            src,
            alt: src === asset.imageUrl?.trim() ? `Ảnh máy ${asset.name}` : `Ảnh xác thực ${asset.name} (${index + 1})`,
        }))
        .filter(({ src }) => !failedUrls.has(src));
    const current = photos.findIndex(({ src }) => src === previewUrl);
    const [mainPhoto, ...otherPhotos] = photos;
    const hasFailedPhotos = urls.length > photos.length;
    const markFailed = (src: string) => setFailedUrls((previous) => new Set(previous).add(src));

    return (
        <section className='min-w-0' aria-labelledby={headingId}>
            <div className='mb-3 flex items-center justify-between gap-2'>
                <h3 id={headingId} className='m-0 text-base font-semibold text-slate-900'>
                    Hình ảnh máy
                </h3>
                {photos.length > 0 && <span className='text-xs text-slate-600'>{photos.length} ảnh</span>}
            </div>
            {mainPhoto ? (
                <Image.PreviewGroup
                    key={attempt}
                    items={photos}
                    preview={{
                        open: current >= 0,
                        current: Math.max(current, 0),
                        onChange: (index) => setPreviewUrl(photos[index]?.src ?? null),
                        onOpenChange: (open) => {
                            if (!open) setPreviewUrl(null);
                        },
                    }}
                >
                    <button
                        type='button'
                        aria-label={`Xem ảnh lớn: ${mainPhoto.alt}`}
                        onClick={() => setPreviewUrl(mainPhoto.src)}
                        className='relative block aspect-[4/3] max-h-64 w-full cursor-zoom-in overflow-hidden rounded-md border border-slate-200 bg-slate-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600 sm:aspect-video'
                    >
                        <img
                            src={mainPhoto.src}
                            alt={mainPhoto.alt}
                            className='absolute inset-0 size-full object-contain'
                            onError={() => markFailed(mainPhoto.src)}
                        />
                        <span className='absolute right-2 bottom-2 grid size-9 place-items-center rounded-md border border-slate-200 bg-white text-slate-800'>
                            <ZoomIn size={17} aria-hidden='true' />
                        </span>
                    </button>
                    {otherPhotos.length > 0 && (
                        <div className='mt-3 flex flex-wrap gap-2'>
                            {otherPhotos.map(({ src, alt }) => (
                                <button
                                    key={src}
                                    type='button'
                                    aria-label={`Xem ảnh lớn: ${alt}`}
                                    onClick={() => setPreviewUrl(src)}
                                    className='size-14 cursor-zoom-in overflow-hidden rounded-md border border-slate-200 bg-slate-50 hover:border-blue-500 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600'
                                >
                                    <img
                                        src={src}
                                        alt={alt}
                                        className='size-full object-cover'
                                        onError={() => markFailed(src)}
                                    />
                                </button>
                            ))}
                        </div>
                    )}
                </Image.PreviewGroup>
            ) : (
                <div className='flex flex-wrap items-center justify-between gap-3 rounded-md border border-dashed border-slate-200 bg-slate-50 px-3 py-3'>
                    <div className='flex min-w-0 items-center gap-2 text-sm text-slate-600'>
                        <ImageOff size={18} className='shrink-0' aria-hidden='true' />
                        {urls.length ? 'Không tải được ảnh máy' : 'Chưa có ảnh máy'}
                    </div>
                    {onAddPhoto && (
                        <Button size='small' icon={<Camera size={15} />} onClick={onAddPhoto}>
                            Thêm ảnh
                        </Button>
                    )}
                </div>
            )}
            {hasFailedPhotos && (
                <div className='mt-2 flex flex-wrap items-center justify-between gap-x-2 text-xs text-slate-600'>
                    {photos.length > 0 && <span>{urls.length - photos.length} ảnh chưa tải được</span>}
                    <Button
                        type='link'
                        size='small'
                        icon={<RotateCw size={14} />}
                        onClick={() => {
                            setPreviewUrl(null);
                            setFailedUrls(new Set());
                            setAttempt((previous) => previous + 1);
                        }}
                    >
                        Tải lại ảnh
                    </Button>
                </div>
            )}
        </section>
    );
}
