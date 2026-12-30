/**
 * Download (D63, FRONTEND.md §4.10): what the screen's filters show, for the month or day on screen or for all
 * months, as one Word file built on this device. In My diary for everyone; in Community for class admins.
 */
import { useEffect, useRef, useState } from 'react';
import { useMutation } from '@tanstack/react-query';
import { Button } from '../../components/Button.js';
import { Sheet } from '../../components/Dialog.js';
import { SegmentedControl } from '../../components/Field.js';
import { Icon } from '../../components/Icon.js';
import { ApiNotice, Notice } from '../../components/Notice.js';
import { useToast } from '../../components/Toast.js';
import { useI18n } from '../../i18n/index.js';
import { buildDownload, fileName, saveFile } from './build.js';
import styles from './download.module.css';

type Span = 'shown' | 'all';

interface DownloadButtonProps {
  /** My own diary, or a class's writing, which is other people's. */
  own: boolean;
  /** Heads the file: My diary, or the class's name. */
  title: string;
  /** The filters besides the time, e.g. "Open diaries · Alice". */
  filters: string;
  /** The month or day on screen. */
  period: string;
  /** The list's address, for the time on screen or for all months. */
  list: (span: Span) => string;
}

export function DownloadButton({ own, title, filters, period, list }: DownloadButtonProps) {
  const i18n = useI18n();
  const { t } = i18n;
  const toast = useToast();
  const [open, setOpen] = useState(false);
  const [span, setSpan] = useState<Span>('shown');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const running = useRef<AbortController | null>(null);
  useEffect(() => () => running.current?.abort(), []);

  const download = useMutation({
    mutationFn: async () => {
      const controller = new AbortController();
      running.current = controller;
      const request = {
        own,
        title,
        subtitle: [span === 'all' ? t('download.allMonths') : period, filters].join(' · '),
        list: list(span),
      };
      const built = await buildDownload(
        request,
        i18n,
        (done, total) => {
          if (!controller.signal.aborted) setProgress({ done, total });
        },
        controller.signal,
      );
      if (built) saveFile(built.file, fileName(request));
      return built?.count ?? 0;
    },
    onSuccess: (count) => {
      if (count === 0) return;
      setOpen(false);
      toast.show(t('download.done', { n: count }));
    },
  });

  function close() {
    running.current?.abort();
    download.reset();
    setOpen(false);
  }
  function start() {
    setProgress(null);
    download.mutate();
  }

  return (
    <>
      <Button small onClick={() => setOpen(true)}>
        <Icon name="download" />
        {t('download.button')}
      </Button>
      <Sheet open={open} title={t('download.title')} onClose={close}>
        <div className={styles.sheet}>
          <p>
            <strong>{title}</strong> · {filters}
          </p>
          <SegmentedControl<Span>
            legend={t('download.when')}
            name="download-span"
            options={[
              { value: 'shown', label: period },
              { value: 'all', label: t('download.allMonths') },
            ]}
            value={span}
            disabled={download.isPending}
            onChange={(value) => {
              download.reset();
              setSpan(value);
            }}
          />
          <p className={styles.hint}>{t(own ? 'download.ownHint' : 'download.classHint')}</p>
          {download.isPending && (
            <p role="status">
              {progress && progress.total > 0
                ? t('download.progress', { n: progress.done, total: progress.total })
                : t('download.preparing')}
            </p>
          )}
          {download.data === 0 && <Notice kind="info">{t('download.nothing')}</Notice>}
          <ApiNotice error={download.error} />
          <Button variant="primary" wide disabled={download.isPending} onClick={start}>
            {t('download.button')}
          </Button>
        </div>
      </Sheet>
    </>
  );
}
