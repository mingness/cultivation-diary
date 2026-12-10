/**
 * Writing cut to a few lines, with Show all when there is more, so a list of homework responses can be read
 * quickly and one opened where it's worth it. The button appears only when something is actually hidden.
 */
import { useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { Button } from '../../components/Button.js';
import { useT } from '../../i18n/index.js';
import styles from './Clamped.module.css';

export function Clamped({ children }: { children: ReactNode }) {
  const t = useT();
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [overflows, setOverflows] = useState(false);

  // Measured again as photos load and the text size or width changes.
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element || open) return;
    const measure = () => setOverflows(element.scrollHeight > element.clientHeight + 1);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    for (const child of Array.from(element.children)) observer.observe(child);
    return () => observer.disconnect();
  }, [open]);

  return (
    <div>
      <div
        ref={ref}
        className={open ? undefined : `${styles.clamped} ${overflows ? styles.faded : ''}`}
      >
        {children}
      </div>
      {(overflows || open) && (
        <Button small variant="quiet" aria-expanded={open} onClick={() => setOpen(!open)}>
          {t(open ? 'homework.showLess' : 'homework.showAll')}
        </Button>
      )}
    </div>
  );
}
