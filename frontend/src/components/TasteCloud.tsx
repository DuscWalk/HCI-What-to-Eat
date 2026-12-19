import { useLayoutEffect, useRef, useState, type CSSProperties } from 'react';

type Taste = { name: string; weight: number; sources: string[]; unmatched: boolean };
const MAX_SIZE = 30;
// Scale durations and phase offsets together so the starting positions stay the same.
const DRIFT_SPEED = .75;
const driftTime = (seconds: number) => `${seconds / DRIFT_SPEED}s`;
const levels = { less: '减少推荐', default: '默认强度', more: '增加推荐' };
const level = (weight: number) => weight > 50 ? 'more' : weight < 50 ? 'less' : 'default';
export const strengthLabel = (weight: number) => levels[level(weight)];

// Reserve the maximum footprint once. Slider changes only scale the ink inside each slot.
function arrange(names: string[], width: number) {
  const words = names.map((name, index) => ({
    name, index, width: Math.min(width, Array.from(name).length * MAX_SIZE + 12),
  }));
  const gap = 10;
  const count = Math.max(3, Math.ceil(words.reduce((sum, w) => sum + w.width + gap, 0) / (width + gap)));
  const rows = Array.from({ length: count }, () => ({ words: [] as typeof words, used: 0 }));
  const middle = rows[Math.floor(count / 2)];
  for (const [i, word] of words.entries()) {
    // Put the main word in the centre, leaving the two sides a little more air.
    let row = i === 0 ? middle : undefined;
    if (!row) {
      for (const candidate of rows) {
        if (candidate.used + word.width > width) continue;
        if (words.length === 5 && candidate === middle) continue;
        if (!row || candidate.used < row.used || (candidate.used === row.used && candidate === middle)) row = candidate;
      }
    }
    if (!row) {
      row = { words: [], used: 0 };
      rows.push(row);
    }
    if (row.words.length % 2) row.words.unshift(word);
    else row.words.push(word);
    row.used += word.width + gap;
  }
  return rows.filter(row => row.words.length).map((row, i) => {
    // Stagger the anchors only within the free space left at full strength.
    const space = width - row.used + gap;
    const spread = row.words.length === 2 ? Math.min(space * .65, names.length === 5 ? 52 : 20) : 0;
    const offset = names.length === 5 ? (i - 1) * 15 : [-14, 10, -5, 14, -9, 4][i % 6];
    const room = (space - spread) / 2;
    return { words: row.words, gap: gap + spread, left: Math.max(-room, Math.min(room, offset)) };
  });
}

export function TasteCloud({ tastes, active, manualEnabled }: {
  tastes: Taste[]; active: string | null; manualEnabled: boolean;
}) {
  const [selected, setSelected] = useState<string | null>(null);
  const [width, setWidth] = useState(300);
  const cloud = useRef<HTMLDivElement>(null);
  // Anchor the strongest words on entry. Do not re-rank on every save.
  const [order] = useState(() => [...tastes].sort((a, b) => (b.unmatched ? 0 : b.weight) - (a.unmatched ? 0 : a.weight)).map(t => t.name));
  const byName = new Map(tastes.map(t => [t.name, t]));
  const names = [...new Set([...order, ...byName.keys()])].filter(name => byName.has(name));
  const rows = arrange(names, width);
  const detail = selected ? byName.get(selected) : undefined;

  useLayoutEffect(() => {
    const node = cloud.current!;
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width) setWidth(Math.floor(entry.contentRect.width));
    });
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useLayoutEffect(() => {
    const node = cloud.current!;
    const row = node.querySelector<HTMLElement>('[data-active="true"]')?.parentElement;
    if (!row || node.scrollHeight <= node.clientHeight) return;
    // scrollIntoView would move the page under the user's finger.
    if (row.offsetTop < node.scrollTop || row.offsetTop + row.offsetHeight > node.scrollTop + node.clientHeight) {
      node.scrollTop = row.offsetTop - (node.clientHeight - row.offsetHeight) / 2;
    }
  }, [active, width]);

  return <>
    <div className="taste-cloud" role="group" aria-label="饮食偏好词云" ref={cloud} data-count={names.length} data-adjusting={active !== null}>
      {rows.map((row, i) => (
        <div className="taste-cloud-row" key={i} style={{ gap: row.gap, left: row.left }}>
          {row.words.map(({ name, index, width }) => {
            const taste = byName.get(name)!;
            const weight = taste.unmatched ? 50 : taste.weight;
            const fontSize = weight < 50 ? 14 + weight / 10 : 19 + (weight - 50) * .22;
            return <button type="button" key={name} className="taste-key" aria-label={`查看${name}偏好来源`}
              aria-description={taste.unmatched ? '暂未匹配到菜品' : strengthLabel(weight)}
              aria-pressed={selected === name} data-active={active === name}
              data-strength={taste.unmatched ? 'unmatched' : level(weight)}
              style={{ width, '--weight': `${weight}%`, '--intensity': weight / 100 } as CSSProperties}
              onClick={() => setSelected(selected === name ? null : name)}>
              <span className="taste-key-drift" style={{
                animationDuration: `${driftTime(5 + index % 4 * .6)}, ${driftTime(6.5 - index % 5 * .6)}`,
                animationDelay: `${driftTime(-index * 3.7)}, ${driftTime(-index * 2.1 - 1)}`,
              }}>
                <span className="taste-key-text" style={{ fontSize: MAX_SIZE, transform: `scale(${fontSize / MAX_SIZE})` }}>
                  {name}
                </span>
              </span>
            </button>;
          })}
        </div>
      ))}
    </div>
    <div className="taste-scale" aria-hidden="true">
      <span>减少推荐</span><span>默认强度</span><span>增加推荐</span>
    </div>
    {detail && <div className="taste-detail" role="status">
      <strong>{detail.name}</strong> · {detail.unmatched ? '暂未匹配到菜品' : strengthLabel(detail.weight)}
      {detail.sources.length > 0 ? <p>近期点过：{detail.sources.join('、')}</p>
        : !detail.unmatched && manualEnabled && <p>{detail.weight === 50 ? '未调整推荐强度' : '来自手动设置'}</p>}
    </div>}
  </>;
}
