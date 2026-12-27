import { ChevronLeft, ChevronRight } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';

const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];

function toYmd(year: number, month: number, day: number) {
  return `${year}-${String(month + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

function ordered(a: string, b: string): [string, string] {
  return a <= b ? [a, b] : [b, a];
}

export function DateRangeCalendar({
  start,
  end,
  onSelect,
  onClear,
}: {
  start: string;
  end: string;
  onSelect: (start: string, end: string) => void;
  onClear: () => void;
}) {
  const today = useMemo(() => {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth(), ymd: toYmd(now.getFullYear(), now.getMonth(), now.getDate()) };
  }, []);

  const initial = useMemo(() => {
    const base = start || today.ymd;
    const [y, m] = base.split('-').map(Number);
    return { year: y || today.year, month: m ? m - 1 : today.month };
  }, []);

  const [view, setView] = useState(initial);
  const [draft, setDraft] = useState<[string, string] | null>(null);
  const dragRef = useRef<{ pointerId: number; anchor: string; current: string } | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const onSelectRef = useRef(onSelect);
  onSelectRef.current = onSelect;

  const isCurrentMonth = view.year === today.year && view.month === today.month;

  const cells = useMemo(() => {
    const firstWeekday = new Date(view.year, view.month, 1).getDay();
    const totalDays = new Date(view.year, view.month + 1, 0).getDate();
    const result: ({ day: number; ymd: string; future: boolean } | null)[] = [];
    for (let i = 0; i < firstWeekday; i++) result.push(null);
    for (let day = 1; day <= totalDays; day++) {
      const ymd = toYmd(view.year, view.month, day);
      result.push({ day, ymd, future: ymd > today.ymd });
    }
    return result;
  }, [view.year, view.month, today.ymd]);

  function dayAtPoint(x: number, y: number): string | null {
    const grid = gridRef.current;
    if (!grid) return null;
    const nodes = grid.querySelectorAll<HTMLElement>('[data-cal-day]');
    for (const node of nodes) {
      if (node.dataset.calFuture === '1') continue;
      const rect = node.getBoundingClientRect();
      if (x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom) {
        return node.dataset.calDay ?? null;
      }
    }
    return null;
  }

  useEffect(() => {
    function onMove(e: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      const hit = dayAtPoint(e.clientX, e.clientY);
      if (hit && hit !== drag.current) {
        drag.current = hit;
        setDraft(ordered(drag.anchor, hit));
      }
    }
    function onFinish(e: PointerEvent) {
      const drag = dragRef.current;
      if (!drag || drag.pointerId !== e.pointerId) return;
      dragRef.current = null;
      if (e.type === 'pointerup') {
        const hit = dayAtPoint(e.clientX, e.clientY) ?? drag.current;
        const [a, b] = ordered(drag.anchor, hit);
        setDraft(null);
        onSelectRef.current(a, b);
      } else {
        setDraft(null);
      }
    }
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onFinish);
    window.addEventListener('pointercancel', onFinish);
    return () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onFinish);
      window.removeEventListener('pointercancel', onFinish);
    };
  }, []);

  function shiftMonth(delta: number) {
    setView(prev => {
      const d = new Date(prev.year, prev.month + delta, 1);
      return { year: d.getFullYear(), month: d.getMonth() };
    });
  }

  const activeRange: [string, string] | null = draft ?? (start && end ? ordered(start, end) : start ? [start, start] : null);

  return (
    <div className="cal-panel" role="region" aria-label="选择日期">
      <div className="cal-header">
        <button type="button" className="cal-nav" aria-label="上个月" onClick={() => shiftMonth(-1)}>
          <ChevronLeft size={16} />
        </button>
        <strong>{view.year}年{view.month + 1}月</strong>
        <button type="button" className="cal-nav" aria-label="下个月" disabled={isCurrentMonth} onClick={() => shiftMonth(1)}>
          <ChevronRight size={16} />
        </button>
        {start && (
          <button type="button" className="cal-clear" onClick={onClear}>清空</button>
        )}
      </div>
      <div className="cal-weekdays" aria-hidden="true">
        {WEEKDAYS.map(w => <span key={w}>{w}</span>)}
      </div>
      <div className="cal-grid" ref={gridRef}>
        {cells.map((cell, index) => {
          if (!cell) return <span key={`empty-${index}`} className="cal-empty" />;
          const inRange = Boolean(activeRange && cell.ymd >= activeRange[0] && cell.ymd <= activeRange[1]);
          const isStart = Boolean(activeRange && cell.ymd === activeRange[0]);
          const isEnd = Boolean(activeRange && cell.ymd === activeRange[1]);
          const isToday = cell.ymd === today.ymd;
          return (
            <button
              key={cell.ymd}
              type="button"
              disabled={cell.future}
              data-cal-day={cell.ymd}
              data-cal-future={cell.future ? '1' : undefined}
              aria-label={cell.ymd}
              aria-pressed={inRange}
              className={`cal-day${inRange ? ' is-in-range' : ''}${isStart ? ' is-start' : ''}${isEnd ? ' is-end' : ''}${isToday ? ' is-today' : ''}`}
              onPointerDown={e => {
                if (cell.future || e.button !== 0 || e.isPrimary === false) return;
                dragRef.current = { pointerId: e.pointerId, anchor: cell.ymd, current: cell.ymd };
                setDraft([cell.ymd, cell.ymd]);
              }}
              onKeyDown={e => {
                if ((e.key === 'Enter' || e.key === ' ') && !cell.future) {
                  e.preventDefault();
                  onSelect(cell.ymd, cell.ymd);
                }
              }}
            >
              <span>{cell.day}</span>
            </button>
          );
        })}
      </div>
      <p className="cal-hint">轻点选单日，按住滑动选多天</p>
    </div>
  );
}
