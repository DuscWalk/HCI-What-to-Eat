import { ArrowDown, ArrowUp } from 'lucide-react';
import { useState } from 'react';

const MORE = ['#7e6605', '#9a7d08', '#b79401', '#d4ad04', '#f1c624'];
const LESS = ['#255e89', '#3079a8', '#4393bd', '#62abcd', '#87c4de'];
const MIDPOINT = 50;
const SIZE = 136;
const STROKE = 22;
const RADIUS = (SIZE - STROKE) / 2;
const CIRCUMFERENCE = 2 * Math.PI * RADIUS;
const GAP = 2;

export type TasteShare = { name: string; weight: number; saved: number; sources: string[] };
type Slice = {
  id: string; name: string; strength: number; less: boolean; color: string; detail: string; preview: boolean;
};

const strength = (weight: number) => Math.abs(weight - MIDPOINT);
const direction = (slice: Slice) => slice.less ? '减少推荐' : '增加推荐';

function makeSlices(tastes: TasteShare[]) {
  // Keep the saved order during a drag. Direction is independent of the size of a slice.
  const ranked = tastes.filter(t => t.weight !== MIDPOINT).sort((a, b) => strength(b.saved) - strength(a.saved));
  const slices: Slice[] = ranked.slice(0, MORE.length).map((taste, i) => {
    const less = taste.weight < MIDPOINT;
    return {
      id: `taste:${taste.name}`, name: taste.name, strength: strength(taste.weight), less,
      color: (less ? LESS : MORE)[i]!, preview: taste.weight !== taste.saved,
      detail: taste.sources.length ? `近期点过：${taste.sources.join('、')}` : `已手动设置为${less ? '减少' : '增加'}推荐`,
    };
  });
  // Never merge opposing recommendations into the same “其他” slice.
  const rest = ranked.slice(MORE.length);
  for (const less of [false, true]) {
    const group = rest.filter(t => (t.weight < MIDPOINT) === less);
    if (!group.length) continue;
    slices.push({
      id: `overflow:${less}`, name: '其他', less, color: less ? '#acceeb' : '#e4d596',
      strength: group.reduce((sum, t) => sum + strength(t.weight), 0),
      detail: group.map(t => t.name).join('、'), preview: group.some(t => t.weight !== t.saved),
    });
  }
  return slices;
}

export function TasteDonut({ tastes }: { tastes: TasteShare[] }) {
  const [selection, select] = useState<string | null>(null);
  const slices = makeSlices(tastes);
  const selected = slices.find(slice => slice.id === selection);
  const toggle = (id: string) => select(current => current === id ? null : id);
  const top = slices.reduce<Slice | undefined>((best, slice) => !best || slice.strength > best.strength ? slice : best, undefined);
  const preview = slices.find(slice => slice.preview);
  const focus = preview ?? selected ?? top;
  // A single preference would always have a 100% share. Show its strength on the full 0–50 scale instead.
  const single = slices.length === 1;
  const total = single ? MIDPOINT : slices.reduce((sum, slice) => sum + slice.strength, 0);
  const metric = single ? '强度' : '占比';
  const shares = slices.map(({ strength, id }) => ({ id, exact: strength * 100 / total }));
  // Largest remainders ensure that distribution shares sum to exactly 100.
  let remainder = single ? 0 : 100 - shares.reduce((sum, share) => sum + Math.floor(share.exact), 0);
  const percentages = new Map(shares.sort((a, b) => b.exact % 1 - a.exact % 1)
    .map(share => [share.id, Math.floor(share.exact) + (remainder-- > 0 ? 1 : 0)]));
  const percent = (slice: Slice) => percentages.get(slice.id)!;
  const describe = (slice: Slice) => `${slice.name} ${percent(slice)}%（${direction(slice)}，${metric}）`;
  const summary = slices.map(describe).join('，');
  let offset = 0;
  const arcs = slices.map(slice => {
    const length = slice.strength / total * CIRCUMFERENCE;
    const arc = { ...slice, length, offset };
    offset += length;
    return arc;
  });

  return (
    <>
      <div className="taste-donut" data-preview={!!preview}>
        <figure className="taste-donut-figure">
          <svg viewBox={`0 0 ${SIZE} ${SIZE}`} width={SIZE} height={SIZE} role="img" aria-label={`饮食偏好分布：${summary || '暂无偏好'}`}>
            <g transform={`rotate(-90 ${SIZE / 2} ${SIZE / 2})`}>
              <circle className="taste-donut-track" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} strokeWidth={STROKE} fill="none" />
              {arcs.map(arc => {
                const drawn = Math.max(arc.length - (single ? 0 : GAP), 0.5);
                return (
                  <circle key={arc.id} className="taste-donut-slice" cx={SIZE / 2} cy={SIZE / 2} r={RADIUS} fill="none"
                    stroke={arc.color} strokeWidth={STROKE} strokeDasharray={`${drawn} ${CIRCUMFERENCE - drawn}`}
                    strokeDashoffset={-arc.offset} onClick={() => toggle(arc.id)}>
                    <title>{describe(arc)}</title>
                  </circle>
                );
              })}
            </g>
          </svg>
          <figcaption className="taste-donut-center" aria-hidden="true">
            {focus ? <>
              <span>{focus.name}</span><b>{percent(focus)}%</b>
              <small data-strength={focus.less ? 'less' : 'more'}>{direction(focus)}</small>
            </> : <span>暂无偏好</span>}
          </figcaption>
        </figure>
        {focus ? (
          <ul className="taste-legend" aria-label={`各项饮食偏好${metric}`}>
            {slices.map(slice => {
              const Arrow = slice.less ? ArrowDown : ArrowUp;
              return (
                <li key={slice.id}>
                  <button type="button" className="taste-key" aria-pressed={selected?.id === slice.id}
                    data-strength={slice.less ? 'less' : 'more'} aria-label={`查看${slice.name}偏好来源`}
                    aria-description={describe(slice)} onClick={() => toggle(slice.id)}>
                    <span className="taste-swatch" style={{ background: slice.color }} aria-hidden="true" />
                    <span className="taste-legend-name">{slice.name}</span>
                    <span className="taste-legend-value"><Arrow aria-hidden="true" size={14} strokeWidth={2.5} />{percent(slice)}%</span>
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <div className="taste-directions">
            <span><ArrowUp size={16} aria-hidden="true" />增加推荐</span>
            <span><ArrowDown size={16} aria-hidden="true" />减少推荐</span>
          </div>
        )}
      </div>
      <p className="taste-explanation taste-detail" role="status">
        {selected ? <><strong>{selected.name}</strong> · {selected.detail}</>
          : !focus ? '拖动下方滑块，或开启历史记录授权。'
          : single ? '圆环显示偏好强度，点选可查看来源。' : '按偏好强度计算占比，点选可查看来源。'}
      </p>
    </>
  );
}
