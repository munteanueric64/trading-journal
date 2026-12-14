import { useEffect, useMemo, useState } from 'preact/hooks';
import { addScreenshot, deleteScreenshot, updateScreenshotCaption } from '../../db/annotations';
import type { Screenshot } from '../../domain/types';
import { db, useLiveQuery } from '../db';

function useObjectUrls(shots: readonly Screenshot[]): Map<string, string> {
  const urls = useMemo(
    () => new Map(shots.map((s) => [s.id, URL.createObjectURL(s.blob)])),
    [shots],
  );
  useEffect(() => () => urls.forEach((u) => URL.revokeObjectURL(u)), [urls]);
  return urls;
}

export type ScreenshotTarget = { tradeId: string } | { day: string };

/** Screenshots attached to a trade or to a trading day: paste, drop or pick images. */
export function Screenshots({
  target,
  title = 'Screenshots',
}: {
  target: ScreenshotTarget;
  title?: string;
}) {
  const key = 'tradeId' in target ? `t:${target.tradeId}` : `d:${target.day}`;
  const shots =
    useLiveQuery(
      () =>
        'tradeId' in target
          ? db.screenshots.where('tradeId').equals(target.tradeId).sortBy('createdAt')
          : db.screenshots.where('day').equals(target.day).sortBy('createdAt'),
      [key],
    ) ?? [];
  const urls = useObjectUrls(shots);
  const [over, setOver] = useState(false);
  const [open, setOpen] = useState<string | undefined>(undefined);
  const [error, setError] = useState('');

  const addFiles = async (files: Iterable<File>) => {
    setError('');
    const images = [...files].filter((f) => f.type.startsWith('image/'));
    if (!images.length) {
      setError('Only images can be attached.');
      return;
    }
    for (const blob of images) await addScreenshot(db, { ...target, blob });
  };

  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const files = [...(e.clipboardData?.files ?? [])].filter((f) => f.type.startsWith('image/'));
      if (!files.length) return;
      e.preventDefault();
      void addFiles(files);
    };
    document.addEventListener('paste', onPaste);
    return () => document.removeEventListener('paste', onPaste);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const openShot = shots.find((s) => s.id === open);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(undefined);
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <div class="card">
      <h2>{title}</h2>
      <label
        class={`dropzone${over ? ' over' : ''}`}
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          if (e.dataTransfer?.files) void addFiles(e.dataTransfer.files);
        }}
      >
        <input
          type="file"
          accept="image/*"
          multiple
          hidden
          onChange={(e) => {
            const files = e.currentTarget.files;
            if (files) void addFiles(files);
            e.currentTarget.value = '';
          }}
        />
        Paste (Ctrl+V), drop or click to add chart screenshots
      </label>
      {error && <p class="loss small">{error}</p>}
      {shots.length > 0 && (
        <div class="shots">
          {shots.map((s) => (
            <figure key={s.id}>
              <button type="button" class="thumb" onClick={() => setOpen(s.id)}>
                <img src={urls.get(s.id)} alt={s.caption ?? 'Trade screenshot'} />
              </button>
              <figcaption class="row">
                <input
                  value={s.caption ?? ''}
                  placeholder="Caption"
                  aria-label="Caption"
                  onBlur={(e) => {
                    if (e.currentTarget.value.trim() !== (s.caption ?? '')) {
                      void updateScreenshotCaption(db, s.id, e.currentTarget.value);
                    }
                  }}
                />
                <button
                  type="button"
                  class="danger"
                  aria-label="Delete screenshot"
                  onClick={() => {
                    if (confirm('Delete this screenshot?')) void deleteScreenshot(db, s.id);
                  }}
                >
                  ×
                </button>
              </figcaption>
            </figure>
          ))}
        </div>
      )}
      {openShot && (
        <div class="lightbox" role="dialog" aria-modal="true" onClick={() => setOpen(undefined)}>
          <img src={urls.get(openShot.id)} alt={openShot.caption ?? 'Trade screenshot'} />
          {openShot.caption && <p>{openShot.caption}</p>}
        </div>
      )}
    </div>
  );
}
