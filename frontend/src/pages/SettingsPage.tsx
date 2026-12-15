import {
  ChevronDown,
  HeartPulse,
  History,
  Info,
  Lock,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type CSSProperties, type FormEvent } from 'react';
import {
  ApiError,
  clearCandidates,
  fetchMySettings,
  patchMySettings,
  type SettingsDTO,
  type SettingsPatchInput,
} from '../api';
import { requestMessage } from '../requestMessage';
import { SettingsCard } from '../components/SettingsCard';
import { SegmentedControl, SettingToggle, Stepper } from '../components/controls';
import { TagInput } from '../components/TagInput';
import { TasteDonut } from '../components/TasteDonut';
import { Toast, useToast, type ToastTone } from '../components/Toast';
import { PageHeader } from '../components/PageHeader';

const tastePresets = ['清淡', '香辣', '酸辣', '重口', '健康', '甜口'];
const MAX_TAGS = 20;
const popupOptions: readonly (number | null)[] = [null, 20, 60, 180];
const popupLabels = new Map<number | null, string>([[null, '不自动'], [20, '20 秒'], [60, '1 分钟'], [180, '3 分钟']]);

type Preferences = SettingsDTO['preferences'];
type Weights = Preferences['tasteWeights'];
type Screen = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SettingsDTO };
type ActionLabels = { pending: string; success: string; failure: string; clearing?: boolean };
type Save = (patch: SettingsPatchInput) => Promise<boolean>;

const DEFAULT_WEIGHT = 50;
const NEW_TASTE_WEIGHT = 80;
const COMMIT_DELAY_MS = 700;

function popupSummary(seconds: number | null) {
  return popupLabels.get(seconds) ?? `${seconds} 秒`;
}

export function strengthLabel(weight: number) {
  if (weight > DEFAULT_WEIGHT) return '增加推荐';
  if (weight < DEFAULT_WEIGHT) return '减少推荐';
  return '默认强度';
}

/** Sliders move freely; only a drag passing close to the middle settles on the default, so it is easy to find again. */
const DEFAULT_DETENT = 3;
const KEY_STEP = 5;
const keySteps: Record<string, number> = { ArrowRight: KEY_STEP, ArrowUp: KEY_STEP, ArrowLeft: -KEY_STEP, ArrowDown: -KEY_STEP };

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
  const [commitRequested, setCommitRequested] = useState(false);
  const [returnFocus, setReturnFocus] = useState<string | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const sliders = useRef(new Map<string, HTMLInputElement>());
  const dragging = useRef<string | null>(null);
  const distributionHeading = useId();
  const adjustHeading = useId();
  const view = draft ?? preferences.tasteWeights;
  const tastes = [...tastePresets, ...Object.keys(view).filter((tag) => !tastePresets.includes(tag))];
  const weightOf = (tag: string) => view[tag] ?? DEFAULT_WEIGHT;

  useEffect(() => () => window.clearTimeout(timer.current), []);

  useEffect(() => {
    // Save once the user lets go (or pauses with the keyboard), and never while another write is running.
    if (!commitRequested || busy) return;
    setCommitRequested(false);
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
    sliders.current.get(returnFocus)?.focus();
    setReturnFocus(null);
  }, [busy, returnFocus]);

  function change(tag: string, value: number) {
    const weight = dragging.current === tag && Math.abs(value - DEFAULT_WEIGHT) <= DEFAULT_DETENT
      ? DEFAULT_WEIGHT : Math.min(100, Math.max(0, value));
    setDraft({ ...view, [tag]: weight });
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setCommitRequested(true), COMMIT_DELAY_MS);
  }

  function commitNow() {
    window.clearTimeout(timer.current);
    setCommitRequested(true);
  }

  function removeCustom(tag: string) {
    const { [tag]: _removed, ...rest } = preferences.tasteWeights;
    void save({ preferences: { tasteWeights: rest } });
  }

  return (
    <SettingsCard title="口味偏好" icon={<Utensils size={17} />}>
      {!consents.taste && (
        <div className="consent-hint">
          <Lock size={14} aria-hidden="true" />
          <p>推荐暂不使用你的口味偏好</p>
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
          <h3 id={distributionHeading}>口味偏好分布</h3>
          <p>推荐会按这个比例偏向你</p>
        </div>
        <TasteDonut
          presets={tastePresets}
          tastes={tastes.map((name) => ({ name, weight: weightOf(name),
            saved: preferences.tasteWeights[name] ?? DEFAULT_WEIGHT }))}
        />
      </div>

      <div className="pref-section" role="group" aria-labelledby={adjustHeading}>
        <div className="pref-head">
          <h3 id={adjustHeading}>口味偏好调节</h3>
          <p>左右拖动，调整推荐强度</p>
        </div>
        <ul className="taste-sliders">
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
                  onChange={(event) => change(tag, Number(event.target.value))}
                  onKeyDown={(event) => {
                    // One step of 1 is too fine for the keyboard; arrows move by 5, Home/End stay native.
                    const step = keySteps[event.key];
                    if (step === undefined) return;
                    event.preventDefault();
                    change(tag, weight + step);
                  }}
                  onPointerDown={() => { dragging.current = tag; }}
                  onPointerUp={() => { dragging.current = null; commitNow(); }}
                  onPointerCancel={() => { dragging.current = null; commitNow(); }}
                  onBlur={() => { if (draft) commitNow(); }}
                />
                {custom && (
                  <button
                    className="taste-slider-remove"
                    type="button"
                    aria-label={`移除口味 ${tag}`}
                    onClick={() => removeCustom(tag)}
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
        <TagInput
          label="添加口味"
          placeholder="调节更多口味，例如 麻辣"
          isTaken={(tag) => tastes.includes(tag)}
          fullMessage={Object.keys(normalizeWeights(preferences.tasteWeights)).length >= MAX_TAGS
            ? `最多调节 ${MAX_TAGS} 个口味，请先把一个调回默认或移除。` : null}
          onAdd={(tag) => save({ preferences: { tasteWeights: { ...preferences.tasteWeights, [tag]: NEW_TASTE_WEIGHT } } })}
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
          title="口味偏好"
          description={consents.taste ? '推荐按上面的口味偏好排序' : '已关闭，暂不参与推荐'}
          checked={consents.taste}
          icon={<Utensils size={16} />}
          onChange={(taste) => { void save({ consents: { taste } }); }}
        />
        <SettingToggle
          title="历史记录"
          description={consents.history ? '常点的店会优先推荐' : '已关闭，暂不参与推荐'}
          checked={consents.history}
          icon={<History size={16} />}
          extra={onOpenRecords && (
            <button className="text-link" type="button" onClick={onOpenRecords}>去记录页修正</button>
          )}
          onChange={(history) => { void save({ consents: { history } }); }}
        />
        <SettingToggle
          title="健康目标"
          description="暂未用于推荐"
          checked={consents.healthGoal}
          icon={<HeartPulse size={16} />}
          onChange={(healthGoal) => { void save({ consents: { healthGoal } }); }}
        />
      </div>
      <p className="privacy-note">
        <Info size={15} aria-hidden="true" />
        <span>关闭后不删除数据，仅停止用于推荐</span>
      </p>
    </SettingsCard>
  );
}

function MoreSettingsCard({ data, save, runAction }: {
  data: SettingsDTO; save: Save; runAction: (labels: ActionLabels, action: () => Promise<void>) => Promise<boolean>;
}) {
  const { settings } = data;
  const [open, setOpen] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [secondsDraft, setSecondsDraft] = useState<string | null>(null);
  const [secondsError, setSecondsError] = useState('');
  const headingId = useId();
  const bodyId = useId();
  const secondsId = useId();
  const secondsRangeId = `${secondsId}-range`;
  const secondsErrorId = `${secondsId}-error`;
  const popupSeconds = settings.autoPopupAfterSeconds;
  const isPreset = popupOptions.includes(popupSeconds);
  const customSeconds = popupSeconds !== null && !isPreset ? String(popupSeconds) : '';

  function changePopup(value: number | null) {
    setSecondsError('');
    setSecondsDraft(null);
    if (value !== popupSeconds) void save({ settings: { autoPopupAfterSeconds: value } });
  }

  function submitCustomSeconds(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const draft = (secondsDraft ?? customSeconds).trim();
    const value = Number(draft);
    if (!/^\d+$/.test(draft) || value < 10 || value > 3600) {
      setSecondsError('请输入 10 到 3600 之间的整数秒数。');
      return;
    }
    changePopup(value);
  }

  async function clearAll() {
    const cleared = await runAction(
      { pending: '正在清空候选…', success: '当前候选已清空。', failure: '清空失败。', clearing: true },
      clearCandidates,
    );
    if (cleared) setConfirmingClear(false);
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
          <span className="more-copy">
            <span className="more-title" id={headingId}>更多设置</span>
            <span className="more-summary">自动弹出 {popupSummary(popupSeconds)} · 候选上限 {settings.candidateLimit}</span>
          </span>
          <ChevronDown className="more-chevron" size={18} aria-hidden="true" />
        </button>
      </h2>

      {open && (
        <div className="card-body more-body" id={bodyId}>
          <div className="control-block">
            <div className="control-title">
              <h3>首页自动弹出“帮我选”</h3>
              <span className="control-value">{popupSummary(popupSeconds)}</span>
            </div>
            <SegmentedControl<number | null>
              label="自动弹出时机"
              value={popupSeconds}
              options={[
                { value: null, label: '不自动' },
                { value: 20, label: '20 秒' },
                { value: 60, label: '1 分钟' },
                { value: 180, label: '3 分钟' },
              ]}
              onChange={changePopup}
            />
            <div className="field-group">
              <div className="field-label-row">
                <label htmlFor={secondsId}>自定义秒数</label>
                <span className="field-range" id={secondsRangeId}>10–3600 秒</span>
              </div>
              <form className="field-pill" onSubmit={submitCustomSeconds}>
                <input
                  id={secondsId}
                  inputMode="numeric"
                  autoComplete="off"
                  placeholder="例如 120"
                  value={secondsDraft ?? customSeconds}
                  aria-invalid={Boolean(secondsError)}
                  aria-describedby={secondsError ? secondsErrorId : secondsRangeId}
                  onChange={(event) => {
                    setSecondsDraft(event.target.value);
                    setSecondsError('');
                  }}
                />
                <span className="field-suffix" aria-hidden="true">秒</span>
                <button className="field-action field-action--solid" type="submit">保存秒数</button>
              </form>
              {secondsError && (
                <p className="field-error" id={secondsErrorId} role="alert">
                  <TriangleAlert size={14} aria-hidden="true" />
                  {secondsError}
                </p>
              )}
            </div>
          </div>

          <div className="control-block">
            <div className="setting-row">
              <div className="setting-copy">
                <h3 className="setting-title">候选上限</h3>
                <p className="setting-desc">降低上限不会删除已有候选</p>
              </div>
              <Stepper
                label="候选上限"
                value={settings.candidateLimit}
                min={1}
                max={20}
                onChange={(candidateLimit) => { void save({ settings: { candidateLimit } }); }}
              />
            </div>
          </div>

          <div className="control-block">
            <SettingToggle
              title="显示随机挑选按钮"
              checked={settings.showRandom}
              onChange={(showRandom) => { void save({ settings: { showRandom } }); }}
            />
          </div>

          <div className="control-block">
            <div className="setting-row">
              <div className="setting-copy">
                <h3 className="setting-title">候选保留策略</h3>
              </div>
              <button
                className="status-pill"
                type="button"
                disabled
                aria-disabled="true"
                aria-label="候选保留策略：规则暂未配置"
              >
                <Lock size={13} aria-hidden="true" />
                规则暂未配置
              </button>
            </div>
          </div>

          <div className="danger-zone">
            <div className="danger-head">
              <span className="danger-icon" aria-hidden="true"><Trash2 size={16} /></span>
              <h3>清空当前候选</h3>
              {!confirmingClear && (
                <button
                  className="button button-quiet-danger"
                  type="button"
                  aria-label="清空当前候选"
                  onClick={() => setConfirmingClear(true)}
                >
                  清空
                </button>
              )}
            </div>
            {confirmingClear && (
              <div className="confirm-strip" role="group" aria-label="确认清空候选">
                <p>确定清空当前候选？</p>
                <div className="confirm-actions">
                  <button className="button button-ghost button-small" type="button" onClick={() => setConfirmingClear(false)}>
                    取消
                  </button>
                  <button className="button button-danger button-small" type="button" onClick={() => { void clearAll(); }}>
                    确认清空
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </section>
  );
}

function SettingsPanel({
  data,
  onSaved,
  notify,
  onOpenRecords,
}: {
  data: SettingsDTO;
  onSaved: (data: SettingsDTO) => void;
  notify: (tone: ToastTone, text: string) => void;
  onOpenRecords?: () => void;
}) {
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);

  async function runAction(labels: ActionLabels, action: () => Promise<void>) {
    // One write at a time: a late response can never overwrite newer state.
    if (writing.current) return false;
    writing.current = true;
    setBusy(true);
    notify('pending', labels.pending);
    try {
      await action();
      notify('success', labels.success);
      return true;
    } catch (error) {
      const detail = labels.clearing && error instanceof ApiError && error.status === 404
        ? '清空接口暂不可用，请稍后重试。'
        : requestMessage(error);
      notify('error', `${labels.failure}${detail}`);
      return false;
    } finally {
      writing.current = false;
      setBusy(false);
    }
  }

  function save(patch: SettingsPatchInput) {
    return runAction({ pending: '正在保存…', success: '已保存。', failure: '保存失败。' }, async () => {
      // Never adopt optimistic values: only the full server DTO may replace the controls.
      onSaved(await patchMySettings(patch));
    });
  }

  return (
    <fieldset className="settings-form" aria-label="个性化设置" disabled={busy}>
      <TasteCard data={data} save={save} busy={busy} />
      <ConsentCard data={data} save={save} onOpenRecords={onOpenRecords} />
      <MoreSettingsCard data={data} save={save} runAction={runAction} />
    </fieldset>
  );
}

export function SettingsPage({ onOpenRecords }: { onOpenRecords?: () => void } = {}) {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const { toast, notify, dismiss: dismissToast } = useToast();

  useEffect(() => {
    let ignore = false;
    void fetchMySettings().then(
      (data) => { if (!ignore) setScreen({ kind: 'ready', data }); },
      (error: unknown) => { if (!ignore) setScreen({ kind: 'error', message: requestMessage(error) }); },
    );
    return () => { ignore = true; };
  }, [attempt]);

  return (
    <>
      <div className="page-content">
        <PageHeader title="个性化" actions={<span className="page-note">改动即时保存</span>} />

        {screen.kind === 'loading' && (
          <div className="state-panel" role="status">正在加载设置…</div>
        )}

        {screen.kind === 'error' && (
          <div className="state-panel" data-tone="error">
            <h2>设置暂时没加载出来</h2>
            <p role="alert">加载设置失败。{screen.message}</p>
            <button className="button button-primary" type="button" onClick={() => {
              setScreen({ kind: 'loading' });
              setAttempt((previous) => previous + 1);
            }}>重试加载</button>
          </div>
        )}

        {screen.kind === 'ready' && (
          <SettingsPanel
            data={screen.data}
            onSaved={(data) => setScreen({ kind: 'ready', data })}
            notify={notify}
            onOpenRecords={onOpenRecords}
          />
        )}
      </div>

      <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismissToast} />
    </>
  );
}
