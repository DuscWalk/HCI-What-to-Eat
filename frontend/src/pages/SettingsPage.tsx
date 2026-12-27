import {
  ChevronDown,
  History,
  Lock,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  TriangleAlert,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type RefObject, type FormEvent, type PointerEvent } from 'react';
import {
  fetchMySettings,
  GROUP_LIMIT_MAX,
  RECOMMENDATION_COUNT_MAX,
  patchMySettings,
  type SettingsDTO,
  type SettingsPatchInput,
} from '../api';
import { PullRefresh } from '../components/PullRefresh';
import { useRemoteData } from '../useRemoteData';
import { requestMessage } from '../requestMessage';
import { SettingsCard } from '../components/SettingsCard';
import { SegmentedControl, SettingToggle, Stepper } from '../components/controls';
import { readShowBlindBox, saveShowBlindBox } from '../preview/BlindBox';
import { useTransientError } from '../components/useTransientError';
import { TagInput } from '../components/TagInput';
import { strengthLabel, TasteCloud } from '../components/TasteCloud';
import { Toast, useToast, type ToastTone } from '../components/Toast';
import { PageHeader } from '../components/PageHeader';
import { tastePresets } from '../api/profile';

const MAX_TAGS = 20;
const popupOptions: readonly (number | null)[] = [null, 300, 600, 1200];

type Preferences = SettingsDTO['preferences'];
type Weights = Preferences['tasteWeights'];
type Save = (patch: SettingsPatchInput) => Promise<boolean>;

const DEFAULT_WEIGHT = 50;
const NEW_TASTE_WEIGHT = 80;
const COMMIT_DELAY_MS = 700;

const SNAP_DISTANCE = 2;
const RELEASE_DISTANCE = 3;
const KEY_STEP = 5;
const keySteps: Record<string, number> = { ArrowRight: KEY_STEP, ArrowUp: KEY_STEP, ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP };

type SliderGesture = { tag: string; previous: number; snapped: boolean };

// 只在靠近或越过中点时吸附，从中点向外短划仍能微调。吸附后留出松手时的抖动余量。
function snapToDefault(gesture: SliderGesture, value: number, tap: boolean) {
  const offset = value - DEFAULT_WEIGHT;
  const previous = gesture.previous - DEFAULT_WEIGHT;
  const distance = Math.abs(offset);
  if (tap) return distance <= SNAP_DISTANCE ? DEFAULT_WEIGHT : value;
  gesture.previous = value;
  gesture.snapped = gesture.snapped
    ? distance <= RELEASE_DISTANCE
    : distance <= SNAP_DISTANCE && (previous * offset < 0 || distance < Math.abs(previous));
  return gesture.snapped ? DEFAULT_WEIGHT : value;
}

type TasteDrag = {
  id: number; x: number; y: number; weight: number; width: number;
  intent: 'pending' | 'adjust' | 'scroll';
};

// 先识别意图，再锁定方向；横向起步后即使手指偏出滑条也能继续调节。
function trackDrag(drag: TasteDrag, x: number, y: number) {
  if (drag.intent !== 'pending') return;
  const dx = Math.abs(x - drag.x), dy = Math.abs(y - drag.y);
  if (dx >= 4 && dx >= dy * .6) drag.intent = 'adjust';
  else if (dy >= 9) drag.intent = 'scroll';
}

/** Presets at the default need no entry; custom tastes keep theirs so they stay listed. */
function normalizeWeights(weights: Weights): Weights {
  return Object.fromEntries(Object.entries(weights)
    .filter(([tag, weight]) => !tastePresets.includes(tag) || weight !== DEFAULT_WEIGHT));
}

function sameWeights(a: Weights, b: Weights) {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((key) => a[key] === b[key]);
}

function TasteCard({ data, save, busy }: { data: SettingsDTO; save: Save; busy: boolean }) {
  const { preferences, consents } = data;
  const [draft, setDraft] = useState<Weights | null>(null);
  const [activeTaste, setActiveTaste] = useState<string | null>(null);
  const [commitRequested, setCommitRequested] = useState(false);
  const [returnFocus, setReturnFocus] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sliders = useRef(new Map<string, HTMLInputElement>());
  const dragging = useRef<SliderGesture | null>(null);
  const touch = useRef<TasteDrag | null>(null);
  const list = useRef<HTMLUListElement>(null);
  const distributionHeading = useId();
  const adjustHeading = useId();
  const view = draft ?? preferences.tasteWeights;
  const tastes = [...tastePresets, ...Object.keys(view).filter((tag) => !tastePresets.includes(tag))];
  const weightOf = (tag: string) => view[tag] ?? DEFAULT_WEIGHT;
  const derived = consents.history && data.derived && data.derived.historyRecordCount > 0 ? data.derived : undefined;
  const unmatched = consents.taste ? data.derived?.unmatched ?? [] : [];
  const suggestions = derived?.suggestions?.filter(name => !tastes.includes(name)).slice(0, 3) ?? [];
  const atLimit = Object.keys(normalizeWeights(preferences.tasteWeights)).length >= MAX_TAGS;
  const addPreference = (tag: string) => save({ preferences: {
    tasteWeights: { ...preferences.tasteWeights, [tag]: NEW_TASTE_WEIGHT },
  } });
  // Mirror the server's blend: the midpoint allows learning, the endpoints stay absolute.
  const effective = (tag: string, manual = DEFAULT_WEIGHT) => {
    const base = consents.taste ? manual : DEFAULT_WEIGHT;
    const delta = derived && Object.hasOwn(derived.historyDeltas, tag) ? derived.historyDeltas[tag]! : 0;
    return Math.round(base + delta * (1 - Math.abs(base - DEFAULT_WEIGHT) / DEFAULT_WEIGHT));
  };
  const clampWeight = (value: number) => Math.min(100, Math.max(0, value));

  useEffect(() => {
    const node = list.current!;
    // React 的 touchmove 是被动监听，只有明确在调节时才阻止浏览器接管斜划。
    function lockDirection(event: TouchEvent) {
      const drag = touch.current;
      if (!drag || event.touches.length !== 1) return;
      const finger = event.touches[0];
      trackDrag(drag, finger.clientX, finger.clientY);
      if (drag.intent === 'adjust' && event.cancelable) event.preventDefault();
    }
    node.addEventListener('touchmove', lockDirection, { passive: false });
    return () => node.removeEventListener('touchmove', lockDirection);
  }, []);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    // Save once the user lets go (or pauses with the keyboard), and never while another write is running.
    if (!commitRequested || busy) return;
    setCommitRequested(false);
    setActiveTaste(null);
    if (!draft) return;
    const next = normalizeWeights(draft);
    if (sameWeights(next, preferences.tasteWeights)) {
      setDraft(null);
      return;
    }
    const focused = [...sliders.current].find(([, node]) => node === document.activeElement)?.[0] ?? null;
    void save({ preferences: { tasteWeights: next } }).then(() => {
      // Success adopts the server copy; failure snaps back to it. Never keep the optimistic draft.
      setDraft(null);
      setReturnFocus(focused);
    });
  }, [commitRequested, busy, draft, preferences.tasteWeights, save]);

  useEffect(() => {
    // The fieldset disables the slider while saving; hand focus back once it is usable again.
    if (busy || !returnFocus) return;
    sliders.current.get(returnFocus)?.focus({ preventScroll: true });
    setReturnFocus(null);
  }, [busy, returnFocus]);

  function change(tag: string, value: number) {
    const gesture = dragging.current;
    const raw = clampWeight(value);
    const weight = gesture?.tag === tag ? snapToDefault(gesture, raw, touch.current?.intent === 'pending') : raw;
    setActiveTaste(tag);
    setDraft({ ...view, [tag]: weight });
    window.clearTimeout(timer.current);
    if (!dragging.current) timer.current = window.setTimeout(() => setCommitRequested(true), COMMIT_DELAY_MS);
  }

  function commitNow() {
    window.clearTimeout(timer.current);
    setCommitRequested(true);
  }

  function startDrag(event: PointerEvent<HTMLInputElement>, tag: string, weight: number) {
    if (event.isPrimary === false || event.button > 0 || event.currentTarget.matches(':disabled')) return;
    window.clearTimeout(timer.current);
    setActiveTaste(tag);
    dragging.current = { tag, previous: weight, snapped: false };
    if (event.pointerType !== 'touch') return;
    const width = event.currentTarget.getBoundingClientRect().width;
    if (!width) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    touch.current = { id: event.pointerId, x: event.clientX, y: event.clientY, weight, width, intent: 'pending' };
  }

  function moveDrag(event: PointerEvent<HTMLInputElement>, tag: string) {
    const drag = touch.current;
    if (!drag || drag.id !== event.pointerId) return;
    trackDrag(drag, event.clientX, event.clientY);
    if (drag.intent === 'adjust') {
      // 整行任意位置都可起划，按位移而非手指落点调整，避免按下时跳值。
      change(tag, drag.weight + Math.round((event.clientX - drag.x) * 100 / drag.width));
    }
  }

  function endDrag(event: PointerEvent<HTMLInputElement>, tag: string) {
    const drag = touch.current;
    if (drag) {
      if (event.pointerId !== drag.id) return;
      if (event.type === 'pointerup') {
        moveDrag(event, tag);
        if (drag.intent === 'pending') {
          const left = event.currentTarget.getBoundingClientRect().left;
          change(tag, Math.round((drag.x - left) * 100 / drag.width));
        }
      } else if (drag.intent === 'adjust') {
        setDraft(previous => previous && { ...previous, [tag]: drag.weight });
      }
      touch.current = null;
    }
    dragging.current = null;
    commitNow();
  }

  function removeCustom(tag: string) {
    const { [tag]: _removed, ...rest } = preferences.tasteWeights;
    void save({ preferences: { tasteWeights: rest } });
  }

  return (
    <SettingsCard title="饮食偏好" icon={<Utensils size={17} />}>
      {!consents.taste && (
        <div className="consent-hint">
          <Lock size={14} aria-hidden="true" />
          <p>手动设置的偏好暂未用于推荐</p>
          <button
            className="button button-ghost button-small"
            type="button"
            onClick={() => { void save({ consents: { taste: true } }); }}
          >
            开启授权
          </button>
        </div>
      )}

      <div className="pref-section" role="group" aria-labelledby={distributionHeading}>
        <div className="pref-head">
          <h3 id={distributionHeading}>我的饮食画像</h3>
          {derived && <p>已结合 {derived.historyRecordCount} 次点餐记录</p>}
        </div>
        <TasteCloud active={activeTaste} manualEnabled={consents.taste} tastes={[...tastes, ...suggestions].map(name => ({
          name,
          weight: effective(name, view[name]),
          unmatched: unmatched.includes(name),
          sources: derived?.sources && Object.hasOwn(derived.sources, name) ? derived.sources[name]! : [],
        }))} />
        {suggestions.length > 0 && !atLimit && (
          <div className="taste-suggestions">
            <p>根据近期记录，你可能还喜欢</p>
            <div>{suggestions.map(name => (
              <button key={name} type="button" aria-label={`添加偏好 ${name}`} onClick={() => void addPreference(name)}>
                <Plus size={14} aria-hidden="true" />{name}
              </button>
            ))}</div>
          </div>
        )}
      </div>

      <div className="pref-section" role="group" aria-labelledby={adjustHeading}>
        <div className="pref-head">
          <h3 id={adjustHeading}>调整推荐偏好</h3>
        </div>
        <ul ref={list} className="taste-sliders">
          {tastes.map((tag) => {
            const weight = weightOf(tag);
            const label = strengthLabel(weight);
            const custom = !tastePresets.includes(tag);
            return (
              <li
                key={tag}
                className="taste-slider"
                data-strength={weight > DEFAULT_WEIGHT ? 'more' : weight < DEFAULT_WEIGHT ? 'less' : 'default'}
                style={{ '--weight': `${weight}%` } as CSSProperties}
              >
                <span className="taste-slider-fill" aria-hidden="true" />
                <span className="taste-slider-name" aria-hidden="true">{tag}</span>
                <span className="taste-slider-level" aria-hidden="true">{label}</span>
                <input
                  ref={(node) => {
                    if (node) sliders.current.set(tag, node);
                    else sliders.current.delete(tag);
                  }}
                  type="range"
                  min={0}
                  max={100}
                  step={1}
                  value={weight}
                  aria-label={`${tag}的推荐强度`}
                  aria-valuetext={`${label}，${weight}`}
                  onChange={(event) => { if (!touch.current) change(tag, Number(event.target.value)); }}
                  onKeyDown={(event) => {
                    // One step of 1 is too fine for the keyboard; arrows move by 5, Home/End stay native.
                    const step = keySteps[event.key];
                    if (step === undefined) return;
                    event.preventDefault();
                    change(tag, weight + step);
                  }}
                  onPointerDown={event => startDrag(event, tag, weight)}
                  onPointerMove={event => moveDrag(event, tag)}
                  onPointerUp={event => endDrag(event, tag)}
                  onPointerCancel={event => endDrag(event, tag)}
                  onBlur={() => { if (draft && !dragging.current) commitNow(); }}
                />
                {custom && (
                  <button
                    className="taste-slider-remove"
                    type="button"
                    aria-label={`移除偏好 ${tag}`}
                    onClick={() => removeCustom(tag)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        {unmatched.length > 0 && <p className="taste-explanation">暂未找到与“{unmatched.join('、')}”相关的菜品，已保留偏好。</p>}
        <TagInput
          label="添加偏好"
          placeholder="例如：芝士、海鲜、麻辣"
          isTaken={(tag) => tastes.includes(tag)}
          fullMessage={atLimit
            ? `最多可设置 ${MAX_TAGS} 种偏好，请先移除一种或恢复默认值。` : null}
          onAdd={addPreference}
        />
      </div>
    </SettingsCard>
  );
}

/** Consents stay at the bottom: they gate the data above but are not the page's subject. */
function ConsentCard({ data, save, onOpenRecords }: { data: SettingsDTO; save: Save; onOpenRecords?: () => void }) {
  const { consents } = data;
  return (
    <SettingsCard title="数据授权" icon={<ShieldCheck size={17} />} tone="green">
      <div className="toggle-list">
        <SettingToggle
          title="饮食偏好"
          checked={consents.taste}
          icon={<Utensils size={16} />}
          onChange={(taste) => { void save({ consents: { taste } }); }}
        />
        <SettingToggle
          title="历史记录"
          checked={consents.history}
          icon={<History size={16} />}
          extra={onOpenRecords && (
            <button className="text-link" type="button" onClick={onOpenRecords}>管理历史记录</button>
          )}
          onChange={(history) => { void save({ consents: { history } }); }}
        />
      </div>
    </SettingsCard>
  );
}

function MoreSettingsCard({ data, accountId, save, onDurationSaved, dismiss }: {
  data: SettingsDTO;
  accountId?: string;
  save: Save;
  onDurationSaved: () => void;
  dismiss: () => void;
}) {
  const { settings } = data;
  const [open, setOpen] = useState(false);
  const [showBlindBox, setShowBlindBox] = useState(() => readShowBlindBox(accountId));
  useEffect(() => { setShowBlindBox(readShowBlindBox(accountId)); }, [accountId]);
  const [editingCustom, setEditingCustom] = useState(false);
  const [secondsDraft, setSecondsDraft] = useState<string | null>(null);
  const [secondsError, setSecondsError] = useTransientError();
  const headingId = useId();
  const bodyId = useId();
  const secondsErrorId = useId();
  const popupSeconds = settings.autoPopupAfterSeconds;
  const isPreset = popupOptions.includes(popupSeconds);
  // 接口存秒数；按分钟填。早先存下的不足整分钟的值（如 20 秒）只在标题旁按秒显示。
  const customMinutes = popupSeconds !== null && !isPreset && popupSeconds % 60 === 0 ? String(popupSeconds / 60) : '';

  async function changePopup(value: number | null) {
    setSecondsError('');
    const saved = value === popupSeconds || await save({ settings: { autoPopupAfterSeconds: value } });
    if (saved) {
      setSecondsDraft(null);
      setEditingCustom(false);
    }
    return saved;
  }

  async function submitCustomSeconds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = (secondsDraft ?? customMinutes).trim();
    const value = Number(draft);
    if (!/^\d+$/.test(draft) || value < 1 || value > 60) {
      dismiss();
      setSecondsError('请输入 1–60 之间的整数');
      return;
    }
    if (await changePopup(value * 60)) onDurationSaved();
  }

  return (
    <section className="card card--amber more-card" aria-labelledby={headingId}>
      <h2 className="more-heading">
        <button
          className="more-toggle"
          type="button"
          aria-expanded={open}
          aria-controls={open ? bodyId : undefined}
          onClick={() => setOpen(!open)}
        >
          <span className="card-icon" aria-hidden="true"><SlidersHorizontal size={17} /></span>
          <span className="more-title" id={headingId}>更多设置</span>
          <ChevronDown className="more-chevron" size={18} aria-hidden="true" />
        </button>
      </h2>

      {open && (
        <div className="card-body more-body" id={bodyId}>
          <div className="control-block">
            <div className="control-title">
              <h3>“帮我选”提醒时间</h3>
              {popupSeconds !== null && !isPreset && (
                <span className="control-value">
                  {popupSeconds % 60 === 0 ? `${popupSeconds / 60} 分钟` : `${popupSeconds} 秒`}
                </span>
              )}
            </div>
            <SegmentedControl<number | null | 'custom'>
              label="“帮我选”提醒时间"
              value={editingCustom || !isPreset ? 'custom' : popupSeconds}
              options={[
                { value: null, label: '不提醒' },
                { value: 300, label: '5 分钟' },
                { value: 600, label: '10 分钟' },
                { value: 1200, label: '20 分钟' },
                { value: 'custom', label: '自定义' },
              ]}
              onChange={(value) => {
                if (value === 'custom') setEditingCustom(true);
                else void changePopup(value);
              }}
            />
            {editingCustom && <>
              <form className="field-pill duration-field" onSubmit={submitCustomSeconds}>
                <input
                  aria-label="自定义时长"
                  inputMode="numeric"
                  autoComplete="off"
                  autoFocus
                  placeholder="1–60"
                  value={secondsDraft ?? customMinutes}
                  aria-invalid={Boolean(secondsError)}
                  aria-describedby={secondsError ? secondsErrorId : undefined}
                  onChange={(event) => {
                    dismiss();
                    setSecondsDraft(event.target.value);
                    setSecondsError('');
                  }}
                />
                <span className="field-suffix" aria-hidden="true">分钟</span>
                <button className="field-action field-action--solid" type="submit">确认</button>
              </form>
              {secondsError && (
                <p className="field-error" id={secondsErrorId} role="alert">
                  <TriangleAlert size={14} aria-hidden="true" />
                  {secondsError}
                </p>
              )}
            </>}
          </div>

          <div className="control-block">
            <div className="setting-row">
              <h3 className="setting-title setting-copy">推荐菜品数量</h3>
              <Stepper
                label="推荐菜品数量"
                value={settings.recommendationCount}
                min={1}
                max={RECOMMENDATION_COUNT_MAX}
                onChange={(recommendationCount) => { void save({ settings: { recommendationCount } }); }}
              />
            </div>
          </div>

          <div className="control-block">
            <div className="setting-row">
              <h3 className="setting-title setting-copy">候选每组菜品上限</h3>
              <Stepper
                label="每组菜品上限"
                value={settings.candidateLimit}
                min={1}
                max={20}
                onChange={(candidateLimit) => { void save({ settings: { candidateLimit } }); }}
              />
            </div>
          </div>

          <div className="control-block">
            <div className="setting-row">
              <h3 className="setting-title setting-copy">分组数量上限</h3>
              <Stepper
                label="分组数量上限"
                value={settings.groupLimit}
                min={1}
                max={GROUP_LIMIT_MAX}
                onChange={(groupLimit) => { void save({ settings: { groupLimit } }); }}
              />
            </div>
          </div>

          <div className="control-block">
            <SettingToggle
              title="显示“随机选一组”按钮"
              checked={settings.showRandom}
              onChange={(showRandom) => { void save({ settings: { showRandom } }); }}
            />
          </div>

          <div className="control-block">
            <SettingToggle
              title="显示首页“随机盲盒”小人"
              checked={showBlindBox}
              onChange={(next) => {
                setShowBlindBox(next);
                saveShowBlindBox(accountId, next);
              }}
            />
          </div>

        </div>
      )}
    </section>
  );
}

function SettingsPanel({
  accountId,
  busy,
  setBusy,
  data,
  onSaved,
  notify,
  dismiss,
  onOpenRecords,
}: {
  accountId?: string;
  data: SettingsDTO;
  onSaved: (data: SettingsDTO) => void;
  busy: boolean;
  setBusy: (active: boolean) => void;
  notify: (tone: ToastTone, text: string) => void;
  dismiss: () => void;
  onOpenRecords?: () => void;
}) {
  const writing = useRef(false);
  const [offerTaste, setOfferTaste] = useState<'top' | 'bottom' | null>(null);
  const form = useRef<HTMLFieldSetElement>(null);
  const offered = useRef(false);

  useEffect(() => {
    if (!offerTaste) return;
    const timer = window.setTimeout(() => setOfferTaste(null), 10000);
    return () => window.clearTimeout(timer);
  }, [offerTaste]);

  // Only a per-account seen flag lives on this device. Consent is always explicit and server-side.
  function markOffered() {
    if (offered.current) return false;
    offered.current = true;
    if (accountId) {
      const key = `wte:taste-offer:${accountId}`;
      try {
        if (localStorage.getItem(key)) return false;
        localStorage.setItem(key, '1');
      } catch { /* Storage unavailable: still show at most once on this visit. */ }
    }
    return true;
  }

  // 自动保存只提示失败；显式提交由对应表单提示成功。
  async function runAction(failure: string, action: () => Promise<void>) {
    // One write at a time: a late response can never overwrite newer state.
    if (writing.current) return false;
    writing.current = true;
    setOfferTaste(null);
    setBusy(true);
    dismiss();
    try {
      await action();
      return true;
    } catch (error) {
      notify('error', `${failure}${requestMessage(error)}`);
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function save(patch: SettingsPatchInput) {
    return runAction('保存失败。', async () => {
      // Never adopt optimistic values: only the full server DTO may replace the controls.
      const updated = await patchMySettings(patch);
      onSaved(updated);
      if (patch.consents?.taste !== undefined) {
        // Respect a deliberate opt-out, even if the user later changes more sliders.
        markOffered();
      } else if (patch.preferences?.tasteWeights && !updated.consents.taste) {
        const adjusted = Object.entries(updated.preferences.tasteWeights).some(([tag, value]) =>
          value !== DEFAULT_WEIGHT && value !== data.preferences.tasteWeights[tag]);
        if (adjusted && markOffered()) {
          const sliders = form.current?.querySelector('.taste-sliders')?.getBoundingClientRect();
          const nearBottom = sliders && sliders.bottom > window.innerHeight - 180 && sliders.top > 80;
          setOfferTaste(nearBottom ? 'top' : 'bottom');
        }
      }
    });
  }

  return (
    <fieldset ref={form} className="settings-form" aria-label="个性化设置" disabled={busy}>
      <TasteCard data={data} save={save} busy={busy} />
      {offerTaste && !data.consents.taste && (
        <Toast toast={{ id: 0, tone: 'success', text: '已保存饮食偏好' }}
          className={`taste-offer taste-offer--${offerTaste}`} onDismiss={() => setOfferTaste(null)}
          action={{ label: '用于推荐', onClick: async () => {
            if (await save({ consents: { taste: true } })) notify('success', '已启用饮食偏好');
          } }} />
      )}
      <ConsentCard data={data} save={save} onOpenRecords={onOpenRecords} />
      <MoreSettingsCard
        data={data}
        accountId={accountId}
        save={save}
        onDurationSaved={() => notify('success', '保存成功')}
        dismiss={dismiss}
      />
    </fieldset>
  );
}

export function SettingsPage({ accountId, onOpenRecords, accountMenu, refreshSurface }: {
  accountId?: string; onOpenRecords?: () => void; accountMenu?: React.ReactNode; refreshSurface?: RefObject<HTMLElement>;
} = {}) {
  const settings = useRemoteData(accountId ?? 'settings', true, fetchMySettings, 0);
  const [writing, setWriting] = useState(false);
  const { toast, notify, dismiss: dismissToast } = useToast();

  return (
    <>
      <PullRefresh surface={refreshSurface} loading={settings.status === 'loading'} disabled={writing}
        failed={Boolean(settings.data && settings.error)} onRefresh={settings.retry} />
      <div className="page-content settings-page">
        <PageHeader title="个性化" actions={accountMenu} />

        {!settings.data && settings.status === 'loading' && (
          <div className="state-panel" role="status">正在加载设置…</div>
        )}

        {!settings.data && settings.status === 'error' && (
          <div className="state-panel" data-tone="error">
            <h2>设置加载失败</h2>
            <p role="alert">{settings.error}</p>
            <button className="button button-primary" type="button" onClick={settings.retry}>重试</button>
          </div>
        )}

        {settings.data && (
          <SettingsPanel
            accountId={accountId}
            data={settings.data}
            busy={writing}
            setBusy={active => {
              if (active) settings.cancelRefresh();
              setWriting(active);
            }}
            onSaved={settings.replace}
            notify={notify}
            dismiss={dismissToast}
            onOpenRecords={onOpenRecords}
          />
        )}
      </div>

      <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismissToast} />
    </>
  );
}
