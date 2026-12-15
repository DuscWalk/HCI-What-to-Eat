import {
  ChevronDown,
  HeartPulse,
  History,
  Info,
  Lock,
  Plus,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
  TriangleAlert,
  Utensils,
  X,
} from 'lucide-react';
import { useEffect, useId, useRef, useState, type FormEvent } from 'react';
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
import { Toast, useToast, type ToastTone } from '../components/Toast';
import { PageHeader } from '../components/PageHeader';

const tastePresets = ['清淡', '香辣', '酸辣', '重口', '健康', '甜口'];
const avoidPresets = ['香菜', '葱蒜', '辣椒', '海鲜', '牛羊肉'];
const MAX_TAGS = 20;
const popupOptions: readonly (number | null)[] = [null, 20, 60, 180];
const popupLabels = new Map<number | null, string>([[null, '不自动'], [20, '20 秒'], [60, '1 分钟'], [180, '3 分钟']]);

type TasteLevel = 'more' | 'normal' | 'less';
const levelLabels: Record<TasteLevel, string> = { more: '多来点', normal: '默认', less: '少来点' };

type Preferences = SettingsDTO['preferences'];
type Screen = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SettingsDTO };
type ActionLabels = { pending: string; success: string; failure: string; clearing?: boolean };
type Save = (patch: SettingsPatchInput) => Promise<boolean>;

function popupSummary(seconds: number | null) {
  return popupLabels.get(seconds) ?? `${seconds} 秒`;
}

function levelOf(preferences: Preferences, tag: string): TasteLevel {
  if (preferences.tasteTags.includes(tag)) return 'more';
  if (preferences.lessTasteTags.includes(tag)) return 'less';
  return 'normal';
}

function tasteSummary({ preferences, consents }: SettingsDTO) {
  if (!consents.taste) return '已关闭，暂不参与推荐';
  const parts = [
    preferences.tasteTags.length ? `多来点 ${preferences.tasteTags.join('、')}` : '',
    preferences.lessTasteTags.length ? `少来点 ${preferences.lessTasteTags.join('、')}` : '',
    preferences.avoidTags.length ? `不吃 ${preferences.avoidTags.join('、')}` : '',
  ].filter(Boolean);
  return parts.length ? parts.join(' · ') : '还没设置口味和忌口';
}

const sameTags = (a: string[], b: string[]) => a.length === b.length && a.every((tag, index) => tag === b[index]);

/** What recommendations use right now; each data source sits next to its own consent. */
function SourcesCard({ data, save, onOpenRecords }: { data: SettingsDTO; save: Save; onOpenRecords?: () => void }) {
  const { consents } = data;
  return (
    <SettingsCard title="推荐会参考" icon={<ShieldCheck size={17} />} tone="green">
      <div className="toggle-list sources-list">
        <SettingToggle
          title="口味和忌口"
          description={tasteSummary(data)}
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

function TasteCard({ data, save, busy, notify }: {
  data: SettingsDTO; save: Save; busy: boolean; notify: (tone: ToastTone, text: string) => void;
}) {
  const { preferences, consents } = data;
  const [openTaste, setOpenTaste] = useState<string | null>(null);
  const [returnFocus, setReturnFocus] = useState<string | null>(null);
  const rowButtons = useRef(new Map<string, HTMLButtonElement>());
  const tasteHeading = useId();
  const avoidHeading = useId();
  const panelId = useId();
  const customTastes = [...preferences.tasteTags, ...preferences.lessTasteTags].filter((tag) => !tastePresets.includes(tag));
  const tastes = [...tastePresets, ...customTastes];
  const suggestions = avoidPresets.filter((tag) => !preferences.avoidTags.includes(tag));

  useEffect(() => {
    // The fieldset disables every control while saving; give focus back to the row once it is usable.
    if (busy || !returnFocus) return;
    rowButtons.current.get(returnFocus)?.focus();
    setReturnFocus(null);
  }, [busy, returnFocus]);

  async function setLevel(tag: string, level: TasteLevel) {
    const more = preferences.tasteTags.filter((item) => item !== tag);
    const less = preferences.lessTasteTags.filter((item) => item !== tag);
    if (level === 'more') more.push(tag);
    if (level === 'less') less.push(tag);
    if (more.length > MAX_TAGS || less.length > MAX_TAGS) {
      notify('error', `每一档最多 ${MAX_TAGS} 个口味，请先调回默认几个。`);
      return;
    }
    // Send only the lists that changed: the server never has to merge a stale copy of the other one.
    const patch: Partial<Preferences> = {};
    if (!sameTags(more, preferences.tasteTags)) patch.tasteTags = more;
    if (!sameTags(less, preferences.lessTasteTags)) patch.lessTasteTags = less;
    if (await save({ preferences: patch })) {
      setOpenTaste(null);
      // A custom taste set back to 默认 is removed, so its row is gone.
      setReturnFocus(level !== 'normal' || tastePresets.includes(tag) ? tag : null);
    }
  }

  return (
    <SettingsCard title="口味和忌口" icon={<Utensils size={17} />}>
      {!consents.taste && (
        <div className="consent-hint">
          <Lock size={14} aria-hidden="true" />
          <p>推荐暂不使用口味和忌口</p>
          <button
            className="button button-ghost button-small"
            type="button"
            onClick={() => { void save({ consents: { taste: true } }); }}
          >
            开启授权
          </button>
        </div>
      )}

      <div className="pref-section" role="group" aria-labelledby={tasteHeading}>
        <div className="pref-head">
          <h3 id={tasteHeading}>口味</h3>
          <p>多来点的排前面，少来点的排后面</p>
        </div>
        <ul className="taste-grid">
          {tastes.map((tag) => {
            const level = levelOf(preferences, tag);
            const open = openTaste === tag;
            const custom = !tastePresets.includes(tag);
            return [
              <li key={tag}>
                <button
                  ref={(node) => {
                    if (node) rowButtons.current.set(tag, node);
                    else rowButtons.current.delete(tag);
                  }}
                  className="taste-row"
                  data-level={level}
                  type="button"
                  aria-label={`${tag}，当前${levelLabels[level]}`}
                  aria-expanded={open}
                  aria-controls={open ? panelId : undefined}
                  onClick={() => setOpenTaste(open ? null : tag)}
                >
                  <span className="taste-fill" aria-hidden="true" />
                  <span className="taste-name">{tag}</span>
                  <span className="taste-level">{levelLabels[level]}</span>
                  <ChevronDown className="taste-chevron" size={14} aria-hidden="true" />
                </button>
              </li>,
              open && (
                <li key={`${tag}-panel`} className="taste-panel" id={panelId}>
                  <SegmentedControl<TasteLevel>
                    label={`${tag}的档位`}
                    value={level}
                    options={[
                      { value: 'more', label: '多来点' },
                      { value: 'normal', label: custom ? '移除' : '默认' },
                      { value: 'less', label: '少来点' },
                    ]}
                    onChange={(next) => { void setLevel(tag, next); }}
                  />
                </li>
              ),
            ];
          })}
        </ul>
        <TagInput
          label="添加口味"
          placeholder="其他口味，添加后多来点"
          isTaken={(tag) => tastes.includes(tag)}
          fullMessage={preferences.tasteTags.length >= MAX_TAGS ? `最多 ${MAX_TAGS} 个多来点的口味，请先调回一个。` : null}
          onAdd={(tag) => save({ preferences: { tasteTags: [...preferences.tasteTags, tag] } })}
        />
      </div>

      <div className="pref-section" role="group" aria-labelledby={avoidHeading}>
        <div className="pref-head">
          <h3 id={avoidHeading}>不吃</h3>
          <p>含这些食材的菜不会推荐</p>
        </div>
        {preferences.avoidTags.length > 0 && (
          <ul className="avoid-list">
            {preferences.avoidTags.map((tag) => (
              <li key={tag}>
                <button
                  className="chip chip--avoid"
                  type="button"
                  aria-label={`移除忌口 ${tag}`}
                  onClick={() => { void save({ preferences: { avoidTags: preferences.avoidTags.filter((item) => item !== tag) } }); }}
                >
                  {tag}
                  <X size={13} aria-hidden="true" />
                </button>
              </li>
            ))}
          </ul>
        )}
        <TagInput
          label="添加忌口"
          placeholder="添加不吃的食材"
          isTaken={(tag) => preferences.avoidTags.includes(tag)}
          fullMessage={preferences.avoidTags.length >= MAX_TAGS ? `最多 ${MAX_TAGS} 项忌口，请先移除一项。` : null}
          onAdd={(tag) => save({ preferences: { avoidTags: [...preferences.avoidTags, tag] } })}
        />
        {suggestions.length > 0 && preferences.avoidTags.length < MAX_TAGS && (
          <div className="avoid-suggest">
            <span>常见</span>
            {suggestions.map((tag) => (
              <button
                key={tag}
                className="chip chip--suggest"
                type="button"
                aria-label={`添加忌口 ${tag}`}
                onClick={() => { void save({ preferences: { avoidTags: [...preferences.avoidTags, tag] } }); }}
              >
                <Plus size={13} aria-hidden="true" />
                {tag}
              </button>
            ))}
          </div>
        )}
      </div>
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
      <SourcesCard data={data} save={save} onOpenRecords={onOpenRecords} />
      <TasteCard data={data} save={save} busy={busy} notify={notify} />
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
