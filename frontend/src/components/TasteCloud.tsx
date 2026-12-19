import { useLayoutEffect, useRef, useState } from 'react';

type Taste = { name: string; weight: number; sources: string[]; unmatched: boolean };
const levels = { less: '减少推荐', default: '默认强度', more: '增加推荐' };
const level = (weight: number) => weight > 50 ? 'more' : weight < 50 ? 'less' : 'default';
export const strengthLabel = (weight: number) => levels[level(weight)];

// Budget each word at its maximum size. A draft changes the space between words,
// never their rows or the position of the sliders below the cloud.
function arrange(names: string[], width: number) {
  const words = names.map(name => ({ name, width: Math.min(width, Array.from(name).length * 30 + 12) }));
  const gap = 10;
  const count = Math.max(3, Math.ceil(words.reduce((sum, w) => sum + w.width + gap, 0) / (width + gap)));
  const rows = Array.from({ length: count }, () => ({ names: [] as string[], used: 0 }));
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
      row = { names: [], used: 0 };
      rows.push(row);
    }
    if (row.names.length % 2) row.names.unshift(word.name);
    else row.names.push(word.name);
    row.used += word.width + gap;
  }
  return rows.filter(row => row.names.length).map(row => row.names);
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
    <div className="taste-cloud" role="group" aria-label="饮食偏好词云" ref={cloud} data-count={names.length}>
      {rows.map((row, i) => (
        <div className="taste-cloud-row" key={i}>
          {row.map(name => {
            const taste = byName.get(name)!;
            const weight = taste.unmatched ? 50 : taste.weight;
            const fontSize = weight < 50 ? 14 + weight / 10 : 19 + (weight - 50) * .22;
            return <button type="button" key={name} className="taste-key" aria-label={`查看${name}偏好来源`}
              aria-description={taste.unmatched ? '暂未匹配到菜品' : strengthLabel(weight)}
              aria-pressed={selected === name} data-active={active === name}
              data-strength={taste.unmatched ? 'unmatched' : level(weight)}
              style={{ fontSize, fontWeight: 450 + 3.5 * weight }}
              onClick={() => setSelected(selected === name ? null : name)}>{name}</button>;
          })}
        </div>
      ))}
    </div>
    <div className="taste-scale" aria-hidden="true">
      <span data-strength="less">减少推荐</span><span>默认强度</span><span data-strength="more">增加推荐</span>
    </div>
    {detail && <div className="taste-detail" role="status">
      <strong>{detail.name}</strong> · {detail.unmatched ? '暂未匹配到菜品' : strengthLabel(detail.weight)}
      {detail.sources.length > 0 ? <p>近期点过：{detail.sources.join('、')}</p>
        : !detail.unmatched && manualEnabled && <p>{detail.weight === 50 ? '未调整推荐强度' : '来自手动设置'}</p>}
    </div>}
  </>;
}
