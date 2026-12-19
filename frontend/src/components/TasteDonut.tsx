import { useState } from 'react';

const SHADES = ['#7e6605', '#9a7d08', '#b79401', '#d4ad04', '#f1c624'];
const SIZE = 136;
const STROKE = 22;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 2;

/** Only positive preference signals have a share. Neutral and reduced settings aren't positive votes. */
export type TasteShare = { name: string; weight: number; saved: number; sources: string[] };
type Slice = { id: string; name: string; weight: number; color: string; detail: string };

export function TasteDonut({ tastes }: { tastes: TasteShare[] }) {
  const [selection, select] = useState<string | null>(null);
  // Saved weights keep the legend and colors stable while dragging, even across two equal values.
  const ranked = tastes.filter(t => t.saved > 50 || t.weight > 50).sort((a, b) => b.saved - a.saved);
  const signal = (taste: TasteShare) => Math.max(0, taste.weight - 50);
  const slices: Slice[] = ranked.slice(0, SHADES.length).map((taste, i) => ({
    id: `taste:${taste.name}`, name: taste.name, weight: signal(taste), color: SHADES[i]!,
    detail: taste.sources.length ? `近期点过：${taste.sources.join('、')}` : '已手动设置为增加推荐',
  }));
  const rest = ranked.slice(SHADES.length).filter(t => signal(t));
  if (rest.length) slices.push({ id: 'overflow', name: '其他', color: '#bcbcc4',
    weight: rest.reduce((sum, t) => sum + signal(t), 0), detail: rest.map(t => t.name).join('、') });
  const visible = slices.filter(slice => slice.weight > 0);
  const total = visible.reduce((sum, slice) => sum + slice.weight, 0);
  const selected = visible.find(slice => slice.id === selection);
  const toggle = (id: string) => select(current => current === id ? null : id);
  const top = visible.reduce<Slice | undefined>((best, slice) => !best || slice.weight > best.weight ? slice : best, undefined);
  // Largest remainders ensure the visible percentages add up to exactly 100.
  const shares = visible.map(({ weight, id }) => ({ id, exact: weight * 100 / total }));
  let remainder = 100 - shares.reduce((sum, share) => sum + Math.floor(share.exact), 0);
  const percentages = new Map(shares.sort((a, b) => b.exact % 1 - a.exact % 1)
    .map(share => [share.id, Math.floor(share.exact) + (remainder-- > 0 ? 1 : 0)]));
  const percent = (slice: Slice) => percentages.get(slice.id)!;
  const summary = visible.map(slice => `${slice.name} ${percent(slice)}%`).join('，');
  let offset = 0;
  const arcs = visible.map(slice => {
    const length = slice.weight / total * CIRCUMFERENCE;
    const arc = { ...slice, length, offset };
    offset += length;
    return arc;
  });

  return (
    <>
      <div className="taste-donut">
        <figure className="taste-donut-figure">
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img" aria-label={`饮食偏好分布：${summary || '暂无偏好'}`}>
            <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
              <circle className="taste-donut-track" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} strokeWidth={STROKE} fill="none" />
              {arcs.map(arc => {
                const drawn = Math.max(arc.length - (arcs.length > 1 ? GAP : 0), 0.5);
                return (
                  <circle key={arc.id} className="taste-donut-slice" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none"
                    stroke={arc.color} strokeWidth={STROKE} strokeDasharray={`${drawn} ${CIRCUMFERENCE - drawn}`}
                    strokeDashoffset={-arc.offset} onClick={() => toggle(arc.id)}>
                    <title>{`${arc.name} ${percent(arc)}%`}</title>
                  </circle>
                );
              })}
            </g>
          </svg>
          <figcaption className="taste-donut-center" aria-hidden="true">
            {top ? <><span>{(selected ?? top).name}</span><b>{percent(selected ?? top)}%</b></> : <span>暂无偏好</span>}
          </figcaption>
        </figure>
        {total ? (
          <ul className="taste-legend" aria-label="各项饮食偏好占比">
            {visible.map(slice => (
              <li key={slice.id}>
                <button type="button" className="taste-key" aria-pressed={selected?.id === slice.id}
                  aria-label={`查看${slice.name}偏好来源`} onClick={() => toggle(slice.id)}>
                  <span className="taste-swatch" style={{ background: slice.color }} aria-hidden="true" />
                  <span className="taste-legend-name">{slice.name}</span>
                  <span className="taste-legend-value">{percent(slice)}%</span>
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="taste-explanation">增加推荐强度或开启历史记录授权后，可在这里查看饮食偏好。</p>}
      </div>
      {total > 0 && <p className="taste-explanation taste-detail" role="status">
        {selected ? <><strong>{selected.name}</strong> · {selected.detail}</> : '按增加推荐的强度计算占比，点选可查看来源。'}
      </p>}
    </>
  );
}
