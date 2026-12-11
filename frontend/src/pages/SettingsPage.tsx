import {
  Ban,
  CircleAlert,
  HeartPulse,
  History,
  Info,
  ListChecks,
  Lock,
  ShieldCheck,
  Sparkles,
  Store,
  Trash2,
  TriangleAlert,
  Utensils,
} from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type FormEvent } from 'react';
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
import { TagEditor } from '../components/TagEditor';
import { Toast, type ToastState, type ToastTone } from '../components/Toast';

const tastePresets = ['清淡', '香辣', '酸辣', '重口', '健康', '甜口'];
const avoidPresets = ['香菜', '葱蒜', '辣椒', '海鲜', '牛羊肉'];
const popupOptions: readonly (number | null)[] = [null, 20, 60, 180];
const popupLabels = new Map<number | null, string>([[null, '不自动'], [20, '20 秒'], [60, '1 分钟'], [180, '3 分钟']]);
const countOptions = [1, 2, 3, 4, 5].map((count) => ({ value: count, label: `${count} 家` }));
const consentOptions = [
  {
    key: 'history',
    title: '历史记录用于推荐',
    Icon: History,
  },
  {
    key: 'taste',
    title: '口味偏好与忌口用于推荐',
    Icon: Utensils,
  },
  {
    key: 'healthGoal',
    title: '近期饮食／健康目标授权',
    Icon: HeartPulse,
  },
] as const;

type Screen = { kind: 'loading' } | { kind: 'error'; message: string } | { kind: 'ready'; data: SettingsDTO };
type ActionLabels = { pending: string; success: string; failure: string; clearing?: boolean };

function popupSummary(seconds: number | null) {
  return popupLabels.get(seconds) ?? `${seconds} 秒`;
}

function OverviewCard({ data }: { data: SettingsDTO }) {
  const taste = data.preferences.tasteTags.length;
  const avoid = data.preferences.avoidTags.length;
  const count = data.settings.recommendationCount;
  const granted = [data.consents.history, data.consents.taste, data.consents.healthGoal].filter(Boolean).length;

  return (
    <div className="overview-card">
      <ul className="overview-chips" aria-label="偏好摘要">
        <li><Utensils size={13} aria-hidden="true" />口味 <b>{taste}</b></li>
        <li className="is-avoid"><Ban size={13} aria-hidden="true" />忌口 <b>{avoid}</b></li>
        <li><Store size={13} aria-hidden="true" />推荐 <b>{count} 家</b></li>
        <li className={granted > 0 ? 'is-on' : undefined}><ShieldCheck size={13} aria-hidden="true" />授权 <b>{granted}/3</b></li>
      </ul>
    </div>
  );
}

function SettingsPanel({
  data,
  onSaved,
  notify,
}: {
  data: SettingsDTO;
  onSaved: (data: SettingsDTO) => void;
  notify: (tone: ToastTone, text: string) => void;
}) {
  const { preferences, settings, consents } = data;
  const writing = useRef(false);
  const [busy, setBusy] = useState(false);
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [secondsDraft, setSecondsDraft] = useState<string | null>(null);
  const [secondsError, setSecondsError] = useState('');
  const secondsId = useId();
  const secondsRangeId = `${secondsId}-range`;
  const secondsErrorId = `${secondsId}-error`;
  const popupSeconds = settings.autoPopupAfterSeconds;
  const isPreset = popupOptions.includes(popupSeconds);
  const customSeconds = popupSeconds !== null && !isPreset ? String(popupSeconds) : '';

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
    <>
      <OverviewCard data={data} />

      <fieldset className="settings-form" aria-label="个性化设置" disabled={busy}>
        <SettingsCard
          title="长期口味与忌口"
          icon={<Utensils size={17} />}
        >
          <TagEditor
            title="喜欢的口味"
            fieldLabel="口味"
            tone="taste"
            presets={tastePresets}
            tags={preferences.tasteTags}
            onChange={(tasteTags) => save({ preferences: { tasteTags } })}
          />
          <TagEditor
            title="忌口"
            fieldLabel="忌口"
            tone="avoid"
            presets={avoidPresets}
            tags={preferences.avoidTags}
            onChange={(avoidTags) => save({ preferences: { avoidTags } })}
          />
        </SettingsCard>

        <SettingsCard
          title="推荐设置"
          icon={<Sparkles size={17} />}
          tone="amber"
        >
          <div className="control-block">
            <div className="control-title">
              <h3>每次推荐店数</h3>
              <span className="control-value">{settings.recommendationCount} 家</span>
            </div>
            <SegmentedControl
              label="每次推荐店数"
              value={settings.recommendationCount}
              options={countOptions}
              onChange={(recommendationCount) => { void save({ settings: { recommendationCount } }); }}
            />
          </div>

          <div className="control-block">
            <div className="control-title">
              <h3>自动弹出时机</h3>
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
        </SettingsCard>

        <SettingsCard
          title="候选设置"
          icon={<ListChecks size={17} />}
          tone="green"
        >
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
        </SettingsCard>

        <SettingsCard
          title="数据授权"
          icon={<ShieldCheck size={17} />}
          tone="rose"
        >
          <div className="toggle-list">
            {consentOptions.map(({ key, title, Icon }) => (
              <SettingToggle
                key={key}
                title={title}
                checked={consents[key]}
                icon={<Icon size={16} />}
                onChange={(value) => { void save({ consents: { [key]: value } }); }}
              />
            ))}
          </div>
          <p className="privacy-note">
            <Info size={15} aria-hidden="true" />
            <span>关闭后不删除数据，仅停止用于推荐</span>
          </p>
        </SettingsCard>
      </fieldset>
    </>
  );
}

export function SettingsPage() {
  const [screen, setScreen] = useState<Screen>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastSeq = useRef(0);

  const notify = useCallback((tone: ToastTone, text: string) => {
    toastSeq.current += 1;
    setToast({ id: toastSeq.current, tone, text });
  }, []);
  const dismissToast = useCallback(() => setToast(null), []);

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
        <header className="page-hero">
          <h1>个性化</h1>
          <p className="page-note">改动即时保存</p>
        </header>

        {screen.kind === 'loading' && (
          <>
            <p className="sr-only" role="status">正在加载设置…</p>
            <div className="skeleton-stack" aria-hidden="true">
              <div className="skeleton-card">
                <span className="sk-line w40" />
                <span className="sk-line w70" />
              </div>
              <div className="skeleton-card">
                <span className="sk-line w20" />
                <span className="sk-line w100" />
                <span className="sk-line w70" />
              </div>
              <div className="skeleton-card">
                <span className="sk-line w20" />
                <span className="sk-line w100" />
              </div>
            </div>
          </>
        )}

        {screen.kind === 'error' && (
          <div className="state-card" data-tone="error">
            <span className="state-icon" aria-hidden="true"><CircleAlert size={22} /></span>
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
          />
        )}
      </div>

      <Toast key={toast?.id ?? 0} toast={toast} onDismiss={dismissToast} />
    </>
  );
}
